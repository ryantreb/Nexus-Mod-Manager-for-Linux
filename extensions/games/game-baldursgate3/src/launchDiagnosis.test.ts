import { expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { tmpdir } from "node:os";
import { diagnoseLaunch } from "./launchDiagnosis";
it("pairs the engine and extender from the same launch and reports only observed errors", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "bg3-logs-"));
  const ext = path.join(root, "ext");
  try {
    await mkdir(ext);
    await writeFile(path.join(root,"network.2026-12-07T20-56-01-123456.log"),"CLIENT STATE SWAP - from: Idle, to: LoadModule");
    await writeFile(path.join(ext,"bg3le-20261207-205600-23.log"),"Game version v4.76 -- layouts were established against v4.73\nlua: Error while dispatching event Example\nlua: Loading bootstrap script: ExampleLibrary");
    const report = await diagnoseLaunch(root,ext);
    expect(report).toContain("LoadModule");
    expect(report).toContain("4.73");
    expect(report).toContain("Error while dispatching");
    expect(report).not.toContain("ExampleLibrary");
    await writeFile(path.join(root,"network.2026-12-07T20-56-12-123456.log"),"");
    expect(await diagnoseLaunch(root,ext)).toContain("No matching");
    await writeFile(path.join(root,"network.2026-12-08T20-56-01-123456.log"),"");
    expect(await diagnoseLaunch(root,ext)).toContain("No matching");
    await writeFile(path.join(ext,"bg3le-20261209-205600-24.log"),"lua: SandboxStartup.lua failed: example");
    const unpaired = await diagnoseLaunch(root, ext);
    expect(unpaired).toContain("no matching engine log");
    expect(unpaired).toContain("SandboxStartup.lua failed");
  } finally { await rm(root, { recursive:true, force:true }); }
});
