import { createReadStream, existsSync } from "fs";
import * as os from "os";
import * as path from "path";

type SteamDiscovery = { path?: string; store?: string; steamForcedProton?: boolean };
let getDiscovery: () => SteamDiscovery | undefined = () => undefined;

export function setSteamDiscovery(lookup: typeof getDiscovery) {
  getDiscovery = lookup;
}

export function isNativeGame(gamePath?: string) {
  const discovery = getDiscovery();
  if (discovery?.path === gamePath && discovery?.store === "steam" && discovery.steamForcedProton) return false;
  return process.platform === "linux" && !!gamePath && existsSync(path.join(gamePath, "bin", "bg3"));
}

export function linuxDataRoot(gamePath?: string) {
  if (gamePath && !isNativeGame(gamePath)) {
    const prefix = process.env.STEAM_COMPAT_DATA_PATH ??
      path.resolve(gamePath, "../../compatdata/1086940");
    return path.join(prefix, "pfx/drive_c/users/steamuser/AppData/Local");
  }
  return process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local/share");
}

// The native executable embeds its product version as a NUL-delimited string.
export async function nativeVersion(gamePath: string): Promise<string> {
  let tail = "";
  for await (const chunk of createReadStream(path.join(gamePath, "bin/bg3"), { encoding: "latin1" })) {
    const data = tail + chunk;
    const match = /\x00(4\.1\.\d{1,4}\.\d{6,10})\x00/.exec(data);
    if (match) return match[1];
    tail = data.slice(-32);
  }
  throw new Error("Could not read the Baldur's Gate 3 Linux game version");
}
