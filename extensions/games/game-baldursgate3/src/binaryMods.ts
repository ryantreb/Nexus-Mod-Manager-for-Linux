import { open, readdir } from "node:fs/promises";
import * as path from "node:path";

import { isNativeGame } from "./linuxGame";

async function isWindowsLibrary(file: string) {
  const fd = await open(file, "r");
  try {
    const header = Buffer.alloc(64);
    if ((await fd.read(header, 0, 64, 0)).bytesRead !== 64 || header.readUInt16LE() !== 0x5a4d) return false;
    const signature = Buffer.alloc(4);
    return (await fd.read(signature, 0, 4, header.readUInt32LE(60))).bytesRead === 4
      && signature.readUInt32LE() === 0x4550;
  } finally {
    await fd.close();
  }
}

export async function checkInjectorFiles(game: string, root: string, files: string[]) {
  if (!isNativeGame(game)) return;
  for (const relative of files.filter((name) => /\.(dll|asi)$/i.test(name))) {
    const file = path.resolve(root, relative);
    if (!file.startsWith(path.resolve(root) + path.sep)) throw new Error("Invalid injector path");
    if (await isWindowsLibrary(file)) {
      throw new Error(`${relative} is a Windows injector. Disable this mod for native BG3 or select its Windows build in Steam.`);
    }
  }
}

export async function checkStagedInjector(game: string, root: string) {
  const files = await readdir(root, { recursive: true, withFileTypes: true });
  await checkInjectorFiles(game, root, files.filter((f) => f.isFile())
    .map((f) => path.relative(root, path.join(f.parentPath, f.name))));
}
