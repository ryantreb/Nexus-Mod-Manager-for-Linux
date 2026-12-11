import { mkdtemp, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { expect, it } from "vitest";
import { writeProfileFile } from "./profileFiles";

it("commits overlapping writes in order and cleans up after a failed rename", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "bg3-order-"));
  try {
    const target = path.join(dir, "modsettings.lsx");
    await Promise.all(["one", "two", "three"].map((order) => writeProfileFile(target, order)));
    expect(await readFile(target, "utf8")).toBe("three");
    const invalid = path.join(dir, "occupied");
    await mkdir(invalid);
    await expect(writeProfileFile(invalid, "test")).rejects.toThrow();
    expect((await readdir(dir)).sort()).toEqual(["modsettings.lsx", "occupied"]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
