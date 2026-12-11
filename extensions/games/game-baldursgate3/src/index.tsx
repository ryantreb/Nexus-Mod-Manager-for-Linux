import { writeProfileFile } from "./profileFiles";
import { reportPurge } from "./purgeReport";
import { checkLinuxSetup, showLaunchDiagnosis } from "./linuxDiagnostics";
import * as path from "path";

import { fs, selectors, types, util } from "@nexusmods/vortex-api";
/* eslint-disable */
/**
 * Important - although we no longer define the info panel here,
 *  we still need to keep the index file's '.tsx' extension.
 *  At least while our update process for bundled plugins remains
 *  through the 'release' branch.
 *
 * Removing files from bundled plugins without stubbing the extension
 *  can potentially break the extension on the user's end.
 */
import Bluebird from "bluebird";
import { getProductVersionLocalized } from "exe-version";
import * as _ from "lodash";
import * as React from "react";

import { isNativeGame, nativeVersion, setSteamDiscovery } from "./linuxGame";
import { checkInjectorFiles, checkStagedInjector } from "./binaryMods";
import PakInfoCache from "./cache";
import {
  GAME_ID,
  IGNORE_PATTERNS,
  MOD_TYPE_BG3SE,
  MOD_TYPE_LOOSE,
  MOD_TYPE_LSLIB,
  MOD_TYPE_REPLACER,
  MOD_TYPE_SECONFIG,
} from "./common";
import { abortDivineOperations } from "./divineWrapper";
import * as gitHubDownloader from "./githubDownloader";
import { InfoPanelWrap } from "./InfoPanel";
import {
  testLSLib,
  testBG3SE,
  testEngineInjector,
  testModFixer,
  testReplacer,
  installLSLib,
  installBG3SE,
  installEngineInjector,
  installModFixer,
  installReplacer,
  testSEConfig,
  installSEConfig,
} from "./installers";
import {
  deserialize,
  importModSettingsFile,
  importModSettingsGame,
  importFromBG3MM,
  serialize,
  exportToGame,
  exportToFile,
  validate,
  getNodes,
} from "./loadOrder";
import { migrate } from "./migrations";
import { isBG3SE, isLSLib, isLoose, isReplacer } from "./modTypes";
import reducer from "./reducers";
import Settings from "./Settings";
import {
  setDiscoveryLookup,
  logDebug,
  forceRefresh,
  getLatestInstalledLSLibVer,
  getGameDataPath,
  getGamePath,
  globalProfilePath,
  modsPath,
  getLatestLSLibMod,
  getOwnGameVersion,
  readStoredLO,
  getDefaultModSettings,
  getDefaultModSettingsFormat,
  gameSettingsPath,
  convertV6toV7,
  convertToV8,
  fileExists,
  scriptExtenderPath,
} from "./util";

const STOP_PATTERNS = ["[^/]*\\.pak$"];

const GOG_ID = "1456460669";
const STEAM_ID = "1086940";

function toWordExp(input) {
  return "(^|/)" + input + "(/|$)";
}

function findGame(): any {
  return util.GameStoreHelper.findByAppId([GOG_ID, STEAM_ID]).then((game) => game.gamePath);
}

async function ensureGlobalProfile(api: types.IExtensionApi, discovery: types.IDiscoveryResult) {
  if (discovery?.path) {
    const profilePath = await globalProfilePath(api);
    try {
      await fs.ensureDirWritableAsync(profilePath);
      const modSettingsFilePath = path.join(profilePath, "modsettings.lsx");
      try {
        await fs.statAsync(modSettingsFilePath);
      } catch (err) {
        if (err.code !== "ENOENT") throw err;
        const defaultModSettings = await getDefaultModSettings(api);
        await fs.writeFileAsync(modSettingsFilePath, defaultModSettings, { encoding: "utf8", flag: "wx" }).catch((error) => {
          if (error.code !== "EEXIST") throw error;
        });
      }
    } catch (err) {
      return Promise.reject(err);
    }
  }
}

async function prepareForModding(api: types.IExtensionApi, discovery) {
  if (process.platform === "linux") {
    await fs.ensureDirWritableAsync(scriptExtenderPath(), () => Bluebird.resolve() as any);
  }
  const mp = modsPath();

  const format = await getDefaultModSettingsFormat(api);
  if (!["v7", "v8"].includes(format)) {
    showFullReleaseModFixerRecommendation(api);
  }

  return fs
    .statAsync(mp)
    .catch(() => fs.ensureDirWritableAsync(mp, () => Bluebird.resolve() as any))
    .finally(() => ensureGlobalProfile(api, discovery));
}

function showFullReleaseModFixerRecommendation(api: types.IExtensionApi) {
  // check to see if mod is installed first?
  const mods = api.store.getState().persistent?.mods?.baldursgate3;
  if (mods !== undefined) {
    const modArray: types.IMod[] = mods ? Object.values(mods) : [];
    logDebug("modArray", modArray);

    const modFixerInstalled: boolean =
      modArray.filter((mod) => !!mod?.attributes?.modFixer).length != 0;
    logDebug("modFixerInstalled", modFixerInstalled);

    // if we've found an installed modfixer, then don't bother showing notification
    if (modFixerInstalled) {
      return;
    }
  }

  // no mods found
  api.sendNotification({
    type: "warning",
    title: "Recommended Mod",
    message: "Most mods require this mod.",
    id: "bg3-recommended-mod",
    allowSuppress: true,
    actions: [
      {
        title: "More",
        action: (dismiss) => {
          api
            .showDialog(
              "question",
              "Recommended Mods",
              {
                text:
                  "We recommend installing \"Baldur's Gate 3 Mod Fixer\" to be able to mod Baldur's Gate 3.\n\n" +
                  'This can be downloaded from Nexus Mods and installed using Vortex by pressing "Open Nexus Mods',
              },
              [{ label: "Dismiss" }, { label: "Open Nexus Mods", default: true }],
            )
            .then((result) => {
              dismiss();
              if (result.action === "Open Nexus Mods") {
                util
                  .opn("https://www.nexusmods.com/baldursgate3/mods/141?tab=description")
                  .catch(() => null);
              } else if (result.action === "Cancel") {
                // dismiss anyway
              }
              return Promise.resolve();
            });
        },
      },
    ],
  });
}

async function onCheckModVersion(api: types.IExtensionApi, gameId: string, mods: types.IMod[]) {
  const profile = selectors.activeProfile(api.getState());
  if (profile.gameId !== GAME_ID || gameId !== GAME_ID) {
    return;
  }

  const latestVer: string = getLatestInstalledLSLibVer(api);

  if (latestVer === "0.0.0") {
    // Nothing to update.
    return;
  }

  const newestVer: string = await gitHubDownloader.checkForUpdates(api, latestVer);
  if (!newestVer || newestVer === latestVer) {
    return;
  }
}

async function onGameModeActivated(api: types.IExtensionApi, gameId: string) {
  if (gameId !== GAME_ID) {
    // Cancel any divine.exe operations still in flight from the previous game
    // context so they don't surface errors or overwrite caches for a game the
    // user has since left.
    abortDivineOperations();
    PakInfoCache.getInstance(api).save();
    return;
  }
  try {
    await migrate(api);
    const settingsPath = await gameSettingsPath(api);
    // The game generates modsettings.lsx on first run for the active player
    // profile. If it's absent (game never launched on this profile, or the
    // profile resolved to the "global" fallback) there is nothing to read or
    // convert yet, so skip rather than surfacing "Failed to migrate" on every
    // startup. The load-order export path guides the user to run the game once.
    if (!(await fileExists(settingsPath))) {
      logDebug("modsettings.lsx not found, skipping load order migration", settingsPath);
    } else {
      const nodes = await getNodes(settingsPath);
      const { modsNode, modsOrderNode } = nodes;
      if (modsNode.children === undefined || (modsNode.children[0] as any) === "") {
        modsNode.children = [{ node: [] }];
      }

      const format = await getDefaultModSettingsFormat(api);
      const currentFormat = nodes.version?.major === "4" && Number(nodes.version.minor) >= Number(format.slice(1));
      if (!currentFormat && modsOrderNode === undefined && ["v7", "v8"].includes(format)) {
        const convFunc = format === "v7" ? convertV6toV7 : convertToV8;
        const data = await fs.readFileAsync(settingsPath, { encoding: "utf8" });
        const newData = await convFunc(data);
        await writeProfileFile(settingsPath, newData);
      }
    }
  } catch (err) {
    api.showErrorNotification("Failed to migrate", err, {
      //message: 'Please run the game before you start modding',
      allowReport: false,
    });
  }

  try {
    await readStoredLO(api);
    PakInfoCache.getInstance(api);
  } catch (err) {
    api.showErrorNotification("Failed to read load order", err, {
      message: "Please run the game before you start modding",
      allowReport: false,
    });
  }

  const latestVer: string = getLatestInstalledLSLibVer(api);
  if (latestVer === "0.0.0") {
    await gitHubDownloader.downloadDivine(api);
  }
}

async function getGameVersion(gamePath: string) {
  if (isNativeGame(gamePath)) return nativeVersion(gamePath);
  return Promise.resolve(getProductVersionLocalized(path.join(gamePath, "bin", "bg3.exe")));
}

function main(context: types.IExtensionContext) {
  const discoveredPath = () => getGamePath(context.api);
  setDiscoveryLookup(discoveredPath);
  setSteamDiscovery(() => context.api.getState().settings.gameMode.discovered?.[GAME_ID]);
  context.registerReducer(["settings", "baldursgate3"], reducer);

  context.registerGame({
    id: GAME_ID,
    name: "Baldur's Gate 3",
    mergeMods: true,
    queryPath: findGame,
    supportedTools: [
      {
        id: "exevulkan",
        name: "Baldur's Gate 3 (Vulkan)",
        executable: () => "bin/bg3.exe",
        requiredFiles: ["bin/bg3.exe"],
        relative: true,
      },
    ],
    queryModPath: modsPath,
    logo: "gameart.jpg",
    executable: (gamePath) => isNativeGame(gamePath ?? discoveredPath()) ? "bin/bg3" : "bin/bg3_dx11.exe",
    setup: (discovery) => prepareForModding(context.api, discovery) as any,
    getGameVersion,
    requiredFiles: process.platform === "linux" ? ["Data/Gustav.pak"] : ["bin/bg3_dx11.exe"],
    environment: {
      SteamAPPId: STEAM_ID,
    },
    details: {
      steamAppId: +STEAM_ID,
      steamRuntimeExecutable: true,
      stopPatterns: STOP_PATTERNS.map(toWordExp),
      ignoreConflicts: IGNORE_PATTERNS,
      ignoreDeploy: IGNORE_PATTERNS,
    },
  });

  context.registerAction(
    "mod-icons",
    300,
    "settings",
    {},
    "Re-install LSLib/Divine",
    () => {
      const state = context.api.getState();
      const mods: { [modId: string]: types.IMod } = util.getSafe(
        state,
        ["persistent", "mods", GAME_ID],
        {},
      );
      const lslibs = Object.keys(mods).filter((mod) => mods[mod].type === "bg3-lslib-divine-tool");
      context.api.events.emit("remove-mods", GAME_ID, lslibs, (err) => {
        if (err !== null) {
          context.api.showErrorNotification(
            "Failed to reinstall lslib",
            "Please re-install manually",
            { allowReport: false },
          );
          return;
        }
        gitHubDownloader.downloadDivine(context.api);
      });
    },
    () => {
      const state = context.api.store.getState();
      const gameMode = selectors.activeGameId(state);
      return gameMode === GAME_ID;
    },
  );

  const nativeInstaller = (install: typeof installBG3SE) => async (files: string[], root: string) => {
    const result = await install(files);
    await checkInjectorFiles(discoveredPath(), root, result.instructions.filter((i) => i.type === "copy").map((i) => i.source));
    return result;
  };

  context.registerInstaller("bg3-lslib-divine-tool", 15, testLSLib as any, installLSLib as any);
  context.registerInstaller("bg3-bg3se", 15, testBG3SE as any, nativeInstaller(installBG3SE) as any);
  context.registerInstaller(
    "bg3-engine-injector",
    20,
    testEngineInjector as any,
    nativeInstaller(installEngineInjector) as any,
  );
  context.registerInstaller("bg3-replacer", 25, testReplacer as any, installReplacer as any);
  context.registerInstaller("bg3-modfixer", 25, testModFixer as any, installModFixer as any);
  context.registerInstaller("bg3-se-config", 15, testSEConfig as any, installSEConfig as any);

  context.registerModType(
    MOD_TYPE_LSLIB,
    15,
    (gameId) => gameId === GAME_ID,
    () => undefined,
    isLSLib as any,
    { name: "BG3 LSLib", noConflicts: true },
  );

  context.registerModType(
    MOD_TYPE_BG3SE,
    15,
    (gameId) => gameId === GAME_ID,
    () => path.join(getGamePath(context.api), "bin"),
    isBG3SE as any,
    { name: "BG3 BG3SE" },
  );

  context.registerModType(
    MOD_TYPE_LOOSE,
    20,
    (gameId) => gameId === GAME_ID,
    () => getGameDataPath(context.api),
    isLoose as any,
    { name: "BG3 Loose" } as any,
  );

  context.registerModType(
    MOD_TYPE_REPLACER,
    25,
    (gameId) => gameId === GAME_ID,
    () => getGameDataPath(context.api),
    (instructions) => isReplacer(context.api, instructions) as any,
    { name: "BG3 Replacer" } as any,
  );

  context.registerModType(
    MOD_TYPE_SECONFIG,
    15,
    (gameId) => gameId === GAME_ID,
    () => scriptExtenderPath(),
    () => Bluebird.resolve(false),
    { name: "BG3 Script Extender Config" } as any,
  );

  context.registerLoadOrder({
    clearStateOnPurge: false,
    gameId: GAME_ID,
    deserializeLoadOrder: () => deserialize(context),
    serializeLoadOrder: (loadOrder, prev) => serialize(context, loadOrder),
    validate: (_previous, current) => validate(context.api, current),
    toggleableEntries: false,
    usageInstructions: (() => (
      <InfoPanelWrap
        api={context.api}
        getOwnGameVersion={getOwnGameVersion}
        readStoredLO={readStoredLO}
        installLSLib={onGameModeActivated}
        getLatestLSLibMod={getLatestLSLibMod}
      />
    )) as any,
  });

  const isBG3 = () => {
    const state = context.api.getState();
    const activeGame = selectors.activeGameId(state);
    return activeGame === GAME_ID;
  };

  context.registerAction(
    "fb-load-order-icons",
    150,
    "changelog",
    {},
    "Export to Game",
    () => {
      void exportToGame(context.api).catch(() => {});
    },
    isBG3,
  );
  context.registerAction(
    "fb-load-order-icons",
    151,
    "changelog",
    {},
    "Export to File...",
    () => {
      void exportToFile(context.api).catch(() => {});
    },
    isBG3,
  );
  context.registerAction(
    "fb-load-order-icons",
    160,
    "import",
    {},
    "Import from Game",
    () => {
      importModSettingsGame(context.api);
    },
    isBG3,
  );
  context.registerAction(
    "fb-load-order-icons",
    161,
    "import",
    {},
    "Import from File...",
    () => {
      importModSettingsFile(context.api);
    },
    isBG3,
  );
  context.registerAction(
    "fb-load-order-icons",
    170,
    "import",
    {},
    "Import from BG3MM...",
    () => {
      importFromBG3MM(context);
    },
    isBG3,
  );
  context.registerAction(
    "fb-load-order-icons",
    190,
    "open-ext",
    {},
    "Open Load Order File",
    () => {
      void gameSettingsPath(context.api).then((target) => util.opn(target)).catch((error) =>
        context.api.showErrorNotification("Could not open the BG3 load order", error));
    },
    isBG3,
  );

  const checkSetup = (manual = false) => Promise.all([checkLinuxSetup(context.api, manual), reportPurge(context.api, false)]).catch((error) =>
    context.api.showErrorNotification("Could not check Linux mod setup", error, { allowReport: false }));
  context.registerAction("fb-load-order-icons", 195, "inspect", {}, "Check Linux Mod Setup",
    () => { void checkSetup(true); }, () => isBG3() && isNativeGame(discoveredPath()));

  context.registerAction("fb-load-order-icons", 196, "inspect", {}, "Diagnose Last BG3 Launch", () => {
    void showLaunchDiagnosis(context.api).catch((error) => context.api.showErrorNotification("Could not read BG3 logs", error));
  }, () => isBG3() && isNativeGame(discoveredPath()));

  context.registerSettings("Mods", Settings, undefined, isBG3, 150);

  context.once(() => {
    context.api.onAsync("did-purge", async (profileId: string, paths?: string[]) => {
      if (paths && !paths.some((dir) => path.resolve(dir) === path.resolve(modsPath()))) return;
      if (selectors.profileById(context.api.getState(), profileId)?.gameId === GAME_ID) {
        await reportPurge(context.api, true);
      }
    });
    context.api.onAsync("check-mod-deployment", async (gameId: string, modIds: string[]) => {
      const state = context.api.getState();
      if (gameId !== GAME_ID || !isNativeGame(discoveredPath())) return;
      const staging = selectors.installPathForGame(state, GAME_ID);
      for (const id of modIds) {
        const mod = state.persistent.mods[GAME_ID]?.[id];
        if (mod?.installationPath && [MOD_TYPE_BG3SE, "dinput", "enb"].includes(mod.type)) {
          try {
            await checkStagedInjector(discoveredPath(), path.join(staging, mod.installationPath));
          } catch (error) {
            return { cancelDeployment: error.message };
          }
        }
      }
    });
    context.api.onStateChange(["session", "base", "toolsRunning"], (prev: any, current: any) => {
      // when a tool exits, re-read the load order from disk as it may have been
      // changed
      const gameMode = selectors.activeGameId(context.api.getState());
      if (gameMode === GAME_ID && Object.keys(current).length === 0) {
        readStoredLO(context.api).catch((err) => {
          context.api.showErrorNotification("Failed to read load order", err, {
            message: "Please run the game before you start modding",
            allowReport: false,
          });
        });
      }
    });

    context.api.onAsync("did-deploy", async (profileId: string, deployment) => {
      const profile = selectors.profileById(context.api.getState(), profileId);
      if (profile?.gameId === GAME_ID) {
        forceRefresh(context.api);
        await checkSetup();
      }
      await PakInfoCache.getInstance(context.api).save();
      return Promise.resolve();
    });

    context.api.events.on("check-mods-version", (gameId: string, mods: types.IMod[]) =>
      onCheckModVersion(context.api, gameId, mods),
    );

    context.api.events.on("gamemode-activated", async (gameMode: string) => {
      if (gameMode === GAME_ID) await checkSetup();
      await onGameModeActivated(context.api, gameMode);
    });
  });

  return true;
}

export default main;
