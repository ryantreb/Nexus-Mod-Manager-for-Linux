import { readdir, readFile, realpath, stat } from "node:fs/promises";
import * as path from "node:path";

export interface FileLimit { soft: number; source: "BG3" | "Steam"; pid: string }

export async function readFileLimit(gameExecutable: string, proc = "/proc"): Promise<FileLimit | undefined> {
  const executable = await realpath(gameExecutable);
  let steam: FileLimit | undefined;
  for (const pid of await readdir(proc)) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const root = path.join(proc, pid);
      if ((await stat(root)).uid !== process.getuid()) continue;
      const command = await realpath(path.join(root, "exe"));
      const source = command === executable ? "BG3" : path.basename(command) === "steam" ? "Steam" : undefined;
      if (!source) continue;
      const limits = await readFile(path.join(root, "limits"), "utf8");
      const soft = /^Max open files\s+(\d+|unlimited)\s+/m.exec(limits)?.[1];
      if (soft === undefined) continue;
      const limit = { source, pid, soft: soft === "unlimited" ? Infinity : Number(soft) } as FileLimit;
      if (source === "BG3") return limit;
      steam = limit;
    } catch { /* Processes can exit or be inaccessible. */ }
  }
  return steam;
}

export function fileBudgetWarning(count: number, limit?: FileLimit): string | undefined {
  // Allow some space for game assets, libraries, sockets and saves.
  if (count === 0 || (limit ? count + 128 < limit.soft : count < 900)) return;
  const measurement = !limit ? "The game process limit could not be measured." :
    limit.source === "BG3" ? `BG3's measured soft limit is ${limit.soft}.` :
    `Steam's soft limit is ${limit.soft}. The game may inherit a different limit.`;
  return `${count} mod packages are installed. ${measurement} BG3 also opens game files. ` +
    "Reduce the deployed package count and check again. With BG3 running, verify its limit with prlimit --pid <BG3-PID> --nofile.";
}
