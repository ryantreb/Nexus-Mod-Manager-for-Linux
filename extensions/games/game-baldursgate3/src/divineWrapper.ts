/* eslint-disable */
import { execFile } from "child_process";
import { promisify } from "util";
import * as path from "path";

import { log, selectors, types, util } from "@nexusmods/vortex-api";

import { GAME_ID } from "./common";
import {
  DEFAULT_TIMEOUT_MS,
  DivineAborted,
  DivineExecMissing,
  DivineMissingDotNet,
  DivinePakInvalid,
  IDivineRunOptions,
  parsePackageListOutput,
  runDivineCore,
} from "./divineCore";
import { DivineAction, IDivineOptions, IDivineOutput } from "./types";
import { getLatestLSLibMod, logError } from "./util";

// Run 5 concurrent Divine processes. Retry on transient failures, but fail
// fast for deterministic ones — retrying a missing exe, a missing .NET
// runtime, or a malformed pak just multiplies log volume without changing
// the outcome.
const concurrencyLimiter: util.ConcurrencyLimiter = new util.ConcurrencyLimiter(
  5,
  (err: Error) =>
    !(err instanceof DivineAborted) &&
    !(err instanceof DivineExecMissing) &&
    !(err instanceof DivineMissingDotNet) &&
    !(err instanceof DivinePakInvalid),
);

// Module-level AbortController lets callers cancel all in-flight and queued
// divine operations at once (e.g. when switching games). Replaced after each
// abort so subsequent calls run normally.
let abortController = new AbortController();

export function abortDivineOperations(): void {
  abortController.abort();
  abortController = new AbortController();
  concurrencyLimiter.clearQueue();
}

export function resolveToolPath(api: types.IExtensionApi, lsLib = getLatestLSLibMod(api)): string {
  const state = api.getState();
  const stagingFolder = selectors.installPathForGame(state, GAME_ID);
  if (lsLib === undefined) {
    throw new Error("LSLib/Divine tool is missing");
  }
  return path.join(stagingFolder, lsLib.installationPath, "tools", process.platform === "linux" ? "LSLib.dll" : "divine.exe");
}

const readerPath = () => path.join(__dirname, "linux-reader", "PakReader.dll");
const dotnetPath = () => process.env.DOTNET_ROOT ? path.join(process.env.DOTNET_ROOT, "dotnet") : "dotnet";

export async function probeLinuxReader(library: string) {
  try {
    await promisify(execFile)(dotnetPath(), [readerPath(), library, "probe"], { timeout: DEFAULT_TIMEOUT_MS });
  } catch (error) {
    throw new Error("BG3 package reader unavailable. Install the .NET 9 runtime, verify DOTNET_ROOT or PATH, " +
      "and reinstall the BG3 extension and LSLib if their files are missing. " + (error.stderr || error.message));
  }
}

async function runDivine(
  api: types.IExtensionApi,
  action: DivineAction,
  divineOpts: IDivineOptions,
): Promise<IDivineOutput> {
  // Capture the signal at enqueue time. If the controller is replaced by
  // abortDivineOperations() while this call is queued or retrying, the
  // captured signal stays aborted and every attempt fails fast.
  const signal = abortController.signal;
  const runOpts: IDivineRunOptions = { signal, timeoutMs: DEFAULT_TIMEOUT_MS };
  return new Promise((resolve, reject) =>
    concurrencyLimiter.do(async () => {
      try {
        const exePath = resolveToolPath(api);
        if (process.platform === "linux") {
          const args = [readerPath(), exePath, action, divineOpts.source];
          if (divineOpts.destination) args.push(divineOpts.destination);
          const { stdout } = await promisify(execFile)(dotnetPath(), args, {
            signal, timeout: DEFAULT_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024,
          });
          return resolve({ stdout, returnCode: 0 });
        }
        const result = await runDivineCore(exePath, action, divineOpts, runOpts);
        return resolve(result);
      } catch (err) {
        return reject(signal.aborted ? new DivineAborted() : err);
      }
    }),
  );
}

export async function extractPak(
  api: types.IExtensionApi,
  pakPath: string,
  destPath: string,
  pattern: string,
): Promise<IDivineOutput> {
  return runDivine(api, "extract-package", {
    source: pakPath,
    destination: destPath,
    expression: pattern,
  });
}

export async function listPackage(api: types.IExtensionApi, pakPath: string): Promise<string[]> {
  let res: IDivineOutput | undefined;
  try {
    res = await runDivine(api, "list-package", { source: pakPath, loglevel: "off" });
  } catch (error) {
    if (process.platform === "linux" || error instanceof DivineAborted) {
      throw error;
    }
    logError(`listPackage caught error: `, { error });

    if (error instanceof DivineMissingDotNet) {
      log("error", "Missing .NET", error.message);
      api.dismissNotification("bg3-reading-paks-activity");
      api.showErrorNotification(
        "LSLib requires .NET 8",
        "LSLib requires .NET 8 Desktop Runtime to be installed." +
          "[br][/br][br][/br]" +
          "[list=1][*]Download and Install [url=https://dotnet.microsoft.com/en-us/download/dotnet/thank-you/runtime-desktop-8.0.3-windows-x64-installer].NET 8.0 Desktop Runtime from Microsoft[/url]" +
          "[*]Close Vortex" +
          "[*]Restart Computer" +
          "[*]Open Vortex[/list]",
        { id: "bg3-dotnet-error", allowReport: false, isBBCode: true },
      );
    }
    throw error;
  }

  return parsePackageListOutput(res?.stdout ?? "");
}
