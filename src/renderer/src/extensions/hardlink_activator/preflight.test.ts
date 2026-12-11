import { statSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, onTestFinished } from "vitest";

import { test } from "../../test-utils/deploymentTest";

const gameId = "example-linux-deploy";
const canTestDistinctMounts =
  process.platform === "linux" &&
  statSync("/dev/shm", { throwIfNoEntry: false })?.dev !== statSync(tmpdir()).dev &&
  statSync("/dev/shm", { throwIfNoEntry: false })?.isDirectory();

test.runIf(canTestDistinctMounts)(
  "reports a real cross-device link failure and leaves both folders clean",
  async ({ makeDeployment }) => {
    const h = makeDeployment({ gameId, files: { "Test Mod.txt": "sample" } });
    const gameFolder = await mkdtemp("/dev/shm/vortex-deploy-");
    onTestFinished(() => rm(gameFolder, { recursive: true, force: true }));
    const output = join(gameFolder, "mods");
    await mkdir(output);
    h.setState((state) => {
      state.settings.gameMode.discovered[gameId] = { path: gameFolder };
      state.settings.mods.installPath[gameId] = h.stagingDir;
    });
    const initialStaging = await readdir(h.stagingDir);

    const reason = h.method.isSupported(h.api.getState(), gameId, "");
    expect(reason?.description(h.api.translate)).toContain("same drive");
    expect(reason?.solution?.(h.api.translate)).toContain("mod staging folder");
    await expect(readdir(h.stagingDir)).resolves.toEqual(initialStaging);
    await expect(readdir(output)).resolves.toEqual([]);
  },
);

test.runIf(process.platform === "linux" && process.getuid() !== 0)(
  "reports a read-only deployment directory before any files are written",
  async ({ makeDeployment }) => {
    const h = makeDeployment({ gameId, files: { "Test Mod.txt": "sample" } });
    const output = join(h.gameDir, "mods");
    await mkdir(output);
    h.setState((state) => {
      state.settings.gameMode.discovered[gameId] = { path: h.gameDir };
      state.settings.mods.installPath[gameId] = h.stagingDir;
    });

    await chmod(output, 0o555);
    try {
      const reason = h.method.isSupported(h.api.getState(), gameId, "");
      expect(reason?.description(h.api.translate)).toContain("Can't write");
      expect(reason?.solution?.(h.api.translate)).toContain("write permission");
      await expect(readdir(output)).resolves.toEqual([]);
    } finally {
      await chmod(output, 0o755);
    }
  },
);
