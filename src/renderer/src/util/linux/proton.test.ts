import { mkdir, writeFile } from "node:fs/promises";
import * as path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir, writeInto } from "../../test-utils/tempDir";
import { getProtonInfo, readSteamCompatToolMapping } from "./proton";

describe("Steam game compatibility", () => {
  it.each([
    { executable: "NativeGame", prefix: "pfx/drive_c", usesProton: false, prefixState: undefined },
    { executable: "Game.exe", prefix: "pfx/drive_c", usesProton: true, prefixState: "ready" },
    { executable: "Game.exe", prefix: "pfx", usesProton: true, prefixState: "missing" },
    { executable: "Game.exe", prefix: "", usesProton: true, prefixState: "missing" },
    { executable: "Game.exe", prefix: undefined, usesProton: true, prefixState: "missing" },
    { executable: undefined, prefix: "pfx/drive_c", usesProton: undefined, prefixState: undefined },
  ])(
    "classifies $executable with prefix directory $prefix",
    async ({ executable, prefix, usesProton, prefixState }) => {
      const steam = await makeTempDir("steam-");
      const steamApps = path.join(steam, "steamapps");
      const gameDir = path.join(steamApps, "common", "Game");
      await mkdir(gameDir, { recursive: true });
      if (executable !== undefined) await writeInto(gameDir, executable);
      if (prefix !== undefined) {
        await mkdir(path.join(steamApps, "compatdata", "42", prefix), { recursive: true });
      }

      const info = await getProtonInfo(
        steam,
        steamApps,
        "42",
        executable === undefined ? undefined : path.join(gameDir, executable),
      );

      expect(info.usesProton).toBe(usesProton);
      expect(info.prefixState).toBe(prefixState);
    },
  );

  it("honours forced Proton when a native executable remains installed", async () => {
    const steam = await makeTempDir("steam-");
    await writeInto(steam, "bg3");
    const info = await getProtonInfo(steam, steam, "1086940", path.join(steam, "bg3"), "GE-Proton9");
    expect(info.usesProton).toBe(true);
    expect(info.forcedProton).toBe(true);
  });

  it("uses an explicit Proton mapping when the game executable is unknown", async () => {
    const steam = await makeTempDir("steam-");
    const steamApps = path.join(steam, "steamapps");
    await mkdir(path.join(steam, "config"));
    await writeFile(
      path.join(steam, "config", "config.vdf"),
      `"InstallConfigStore"
{
  "Software"
  {
    "Valve"
    {
      "Steam"
      {
        "CompatToolMapping"
        {
          "42"
          {
            "name" "proton_experimental"
          }
        }
      }
    }
  }
}`,
    );

    const mapping = await readSteamCompatToolMapping(steam);
    await expect(
      getProtonInfo(steam, steamApps, "42", undefined, mapping["42"].name),
    ).resolves.toMatchObject({
      usesProton: true,
      prefixState: "missing",
    });
    await expect(
      getProtonInfo(
        steam,
        steamApps,
        "42",
        path.join(steamApps, "common", "Game", "ExpectedExecutable"),
        mapping["42"].name,
      ),
    ).resolves.toEqual({});
  });
});
