import { expect, it } from "vitest";
import { packageWarnings } from "./packageWarnings";
it("names the risky paths and ignores empty readmes and uppercase icon paths", () => {
  const findings = packageWarnings("Dodge.pak", [
    "Public/Example/GUI/64x64/Action_Dodge.dds\t45", "Public/Example/GUI/Good.DDS\t32",
    "Mods/Example/ScriptExtender/Lua/BootstrapClient.lua\t0", "README\t0",
    "Scripts/thoth/helpers/file.khn\t0",
  ]);
  expect(findings).toHaveLength(3);
  expect(findings.every((message) => message.includes("Dodge.pak"))).toBe(true);
});

it("identifies an empty generated stats input on Linux", () => {
  const file = "Public/Example/Stats/Generated/Data/Status.txt";
  expect(packageWarnings("Example.pak", [file + "\t0"])[0]).toContain(file);
  expect(packageWarnings("Example.pak", [file + "\t10"])).toEqual([]);
});
