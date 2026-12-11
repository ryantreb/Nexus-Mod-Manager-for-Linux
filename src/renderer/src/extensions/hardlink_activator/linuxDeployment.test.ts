import { mkdir, readFile, readdir, rename, symlink, writeFile } from "node:fs/promises";

import { expect } from "vitest";

import { test } from "../../test-utils/deploymentTest";
import { BACKUP_TAG } from "../mod_management/LinkingDeployment";
import { filesStillDeployed } from "../mod_management/util/activationStore";

const linuxTest = test.runIf(process.platform === "linux");

linuxTest(
  "uses the existing game spelling for Windows paths and retains it in the manifest",
  async ({ makeDeployment }) => {
    const h = makeDeployment({ files: { "mixed folder/new File.txt": "mod contents" } });
    await mkdir(h.inGame("Mixed Folder"));
    await writeFile(h.inGame("Mixed Folder/New File.txt"), "original");

    const manifest = await h.deploy();
    await expect(readFile(h.inGame("Mixed Folder/New File.txt"), "utf8")).resolves.toBe(
      "mod contents",
    );
    expect(manifest).toMatchObject([
      { relPath: "mixed folder/new File.txt", deployedRelPath: "Mixed Folder/New File.txt" },
    ]);

    await h.remove(manifest);
    await expect(readFile(h.inGame("Mixed Folder/New File.txt"), "utf8")).resolves.toBe("original");
  },
);

linuxTest(
  "purging does not follow a game subfolder moved outside the deployment root",
  async ({ makeDeployment }) => {
    const gameId = "linux-purge";
    const h = makeDeployment({ gameId, files: { "Textures/mod.txt": "mod contents" } });
    const manifest = await h.deploy();
    const outside = `${h.gameDir}-external`;
    await rename(h.inGame("Textures"), outside);
    await symlink(outside, h.inGame("Textures"));

    await expect(
      h.method.purge(h.stagingDir, h.gameDir, gameId, undefined, manifest),
    ).rejects.toThrow("Deployment path component is not a directory");
    await expect(readFile(`${outside}/mod.txt`, "utf8")).resolves.toBe("mod contents");
  },
);

linuxTest(
  "reports ambiguous case in a Windows game's existing folders before deploying",
  async ({ makeDeployment }) => {
    const h = makeDeployment({ files: { "mixed folder/new File.txt": "mod contents" } });
    await mkdir(h.inGame("Mixed Folder"));
    await mkdir(h.inGame("mixed folder"));

    await expect(h.deploy()).rejects.toThrow("Ambiguous deployment path");
    await expect(readdir(h.inGame("Mixed Folder"))).resolves.toEqual([]);
    await expect(readdir(h.inGame("mixed folder"))).resolves.toEqual([]);
  },
);

linuxTest(
  "allows a native game to deploy two files differing only in case",
  async ({ makeDeployment }) => {
    const h = makeDeployment({
      files: { "Case Name.txt": "capital", "case name.txt": "lower" },
      normalize: (relative) => relative,
    });

    const manifest = await h.deploy();
    expect(manifest).toHaveLength(2);
    await expect(readFile(h.inGame("Case Name.txt"), "utf8")).resolves.toBe("capital");
    await expect(readFile(h.inGame("case name.txt"), "utf8")).resolves.toBe("lower");
  },
);

linuxTest("a mod file cannot replace an existing game directory", async ({ makeDeployment }) => {
  const h = makeDeployment({ files: { Textures: "mod contents" } });
  await mkdir(h.inGame("Textures"));
  await writeFile(h.inGame("Textures/original.txt"), "original");

  await expect(h.deploy()).resolves.toEqual([]);
  await expect(readFile(h.inGame("Textures/original.txt"), "utf8")).resolves.toBe("original");
  await expect(readdir(h.gameDir)).resolves.toEqual(["Textures"]);
});

linuxTest(
  "removing a mod keeps an external replacement and its original backup",
  async ({ makeDeployment }) => {
    const h = makeDeployment({ files: { "Case Name.txt": "mod contents" } });
    const slot = h.inGame("Case Name.txt");
    const backup = slot + BACKUP_TAG;
    await writeFile(slot, "original");
    const manifest = await h.deploy();
    const replacement = h.inGame("replacement.txt");
    await writeFile(replacement, "external edit");
    await rename(replacement, slot);

    await expect(h.remove(manifest)).resolves.toEqual([]);
    await expect(readFile(slot, "utf8")).resolves.toBe("external edit");
    await expect(readFile(backup, "utf8")).resolves.toBe("original");
  },
);

linuxTest(
  "purging restores the original bytes and leaves unmanaged files intact",
  async ({ makeDeployment }) => {
    const gameId = "linux-purge";
    const h = makeDeployment({ gameId, files: { "data.bin": "mod contents", "new.txt": "mod" } });
    const original = Buffer.from([0x00, 0xff, 0x20]);
    const sentinel = Buffer.from([0x49, 0x50, 0x00]);
    await writeFile(h.inGame("data.bin"), original);
    await writeFile(h.inGame("unmanaged.bin"), sentinel);

    const manifest = await h.deploy();
    await expect(readFile(h.inGame("data.bin"), "utf8")).resolves.toBe("mod contents");
    await expect(
      h.method.purge(h.stagingDir, h.gameDir, gameId, undefined, manifest),
    ).resolves.toEqual([]);

    await expect(readFile(h.inGame("data.bin"))).resolves.toEqual(original);
    await expect(readFile(h.inGame("unmanaged.bin"))).resolves.toEqual(sentinel);
    expect((await readdir(h.gameDir)).sort()).toEqual(["data.bin", "unmanaged.bin"]);
  },
);

linuxTest(
  "purging retains edits to a deployed hardlink and keeps the original backup",
  async ({ makeDeployment }) => {
    const gameId = "linux-purge";
    const h = makeDeployment({ gameId, files: { "edited.txt": "mod contents" } });
    const output = h.inGame("edited.txt");
    await writeFile(output, "original");
    const manifest = await h.deploy();
    await writeFile(output, "external edit with a different size");

    await expect(
      h.method.purge(h.stagingDir, h.gameDir, gameId, undefined, manifest),
    ).resolves.toEqual(manifest);
    await expect(readFile(output, "utf8")).resolves.toBe("external edit with a different size");
    await expect(readFile(output + BACKUP_TAG, "utf8")).resolves.toBe("original");
  },
);

linuxTest(
  "a missing deployment folder keeps the manifest available for retry",
  async ({ makeDeployment }) => {
    const gameId = "linux-purge";
    const h = makeDeployment({ gameId, files: { "mod.txt": "mod contents" } });
    const manifest = await h.deploy();
    const disconnected = `${h.gameDir}-disconnected`;
    await rename(h.gameDir, disconnected);

    const purge = () => h.method.purge(h.stagingDir, h.gameDir, gameId, undefined, manifest);
    await expect(purge()).rejects.toMatchObject({ code: "ENOENT" });
    await expect(filesStillDeployed(h.gameDir, manifest)).resolves.toEqual(manifest);

    await rename(disconnected, h.gameDir);
    await expect(purge()).resolves.toEqual([]);
    await expect(readdir(h.gameDir)).resolves.toEqual([]);
  },
);
