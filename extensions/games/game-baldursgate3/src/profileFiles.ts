import { randomUUID } from "node:crypto";
import { rename, rm, stat, writeFile } from "node:fs/promises";

const pending = new Map<string, Promise<void>>();

export function writeProfileFile(target: string, contents: string): Promise<void> {
  const previous = pending.get(target) ?? Promise.resolve();
  const write = previous.catch(() => {}).then(async () => {
    const temp = target + "." + randomUUID() + ".tmp";
    const mode = await stat(target).then((file) => file.mode, (error) => {
      if (error.code !== "ENOENT") throw error;
      return 0o600;
    });
    try {
      await writeFile(temp, contents, { flag: "wx", mode, flush: true });
      await rename(temp, target);
    } finally {
      await rm(temp, { force: true });
    }
  });
  pending.set(target, write);
  return write.finally(() => {
    if (pending.get(target) === write) pending.delete(target);
  });
}
