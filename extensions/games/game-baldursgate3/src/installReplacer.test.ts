import { expect, test, vi } from "vitest";

vi.mock("./util", () => ({ logDebug: vi.fn() }));
vi.mock("exe-version", () => ({ default: vi.fn() }));
import { installReplacer } from "./installers";

test("keeps the original spelling of a wrapped loose file", async () => {
  const source = "smilemod2/Public/Shared/Assets/Animation.GR2";
  expect((await installReplacer([source])).instructions).toEqual([
    { type: "copy", source, destination: "Public/Shared/Assets/Animation.GR2" },
  ]);
});
