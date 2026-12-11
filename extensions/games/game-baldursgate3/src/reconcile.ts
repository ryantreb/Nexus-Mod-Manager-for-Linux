import type { types } from "@nexusmods/vortex-api";
import type { ICacheEntry } from "./cache";

export type PackageModule = ICacheEntry & { entryId: string };

const baseIds = new Set(["cb555efe-2d9e-131f-8195-a89329d218ea", "28ac9ce2-2aba-8cda-b3b5-6e922f71b6b8"]);
export function compareModuleOrder(order: types.LoadOrder, gameIds: string[]) {
  const desired = [...new Set(order.filter((e) => e.enabled && !e.data?.isListed && e.data?.uuid)
    .map((e) => e.data.uuid.toLowerCase() as string))];
  const active = [...new Set(gameIds.map((id) => id.toLowerCase()).filter((id) => !baseIds.has(id)))];
  const desiredSet = new Set(desired), activeSet = new Set(active);
  return {
    pending: desired.filter((id) => !activeSet.has(id)),
    gameOnly: active.filter((id) => !desiredSet.has(id)),
    reordered: desired.filter((id) => activeSet.has(id)).join() !== active.filter((id) => desiredSet.has(id)).join(),
  };
}

export function importModuleOrder(paks: PackageModule[], gameIds: string[], previous: types.LoadOrder): types.LoadOrder {
  const rank = new Map(gameIds.map((id, index) => [id.toLowerCase(), index]));
  const disabled = new Set(previous.filter((e) => !e.enabled).map((e) => e.data?.uuid?.toLowerCase()).filter(Boolean));
  const key = (pak: PackageModule) => pak.info.uuid?.toLowerCase();
  return paks.filter((pak) => pak.mod || rank.has(key(pak)) || disabled.has(key(pak)) || pak.info.isListed)
    .sort((a, b) => Number(b.isListed) - Number(a.isListed) ||
      (rank.get(key(a)) ?? Infinity) - (rank.get(key(b)) ?? Infinity))
    .map((pak) => ({
      id: pak.entryId, modId: pak.mod?.id, name: pak.info.name || pak.fileName,
      enabled: !disabled.has(key(pak)) && (pak.isListed || rank.has(key(pak))),
      locked: pak.isListed, data: pak.info,
    }));
}
