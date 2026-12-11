import { expect, it, vi } from "vitest";
vi.mock("./util", () => ({}));
vi.mock("./linuxDiagnostics", () => ({}));
import { comparePurge } from "./purgeReport";
it("distinguishes an unowned survivor, a later download and a new Vortex deployment", () => {
  expect(comparePurge(["old.pak","back.pak","vortex.pak"],new Set(["vortex.pak"]),["old.pak"])).toEqual({
    recorded:["vortex.pak"], remaining:["old.pak"], added:["back.pak"],
  });
});
