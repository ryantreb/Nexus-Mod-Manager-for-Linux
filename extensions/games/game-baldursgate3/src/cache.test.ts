import { expect, it, vi } from "vitest";
const { list, stat, save } = vi.hoisted(() => ({
  list: vi.fn(async () => ["Mods/Example/meta.lsx"]), stat: vi.fn(async () => ({ ctimeMs: 1 })),
  save: vi.fn(async (_path: string, _data: string) => {}),
}));
vi.mock("@nexusmods/vortex-api", () => ({
  fs: { statAsync: stat, ensureDirWritableAsync: vi.fn(), readFileAsync: vi.fn().mockRejectedValue({code:"ENOENT"}) },
  selectors: { lastActiveProfileForGame: () => "test", installPathForGame: () => "/staging/mods" },
  util: { writeFileAtomic: save }, log: vi.fn(),
}));
vi.mock("./divineWrapper", () => ({ listPackage: list }));
vi.mock("./util", () => ({ extractPackageModules: async () => [{ uuid: "test" }] }));
import PakInfoCache from "./cache";

it("reuses all 1200 packages and invalidates changed and removed entries", async () => {
  const api = { getState: () => ({}) } as any;
  const cache = new PakInfoCache(api);
  const files = Array.from({length: 1200}, (_, i) => `Mod${i}.pak`);
  for (const file of [...files, ...files]) await cache.getCacheEntry(api, file);
  expect(list).toHaveBeenCalledTimes(1200);
  stat.mockResolvedValueOnce({ ctimeMs: 2 });
  await cache.getCacheEntry(api, files[0]);
  expect(list).toHaveBeenCalledTimes(1201);
  await cache.retainPackages(files.slice(1));
  await cache.save();
  expect(JSON.parse(save.mock.lastCall![1])).toHaveLength(1199);
});
