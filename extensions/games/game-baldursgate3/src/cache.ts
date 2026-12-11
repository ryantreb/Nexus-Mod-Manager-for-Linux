import { packageWarnings } from "./packageWarnings";
/* eslint-disable */
import * as path from "path";

import { fs, log, selectors, types, util } from "@nexusmods/vortex-api";

import { GAME_ID } from "./common";
import { listPackage } from "./divineWrapper";
import { IPakInfo } from "./types";
import { extractPackageModules } from "./util";

export interface ICacheEntry {
  lastModified: number;
  info: IPakInfo;
  modules?: IPakInfo[];
  fileName: string;
  packageList: string[];
  warnings?: string[];
  isListed: boolean;
  mod?: types.IMod;
}

function profileCachePath(api: types.IExtensionApi) {
  const state = api.getState();
  const profile = selectors.lastActiveProfileForGame(state, GAME_ID);
  const staging = selectors.installPathForGame(state, GAME_ID);
  return staging && profile ? path.join(path.dirname(staging), "cache", profile + ".json") : undefined;
}
export default class PakInfoCache {
  private static instance: PakInfoCache = null;
  public static getInstance(api: types.IExtensionApi): PakInfoCache {
    if (!PakInfoCache.instance || PakInfoCache.instance.cachePath !== profileCachePath(api)) {
      PakInfoCache.instance = new PakInfoCache(api);
    }

    return PakInfoCache.instance;
  }

  private readonly mCache = new Map<string, ICacheEntry>();
  private readonly cachePath: string | undefined;
  private readonly loaded: Promise<void>;

  constructor(api: types.IExtensionApi) {
    this.cachePath = profileCachePath(api);
    this.loaded = this.load();
  }

  public async retainPackages(names: string[]) {
    await this.loaded;
    const current = new Set(names.map((name) => this.fileId(name)));
    for (const key of this.mCache.keys()) {
      if (!current.has(key)) this.mCache.delete(key);
    }
  }

  public async getCacheEntry(
    api: types.IExtensionApi,
    filePath: string,
    mod?: types.IMod,
  ): Promise<ICacheEntry | undefined> {
    await this.loaded;
    const id = this.fileId(filePath);
    // Pak files can vanish between readPAKs listing them and this stat call
    // (mod updates, user deletions, antivirus). Treat that as "no entry"
    // rather than letting ENOENT propagate up through the span.
    let stat;
    try {
      stat = await fs.statAsync(filePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        this.mCache.delete(id);
        return undefined;
      }
      throw err;
    }
    const ctime = stat.ctimeMs;
    const cacheEntry = this.mCache.get(id);
    if (!cacheEntry?.modules || !cacheEntry.warnings || ctime !== cacheEntry.lastModified ||
        (mod && cacheEntry.mod?.attributes?.fileId !== mod.attributes?.fileId)) {
      const packageList = await listPackage(api, filePath);
      const isListed = this.isLOListed(api, filePath, packageList);
      const modules = await extractPackageModules(api, filePath, isListed);
      this.mCache.set(id, {
        fileName: path.basename(filePath),
        lastModified: ctime,
        info: modules[0],
        modules,
        packageList,
        warnings: packageWarnings(path.basename(filePath), packageList),
        mod,
        isListed,
      });
    } else if (mod !== undefined && cacheEntry.mod?.id !== mod.id) {
      // Refresh the mod link without re-reading the pak; the cache persists
      //  to disk, so entries written while the deployment manifest was
      //  unavailable carry mod: undefined. An undefined mod deliberately
      //  does not clear a cached link - transient manifest failures must
      //  not unlink entries.
      this.mCache.set(id, { ...cacheEntry, mod });
    }
    return this.mCache.get(id);
  }

  public async reset() {
    await this.loaded;
    this.mCache.clear();
    await this.save();
  }

  public async save() {
    await this.loaded;
    const cachePath = this.cachePath;
    if (!cachePath) return;
    try {
      await fs.ensureDirWritableAsync(path.dirname(cachePath));
      // Convert cache entries to array for serialization
      const cacheData = Array.from(this.mCache.entries());
      await util.writeFileAtomic(cachePath, JSON.stringify(cacheData));
    } catch (err) {
      log("error", "failed to save cache", err);
      return;
    }
  }

  private async load(): Promise<void> {
    const cachePath = this.cachePath;
    if (!cachePath) return;
    try {
      await fs.ensureDirWritableAsync(path.dirname(cachePath));
      const data = await fs.readFileAsync(cachePath, { encoding: "utf8" });
      const cacheData = JSON.parse(data);
      // Restore cache entries from array
      if (Array.isArray(cacheData)) {
        for (const [, value] of cacheData) {
          if (value?.fileName) this.mCache.set(this.fileId(value.fileName), value);
        }
      }
    } catch (err) {
      if (!["ENOENT"].includes(err.code)) {
        log("error", "failed to load cache", err);
      }
    }
  }

  private isLOListed(api: types.IExtensionApi, pakPath: string, packageList: string[]): boolean {
    try {
      // look at the end of the first bit of data to see if it has a meta.lsx file
      // example 'Mods/Safe Edition/meta.lsx\t1759\t0'
      const containsMetaFile =
        packageList.find(
          (line) => path.basename(line.split("\t")[0]).toLowerCase() === "meta.lsx",
        ) !== undefined
          ? true
          : false;

      // invert result as 'listed' means it doesn't contain a meta file.
      return !containsMetaFile;
    } catch (err) {
      api.sendNotification({
        type: "error",
        message: `${path.basename(pakPath)} couldn't be read correctly. This mod be incorrectly locked/unlocked but will default to unlocked.`,
      });
      return false;
    }
  }

  private fileId(filePath: string): string {
    return process.platform === "win32" ? path.basename(filePath).toUpperCase() : path.basename(filePath);
  }
}
