import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, test } from "vitest";

import { makeGame } from "../../../test-utils/builders";
import { makeTempDir } from "../../../test-utils/tempDir";
import { getDeploymentNormalize, hasDeploymentGameFiles } from "./deploymentPaths";

test.runIf(process.platform === "linux")(
  "suspends deployment at an empty game location",
  async () => {
    const game = makeGame({ executable: () => "Game.exe", requiredFiles: ["Game.exe"] });
    const path = await makeTempDir("vortex-library-");
    const discovery = { path };

    await expect(hasDeploymentGameFiles(game, discovery)).resolves.toBe(false);
    await writeFile(join(path, "game.exe"), "");
    await expect(hasDeploymentGameFiles(game, discovery)).resolves.toBe(true);
  },
);

test.runIf(process.platform === "linux")(
  "folds Windows names and preserves native Linux case",
  async () => {
    const destination = await makeTempDir("vortex-deploy-");
    await writeFile(join(destination, "Case Probe.txt"), "");
    const discovery = { path: destination };
    const forWindows = await getDeploymentNormalize(
      makeGame({ executable: () => "Game.EXE" }),
      discovery,
      destination,
    );
    const forLinux = await getDeploymentNormalize(
      makeGame({ executable: () => "Game" }),
      discovery,
      destination,
    );
    expect(forWindows("textures/Widget.png")).toEqual(forWindows("Textures/widget.png"));
    expect(forLinux("textures/Widget.png")).not.toEqual(forLinux("Textures/widget.png"));
  },
);
