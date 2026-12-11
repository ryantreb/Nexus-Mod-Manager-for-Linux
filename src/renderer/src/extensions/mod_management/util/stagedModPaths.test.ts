import { lstat, mkdir, readdir, symlink } from "node:fs/promises";
import * as path from "node:path";

import { describe, expect, test } from "vitest";

import { makeTempDir, writeInto } from "../../../test-utils/tempDir";
import { assertInsideStaging, assertStagedSource, prepareStagedModPaths } from "./stagedModPaths";

describe("prepareStagedModPaths", () => {
  test("uses the directory selected by a symlinked staging folder", async () => {
    const scratch = await makeTempDir("vortex-staging-");
    const realStaging = path.join(scratch, "Staging Files");
    const configuredStaging = path.join(scratch, "Configured Staging");
    await mkdir(realStaging);
    await symlink(realStaging, configuredStaging, "junction");

    await expect(prepareStagedModPaths(configuredStaging, "Mixed Case Mod")).resolves.toEqual({
      destinationPath: path.join(realStaging, "Mixed Case Mod"),
      tempPath: path.join(realStaging, "Mixed Case Mod.installing"),
    });
    await expect(readdir(realStaging)).resolves.toEqual(["Mixed Case Mod"]);
  });

  test.each(["Mixed Case Mod", "Mixed Case Mod.installing"])(
    "preserves an existing link at %s and rejects the install",
    async (existingName) => {
      const scratch = await makeTempDir("vortex-staging-");
      const staging = path.join(scratch, "staging");
      const existing = path.join(scratch, "existing");
      await mkdir(staging);
      await writeInto(existing, "Existing File.txt");
      const link = path.join(staging, existingName);
      await symlink(existing, link, "junction");

      await expect(prepareStagedModPaths(staging, "Mixed Case Mod")).rejects.toThrow();
      await expect(readdir(staging)).resolves.toEqual([existingName]);
      await expect(readdir(existing)).resolves.toEqual(["Existing File.txt"]);
      expect((await lstat(link)).isSymbolicLink()).toBe(true);
    },
  );
});

describe("staged installer instructions", () => {
  test("rejects destinations outside the staging folder", async () => {
    const scratch = await makeTempDir("vortex-staging-");
    const staging = path.join(scratch, "staging");
    expect(() =>
      assertInsideStaging(staging, path.join(staging, "Mixed Case File.txt")),
    ).not.toThrow();
    expect(() => assertInsideStaging(staging, path.join(scratch, "staging sibling"))).toThrow(
      "outside the staging folder",
    );
  });

  test("requires an extracted file's physical path to stay inside the extraction folder", async () => {
    const scratch = await makeTempDir("vortex-staging-");
    const extraction = path.join(scratch, "extraction");
    const neighbor = path.join(scratch, "neighbor");
    await writeInto(extraction, "Mixed Case File.txt");
    await writeInto(neighbor, "Mixed Case File.txt");
    await symlink(neighbor, path.join(extraction, "Existing Link"), "junction");

    await expect(
      assertStagedSource(extraction, path.join(extraction, "Mixed Case File.txt")),
    ).resolves.toBeUndefined();
    await expect(
      assertStagedSource(extraction, path.join(extraction, "Existing Link", "Mixed Case File.txt")),
    ).rejects.toThrow("outside the staging folder");
  });
});
