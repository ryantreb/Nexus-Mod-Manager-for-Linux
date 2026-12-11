import { describe, expect, it } from "vitest";

import CollectionProgress, { type ICollectionProgressProps } from "./CollectionProgress";

describe("collection installation progress", () => {
  function panel(status: "installed" | "downloaded") {
    const props = {
      activity: {},
      downloads: {},
      t: (key: string) => key,
      mods: {
        member: {
          id: "member",
          enabled: false,
          status,
          collectionRule: { type: "requires", reference: {} },
        },
      },
    } as unknown as ICollectionProgressProps;
    return new CollectionProgress(props).render();
  }

  it("finishes when the last member is installed but disabled", () => {
    expect(panel("installed")).toBeNull();
  });

  it("keeps showing progress when the last member is only downloaded", () => {
    expect(panel("downloaded")).not.toBeNull();
  });
});
