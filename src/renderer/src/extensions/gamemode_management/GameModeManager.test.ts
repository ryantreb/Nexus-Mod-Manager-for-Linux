import { NexusGameDomain, NexusGameId, VortexGameId } from "@vortex/shared";
import { describe, it, expect, vi } from "vitest";

import type { IExtensionApi } from "@/types/IExtensionContext";
import type { IGame } from "@/types/IGame";
import Steam, { type ISteamEntry } from "@/util/Steam";

import { setKnownGames } from "./actions/session";
import { GameModeManager } from "./GameModeManager";
import { makeTierZeroGame } from "./tiered/tierZero";
import type { IGameStored } from "./types/IGameStored";

// util/Steam reads paths at import time and there is no ApplicationData here
vi.mock("../../util/getVortexPath", () => ({ default: vi.fn(() => "/tmp") }));
vi.mock("./util/detected_games/detectedGames", () => ({
  requestDetectedGames: vi.fn(async () => undefined),
}));

function makeKnownGame(id: string, overrides: Partial<IGame> = {}): IGame {
  return {
    id,
    name: `Game ${id}`,
    queryModPath: () => ".",
    executable: () => "game.exe",
    requiredFiles: [],
    ...overrides,
  } satisfies IGame;
}

function makeTierZeroEntry(domain: string) {
  return {
    gameId: NexusGameId(1234),
    domain: NexusGameDomain(domain),
    name: "Some Game",
    storeIDs: { steam: [], gog: [], epic: [] },
  };
}

function makeManager(extensionGames: IGame[]): { manager: GameModeManager; dispatched: any[] } {
  const dispatched: any[] = [];
  const manager = new GameModeManager({} as any, extensionGames, [], () => undefined);
  manager.attachToStore({ dispatch: (action: any) => dispatched.push(action) } as any);
  return { manager, dispatched };
}

function dispatchedKnownGames(dispatched: any[]): IGameStored[] {
  const actions = dispatched.filter((action) => action.type === setKnownGames.getType());
  return actions[actions.length - 1]?.payload ?? [];
}

describe("GameModeManager addGames", () => {
  it("makes the game visible in the registry and the manager snapshot", () => {
    const registry: IGame[] = [makeKnownGame("existing")];
    const { manager } = makeManager(registry);

    const game = makeKnownGame("added");
    manager.addGames([game]);

    expect(manager.games.some((iter) => iter.id === "added")).toBe(true);
    expect(registry.some((iter) => iter.id === "added")).toBe(true);
  });

  it("re-dispatches the known games including the added one", () => {
    const { manager, dispatched } = makeManager([makeKnownGame("existing")]);

    const game = makeTierZeroGame(makeTierZeroEntry("somegame"));
    manager.addGames([game]);

    const known = dispatchedKnownGames(dispatched);
    expect(known.map((iter) => iter.id)).toEqual(["existing", "somegame"]);
    // the synthesized game passes the validity shape check despite the
    // empty placeholder executable
    expect(known[1].executable).toBe("");
  });

  it("ignores games whose id is already known", () => {
    const registry: IGame[] = [makeKnownGame("existing")];
    const { manager, dispatched } = makeManager(registry);

    manager.addGames([makeKnownGame("existing", { name: "Different Object" })]);

    expect(manager.games).toHaveLength(1);
    expect(manager.games[0].name).not.toBe("Different Object");
    expect(dispatched).toHaveLength(1); // only the attachToStore dispatch
  });

  it("does not dispatch when nothing was added", () => {
    const { manager, dispatched } = makeManager([]);

    manager.addGames([]);

    expect(dispatched).toHaveLength(1);
  });

  it("works before the store is attached without dispatching", () => {
    const manager = new GameModeManager({} as any, [], [], () => undefined);
    expect(() => manager.addGames([makeKnownGame("added")])).not.toThrow();
    expect(manager.games).toHaveLength(1);
  });
});

describe("GameModeManager removeGames", () => {
  it("removes the game from the registry and the manager snapshot", () => {
    const game = makeKnownGame("removable");
    const registry: IGame[] = [makeKnownGame("existing"), game];
    const { manager } = makeManager(registry);

    manager.removeGames([VortexGameId("removable")]);

    expect(manager.games.some((iter) => iter.id === "removable")).toBe(false);
    expect(registry.some((iter) => iter.id === "removable")).toBe(false);
  });

  it("re-dispatches the known games without the removed one", () => {
    const { manager, dispatched } = makeManager([
      makeKnownGame("existing"),
      makeKnownGame("removable"),
    ]);

    manager.removeGames([VortexGameId("removable")]);

    expect(dispatchedKnownGames(dispatched).map((iter) => iter.id)).toEqual(["existing"]);
  });

  it("does not dispatch for unknown domains", () => {
    const { manager, dispatched } = makeManager([makeKnownGame("existing")]);

    manager.removeGames([VortexGameId("unknown")]);

    expect(dispatched).toHaveLength(1);
    expect(manager.games).toHaveLength(1);
  });
});

describe.skipIf(process.platform !== "linux")("GameModeManager Steam recovery", () => {
  it("offers to re-scan a discovered Proton install and clears its warning after initialization", async () => {
    const entry: ISteamEntry = {
      appid: "42",
      gamePath: "/games/game",
      gameStoreId: "steam",
      name: "Example Game",
      usesProton: true,
      prefixState: "missing",
    };
    const reloadGames = vi.spyOn(Steam, "reloadGames").mockImplementation(async (executable) => {
      expect(executable?.(entry)).toBe("/games/game/game.exe");
    });
    const allGames = vi.spyOn(Steam, "allGames").mockResolvedValue([entry]);
    const sendNotification = vi.fn<IExtensionApi["sendNotification"]>();
    const dismissNotification = vi.fn<IExtensionApi["dismissNotification"]>();
    const manager = new GameModeManager(
      { sendNotification, dismissNotification } as unknown as IExtensionApi,
      [makeKnownGame("example-game", { queryArgs: { steam: "42" } })],
      [],
      () => undefined,
    );
    manager.attachToStore({
      dispatch: vi.fn(),
      getState: () => ({
        settings: {
          gameMode: {
            discovered: {
              "example-game": { path: entry.gamePath, store: "steam", pathSetManually: true },
            },
          },
        },
      }),
    } as unknown as Parameters<typeof manager.attachToStore>[0]);

    try {
      await manager.startQuickDiscovery();

      const id = "steam-prefix-example-game";
      expect(sendNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          id,
          message: expect.stringContaining("Launch the game in Steam"),
          actions: [expect.objectContaining({ title: "Re-scan" })],
        }),
      );

      allGames.mockResolvedValue([{ ...entry, prefixState: "ready" }]);
      await manager.startQuickDiscovery();
      expect(dismissNotification).toHaveBeenCalledWith(id);
    } finally {
      reloadGames.mockRestore();
      allGames.mockRestore();
    }
  });
});
