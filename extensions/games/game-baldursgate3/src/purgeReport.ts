import { createHash } from "node:crypto";
import { mkdir, readFile, stat } from "node:fs/promises";
import * as path from "node:path";
import { selectors, types, util } from "@nexusmods/vortex-api";
import { GAME_ID } from "./common";
import { installedPackages } from "./linuxDiagnostics";
import { writeProfileFile } from "./profileFiles";
import { modsPath } from "./util";

export function comparePurge(current: string[], managed: Set<string>, previous: string[]) {
  const before = new Set(previous);
  return {
    recorded: current.filter((p) => managed.has(p)),
    remaining: current.filter((p) => !managed.has(p) && before.has(p)),
    added: current.filter((p) => !managed.has(p) && !before.has(p)),
  };
}

export async function reportPurge(api: types.IExtensionApi, justPurged: boolean) {
  const directory = path.join(util.getVortexPath("userData"), GAME_ID, "purge-history");
  const key = createHash("sha256").update(modsPath()).digest("hex");
  const snapshot = path.join(directory, key + ".json");
  let previous: string[];
  if (!justPurged) {
    try { previous = JSON.parse(await readFile(snapshot, "utf8")); }
    catch (error) { if (error.code === "ENOENT") return; throw error; }
  }
  const current = await installedPackages();
  const manifest = await util.getManifest(api, "", GAME_ID);
  const recorded = new Set<string>();
  const unverified = new Set<string>();
  const present = new Set(current);
  const staging = manifest.stagingPath ?? selectors.installPathForGame(api.getState(), GAME_ID);
  for (const file of manifest.files) {
    const name = path.normalize(file.deployedRelPath ?? path.join(file.target ?? "", file.relPath));
    if (!present.has(name)) continue;
    if (staging && ["hardlink_activator", "symlink_activator", "symlink_activator_elevated"].includes(manifest.deploymentMethod)) {
      try {
        const source = await stat(path.join(staging, file.source, file.relPath), { bigint: true });
        const deployed = await stat(path.join(modsPath(), name), { bigint: true });
        if (source.dev === deployed.dev && source.ino === deployed.ino) recorded.add(name);
      } catch { unverified.add(name); }
    } else unverified.add(name);
  }
  const known = new Set([...recorded, ...unverified]);
  if (justPurged) {
    previous = current.filter((name) => !known.has(name));
    await mkdir(directory, { recursive: true });
    await writeProfileFile(snapshot, JSON.stringify(previous));
  }
  const result = comparePurge(current, known, previous);
  const id = "bg3-purge-report";
  if (!justPurged && !result.added.length && !result.remaining.length && !unverified.size) { api.dismissNotification(id); return; }
  api.sendNotification({
    id, type: current.length ? "warning" : "success", title: "BG3 packages after purge",
    message: "{{left}} untracked at purge, {{added}} newly detected, {{managed}} verified Vortex links, {{unknown}} ownership unverified.",
    replace: { left: result.remaining.length, added: result.added.length, managed: recorded.size, unknown: unverified.size },
    actions: [{title: "Details", action: () => api.showDialog("info", "BG3 packages after purge", {
      text: [
        api.translate("Untracked files present at purge"), ...result.remaining,
        api.translate("New untracked files. BG3 subscriptions can restore packages."), ...result.added,
        api.translate("Verified Vortex links"), ...recorded,
        api.translate("Paths recorded by Vortex with unverified ownership"), ...unverified,
      ].join("\n"),
    }, [{label: "Close"}])}],
  });
}
