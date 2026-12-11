import { describe, expect, it, vi } from "vitest";

import { parseCommandline } from "./cli";

vi.mock("electron", () => ({
  app: { getVersion: () => "2.11.0", isPackaged: true, name: "Vortex" },
}));
vi.mock("./getVortexPath", () => ({ getVortexPath: () => "/vortex-cli-test-missing" }));
vi.mock("./logging", () => ({ log: vi.fn() }));

describe.skipIf(process.platform !== "linux")("desktop link arguments", () => {
  const executable = "/opt/Vortex/com.nexusmods.vortex";
  const link = "nxm://stardewvalley/mods/1/files/2";

  it.each([false, true])("passes the desktop URL to downloads (secondary=%s)", (secondary) => {
    expect(parseCommandline([executable, link], secondary).download).toBe(link);
  });

  it("passes a desktop URL after Electron's secondary-instance switches", () => {
    const argv = [
      executable,
      "--allow-file-access-from-files",
      "--ozone-platform=x11",
      "--disable-features=WidgetLayering",
      "--disable-features=UseEcoQoSForBackgroundProcess",
      link,
    ];
    expect(parseCommandline(argv, true).download).toBe(link);
  });

  it("leaves other secondary-instance arguments to the existing CLI parser", () => {
    expect(parseCommandline([executable, "extra-value", link], true).download).toBeUndefined();
    expect(parseCommandline([executable, "--other", link], true).download).toBeUndefined();
  });

  it("starts from the desktop menu without a download", () => {
    expect(parseCommandline([executable], false).download).toBeUndefined();
  });

  it.each(["https://example.invalid", "nxm://"])("ignores the invalid link %s", (invalid) => {
    expect(parseCommandline([executable, invalid], false).download).toBeUndefined();
  });

  it("preserves explicit --download over a positional URL", () => {
    const explicit = "https://example.invalid/mod.zip";
    expect(parseCommandline([executable, "--download", explicit, link], false).download).toBe(
      explicit,
    );
  });
});
