import { expect, it } from "vitest";
import { compareModuleOrder, importModuleOrder } from "./reconcile";

it("imports two identically named modules by UUID and preserves disabled choices", () => {
  const paks = ["first", "second", "third"].map((uuid) => ({
    entryId: uuid, mod: {id: "bundle"}, info: {uuid, name: "Shared name"}, isListed: false,
  })) as any;
  const result = importModuleOrder(paks, ["SECOND", "FIRST"], [{enabled:false, data:{uuid:"first"}}] as any);
  expect(result.map((e) => [e.id, e.enabled])).toEqual([["second",true],["first",false],["third",false]]);
  expect(compareModuleOrder(result, ["SECOND", "external"])).toEqual({pending:[],gameOnly:["external"],reordered:false});
});
