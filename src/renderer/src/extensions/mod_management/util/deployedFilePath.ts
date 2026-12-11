import * as path from "node:path";

import type { VortexModStagingFolder } from "@vortex/shared";

import type { IDeployedFile } from "../types/IDeploymentMethod";

/** Where a deployed file is; target is the mod's subfolder when mods aren't merged. */
export function deployedFilePath(
  basePath: string,
  target: string | undefined,
  relPath: string,
  deployedRelPath?: string,
): string {
  return path.join(basePath, deployedRelPath ?? path.join(target || "", relPath));
}

/** Identifies a deployed file by mod and path; unmerged mods can share a relPath. */
export function deployedFileKey(source: VortexModStagingFolder, relPath: string): string {
  return `${source}\u0000${relPath}`;
}

export function deployedFileTime(file: IDeployedFile): number {
  // The old Linux walker returned a Date. Multiplying it by 1000 scaled milliseconds again.
  return file.size === undefined && file.time > 100_000_000_000_000 ? file.time / 1000 : file.time;
}
