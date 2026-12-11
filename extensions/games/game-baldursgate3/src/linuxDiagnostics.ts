import { homedir } from "node:os";
import { diagnoseLaunch } from "./launchDiagnosis";
import { readdir, stat } from "node:fs/promises";
import * as path from "node:path";
import type { types } from "@nexusmods/vortex-api";
import { readFileLimit, fileBudgetWarning } from "./fileBudget";
import { isNativeGame } from "./linuxGame";
import { getGamePath, modsPath } from "./util";

export async function installedPackages(): Promise<string[]> {
  try {
    const entries = await readdir(modsPath(), { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries.filter((entry) => /\.pak$/i.test(entry.name))) {
      if (entry.isFile() || (entry.isSymbolicLink() && await stat(path.join(modsPath(), entry.name))
        .then((target) => target.isFile(), (error) => { if (error.code !== "ENOENT") throw error; return false; }))) {
        files.push(entry.name);
      }
    }
    return files.sort();
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

export async function checkLinuxSetup(api: types.IExtensionApi, manual = false) {
  const game = getGamePath(api);
  const id = "bg3-file-budget";
  if (!isNativeGame(game)) { api.dismissNotification(id); api.dismissNotification("bg3-package-compatibility"); return; }
  const packages = await installedPackages();
  const limit = packages.length ? await readFileLimit(path.join(game, "bin/bg3")).catch(() => undefined) : undefined;
  const message = fileBudgetWarning(packages.length, limit);
  if (message) api.sendNotification({ id, type: "warning", title: "BG3 open-file limit", message });
  else {
    api.dismissNotification(id);
    if (manual) api.sendNotification({ type: "info", message: "Checked {{count}} installed packages. No open-file limit warning.", replace: { count: packages.length }, displayMS: 5000 });
  }
}

export async function showLaunchDiagnosis(api: types.IExtensionApi) {
  const state = process.env.XDG_STATE_HOME || path.join(homedir(), ".local/state");
  const data = process.env.XDG_DATA_HOME || path.join(homedir(), ".local/share");
  const text = await diagnoseLaunch(path.join(state, "Larian Studios", "Baldur's Gate 3", "logs"),
    path.join(data, "bg3le", "logs"));
  await api.showDialog("info", "Last BG3 launch", { text }, [{ label: "Close" }]);
}
