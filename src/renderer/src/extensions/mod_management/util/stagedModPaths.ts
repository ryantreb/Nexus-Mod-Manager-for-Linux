import { lstat, mkdir, realpath } from "node:fs/promises";
import * as path from "node:path";

export function assertInsideStaging(root: string, target: string): void {
  const relative = path.relative(root, target);
  if (path.isAbsolute(relative) || relative === ".." || relative.startsWith(".." + path.sep)) {
    throw new Error(`Mod installation path is outside the staging folder: ${target}`);
  }
}

export async function assertStagedSource(root: string, source: string): Promise<void> {
  assertInsideStaging(root, source);
  try {
    const entry = await lstat(source);
    if (!entry.isFile()) {
      throw new Error(`Mod installation source is not a regular file: ${source}`);
    }
    assertInsideStaging(root, await realpath(source));
  } catch (err) {
    // Missing installer sources are already reported by the transfer step.
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      throw err;
    }
  }
}

export async function prepareStagedModPaths(stagingFolder: string, modId: string) {
  // The user can intentionally select a symlink as the staging folder.
  const root = await realpath(stagingFolder);
  if (modId === "" || modId === "." || modId === ".." || path.basename(modId) !== modId) {
    throw new Error(`Invalid mod installation folder name: ${modId}`);
  }
  const destinationPath = path.join(root, modId);
  const tempPath = destinationPath + ".installing";
  assertInsideStaging(root, destinationPath);
  assertInsideStaging(root, tempPath);

  try {
    if (!(await lstat(tempPath)).isDirectory()) {
      throw new Error(`Mod extraction path is not a directory: ${tempPath}`);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      throw err;
    }
  }

  // Reserve a fresh directory atomically so installation cannot traverse any
  // existing contents at this mod's destination.
  await mkdir(destinationPath);
  return { destinationPath, tempPath };
}
