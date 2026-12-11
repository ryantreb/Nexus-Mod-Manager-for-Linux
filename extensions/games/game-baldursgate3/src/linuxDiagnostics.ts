import { readdir } from "node:fs/promises";
import * as path from "node:path";
import type { types } from "@nexusmods/vortex-api";
import { readFileLimit, fileBudgetWarning } from "./fileBudget";
import { isNativeGame } from "./linuxGame";
import { getGamePath, modsPath } from "./util";

export async function installedPackages(): Promise<string[]> {
  try {
    return (await readdir(modsPath(), { withFileTypes: true }))
      .filter((entry) => !entry.isDirectory() && /\.pak$/i.test(entry.name)).map((entry) => entry.name).sort();
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

export async function checkLinuxSetup(api: types.IExtensionApi) {
  const game = getGamePath(api);
  if (!isNativeGame(game)) return;
  const packages = await installedPackages();
  const limit = packages.length ? await readFileLimit(path.join(game, "bin/bg3")).catch(() => undefined) : undefined;
  const message = fileBudgetWarning(packages.length, limit);
  const id = "bg3-file-budget";
  if (message) api.sendNotification({ id, type: "warning", title: "BG3 open-file limit", message });
  else api.dismissNotification(id);
}
