import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { expect, it } from "vitest";
import { checkStagedInjector } from "./binaryMods";

it.runIf(process.platform === "linux")("rejects a staged Windows library only for the native executable", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "bg3-binary-"));
  try {
    await mkdir(path.join(root, "bin"));
    await writeFile(path.join(root, "bin/bg3"), "");
    const pe = Buffer.alloc(68);
    pe.write("MZ"); pe.writeUInt32LE(64, 60); pe.write("PE", 64);
    await writeFile(path.join(root, "bin/DWrite.dll"), pe);
    await expect(checkStagedInjector(root, root)).rejects.toThrow("Windows injector");
    await rm(path.join(root, "bin/bg3"));
    await expect(checkStagedInjector(root, root)).resolves.toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
