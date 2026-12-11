import { log } from "@/logging";
import type { IGameStore } from "@/types/IGameStore";
import getNormalizeFunc from "@/util/getNormalizeFunc";

export async function identifyStore(
  gamePath: string,
  stores: IGameStore[],
): Promise<string | undefined> {
  let normalizePromise: ReturnType<typeof getNormalizeFunc> | undefined;

  const fallback = async (gamePath: string, store: IGameStore): Promise<boolean> => {
    try {
      // TODO: Bluebird to native
      const normalize = await Promise.resolve((normalizePromise ??= getNormalizeFunc(gamePath)));
      const games = await store.allGames();
      return games.find((game) => normalize(game.gamePath) === normalize(gamePath)) !== undefined;
    } catch {
      return false;
    }
  };

  for (const store of stores) {
    try {
      const matches =
        (await store.identifyGame?.(gamePath, (gamePath) => fallback(gamePath, store))) ??
        (await fallback(gamePath, store));
      if (matches) return store.id;
    } catch (err) {
      log("warn", "Failed to identify game store", { gamePath, store: store.id, err });
      if (await fallback(gamePath, store)) return store.id;
    }
  }

  return undefined;
}
