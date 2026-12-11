import { readdir, stat } from "node:fs/promises";
import * as path from "node:path";

import { getErrorCode } from "@vortex/shared";

import type { IGame } from "../../../types/IGame";
import getNormalizeFunc, { type Normalize } from "../../../util/getNormalizeFunc";
import type { IDiscoveryResult } from "../../gamemode_management/types/IDiscoveryResult";

function usesWindowsPaths(game: IGame, discovery: IDiscoveryResult): boolean {
  const executable = discovery?.executable ?? game.executable?.(discovery?.path);
  return path.extname(executable ?? "").toLowerCase() === ".exe";
}

export async function getDeploymentNormalize(
  game: IGame,
  discovery: IDiscoveryResult,
  destination: string,
): Promise<Normalize> {
  const normalize = await getNormalizeFunc(destination);
  return process.platform === "linux" && usesWindowsPaths(game, discovery)
    ? (input) => normalize(input).toUpperCase()
    : normalize;
}

/** Hold deployment while the configured game is absent, including at an empty mount point. */
export async function hasDeploymentGameFiles(
  game: IGame,
  discovery: IDiscoveryResult,
): Promise<boolean> {
  if (process.platform !== "linux") return true;

  const windows = usesWindowsPaths(game, discovery);
  const resolve = createDeploymentPathResolver(discovery.path, windows);
  try {
    if ((await readdir(discovery.path)).length === 0) return false;
    for (const file of game.requiredFiles ?? []) {
      const installed = await resolve(file.replace(/\\/g, "/"));
      await stat(path.join(discovery.path, installed));
    }
    return true;
  } catch (err) {
    if (["ENOENT", "ENOTDIR"].includes(getErrorCode(err))) return false;
    throw err;
  }
}

interface DirectoryEntry {
  spelling: string;
  directory: boolean;
}

/** Resolve case component by component, reserving a single spelling for new output directories. */
export function createDeploymentPathResolver(root: string, windows: boolean) {
  const key = (name: string) => (windows ? name.toUpperCase() : name);
  const directories = new Map<string, Map<string, DirectoryEntry[]>>();

  async function entries(directory: string): Promise<Map<string, DirectoryEntry[]>> {
    const cached = directories.get(directory);
    if (cached !== undefined) return cached;
    const result = new Map<string, DirectoryEntry[]>();
    try {
      for (const entry of await readdir(path.join(root, directory), { withFileTypes: true })) {
        const name = key(entry.name);
        const entries = result.get(name) ?? [];
        entries.push({ spelling: entry.name, directory: entry.isDirectory() });
        result.set(name, entries);
      }
    } catch (err) {
      if (getErrorCode(err) !== "ENOENT") throw err;
    }
    directories.set(directory, result);
    return result;
  }

  return async (relative: string): Promise<string> => {
    const normalized = path.normalize(relative);
    if (
      path.isAbsolute(normalized) ||
      normalized === ".." ||
      normalized.startsWith(".." + path.sep)
    ) {
      throw new Error(`Deployment path is outside the game folder: "${relative}"`);
    }
    const components = normalized.split(path.sep);
    let parent = "";
    for (const [index, component] of components.entries()) {
      const children = await entries(parent);
      const name = key(component);
      const matches = children.get(name) ?? [];
      const directory = index < components.length - 1;
      if (matches.length > 1) {
        throw new Error(
          `Ambiguous deployment path "${path.join(parent, component)}": ${matches.map((match) => match.spelling).join(", ")}`,
        );
      }
      const existing = matches[0];
      if (directory && existing !== undefined && !existing.directory) {
        throw new Error(
          `Deployment path component is not a directory: "${path.join(parent, existing.spelling)}"`,
        );
      }
      const spelling = existing?.spelling ?? component;
      if (existing === undefined) children.set(name, [{ spelling, directory }]);
      parent = path.join(parent, spelling);
    }
    return parent;
  };
}
