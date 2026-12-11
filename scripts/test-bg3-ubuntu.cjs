/* Exercise a packaged extension with a disposable Vortex profile and game directory. */
const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter, once } = require("node:events");

async function smoke(root, gameApp, tools) {
    const resources = path.join(gameApp, "resources");
    const plugin = path.join(resources, "app.asar.unpacked/bundledPlugins/game-baldursgate3");
    assert(
        fs
            .readFileSync(path.join(resources, "app.asar/renderer.js"))
            .equals(fs.readFileSync(path.join(__dirname, "../src/main/build/renderer.js"))),
        "Packaged renderer differs from the current build",
    );
    const requireApp = Module.createRequire(path.join(resources, "app.asar/main.cjs"));
    const bluebird = requireApp("bluebird");
    const gameId = "baldursgate3";
    const profile = { id: "smoke", gameId };
    const game = path.join(root, "game");
    const staging = path.join(root, "staging");
    const discovery = { path: game, store: "steam" };
    const mods = {
        fixture: { id: "fixture", installationPath: "fixture" },
        library: {
            type: "bg3-lslib-divine-tool",
            installationPath: "library",
            attributes: { version: "1.20.4" },
        },
    };
    const state = {
        settings: {
            gameMode: { discovered: { [gameId]: discovery } },
            [gameId]: { autoExportLoadOrder: false },
        },
        persistent: { mods: { [gameId]: mods }, loadOrder: { smoke: [] } },
    };
    const manifest = { deploymentMethod: "hardlink_activator", files: [] };
    const mkdir = (dir) => fsp.mkdir(dir, { recursive: true });
    const events = new EventEmitter();
    let imported;
    const reports = [];
    const hooks = {};
    const buttons = {};
    const installers = {};
    let gameSpec, order;
    const api = {
        getState: () => state,
        store: {
            getState: () => state,
            dispatch(action) {
                if (action.type === "smoke-import") {
                    imported = action.entries;
                    state.persistent.loadOrder.smoke = action.entries;
                }
            },
        },
        events,
        onStateChange() {},
        onAsync: (key, fn) => {
            hooks[key] = fn;
        },
        translate: (key) => key,
        sendNotification(note) {
            reports.push(note);
            events.emit(note.id || "notification", note);
        },
        showDialog: async (_type, title, content) => events.emit(title, content),
        dismissNotification() {},
        showErrorNotification(title, error) {
            throw new Error(title + ": " + (error?.message || error));
        },
    };
    // Only the host application API is substituted. Extension dependencies load from the package.
    const host = {
        log() {},
        actions: { setFBLoadOrder: (_profile, entries) => ({ type: "smoke-import", entries }) },
        selectors: {
            activeGameId: () => gameId,
            activeProfile: () => profile,
            profileById: () => profile,
            discoveryByGame: () => discovery,
            installPathForGame: () => staging,
            lastActiveProfileForGame: () => profile.id,
        },
        fs: {
            readdirSync: fs.readdirSync,
            readdirAsync: fsp.readdir,
            statAsync: fsp.stat,
            readFileAsync: bluebird.promisify(fs.readFile),
            removeAsync: (name) => fsp.rm(name, { recursive: true, force: true }),
            ensureDirAsync: mkdir,
            ensureDirWritableAsync: mkdir,
        },
        util: {
            getSafe: (obj, keys, fallback) =>
                keys.reduce((value, key) => value?.[key], obj) ?? fallback,
            getGame: () => ({ getInstalledVersion: () => "4.1.1.9999999" }),
            getManifest: async () => manifest,
            getVortexPath: (name) => path.join(root, name),
            withErrorContext: (_name, _file, fn) => fn(),
            writeFileAtomic: fsp.writeFile,
            ConcurrencyLimiter: class {
                do(task) {
                    return task();
                }
            },
            Debouncer: class {},
        },
    };
    const entry = path.join(plugin, "index.cjs");
    const extension = new Module(entry);
    extension.filename = entry;
    extension.require = (id) => (id === "@nexusmods/vortex-api" ? host : requireApp(id));
    extension._compile(fs.readFileSync(entry, "utf8"), entry);
    const context = {
        api,
        once: (fn) => fn(),
        registerGame: (spec) => {
            gameSpec = spec;
        },
        registerInstaller: (id, _priority, test, install) => {
            installers[id] = { test, install };
        },
        registerAction: (_loc, _pos, _icon, _opts, title, fn) => {
            buttons[title] = fn;
        },
        registerLoadOrder: (spec) => {
            order = spec;
        },
        registerSettings() {},
        registerReducer() {},
        registerModType() {},
    };
    extension.exports(context);
    await mkdir(path.join(game, "bin"));
    await fsp.copyFile("/bin/bash", path.join(game, "bin/bg3"));
    assert.equal(gameSpec.executable(game), "bin/bg3");
    assert.equal(
        gameSpec.queryModPath(),
        path.join(process.env.XDG_DATA_HOME, "Larian Studios", "Baldur's Gate 3", "Mods"),
    );
    discovery.steamForcedProton = true;
    assert.equal(gameSpec.executable(game), "bin/bg3_dx11.exe");
    discovery.steamForcedProton = false;
    const destination = gameSpec.queryModPath();
    const player = path.join(path.dirname(destination), "PlayerProfiles/Public");
    await Promise.all([
        mkdir(destination),
        mkdir(player),
        mkdir(path.join(staging, "fixture")),
        mkdir(path.join(staging, "library")),
    ]);
    await fsp.symlink(tools, path.join(staging, "library/tools"));
    const archive = "ModFixer.pak";
    const installer = installers["bg3-modfixer"];
    assert((await installer.test([archive], gameId)).supported);
    const instructions = (await installer.install([archive], root)).instructions.filter(
        (item) => item.type === "copy",
    );
    assert.equal(instructions.length, 1);
    const source = path.join(
        __dirname,
        "../extensions/games/game-baldursgate3/src/__fixtures__/two-modules.pak",
    );
    const staged = path.join(staging, "fixture", instructions[0].destination);
    const deployed = path.join(destination, archive);
    await fsp.copyFile(source, staged);
    await hooks["check-mod-deployment"](gameId, ["fixture"]);
    await fsp.link(staged, deployed);
    manifest.files.push({ relPath: archive, source: "fixture" });
    const settings = path.join(player, "modsettings.lsx");
    await fsp.writeFile(
        settings,
        '<save><version major="4" minor="8"/><region id="ModuleSettings"><node id="root"><children><node id="Mods"/></children></node></region></save>',
    );
    const pe = Buffer.alloc(68);
    pe.write("MZ");
    pe.writeUInt32LE(64, 60);
    pe.write("PE", 64);
    await fsp.writeFile(path.join(root, "DWrite.dll"), pe);
    await assert.rejects(installers["bg3-bg3se"].install(["DWrite.dll"], root), /Windows injector/);
    await fsp.unlink(path.join(staging, "library/tools"));
    await assert.rejects(order.deserializeLoadOrder(), /package reader unavailable/i);
    await fsp.symlink(tools, path.join(staging, "library/tools"));
    const entries = await order.deserializeLoadOrder();
    assert.equal(entries.length, 2);
    assert.equal(new Set(entries.map((row) => row.data.uuid)).size, 2);
    assert(entries.every((row) => row.enabled));
    assert.equal(order.toggleableEntries, true);
    await order.validate([], entries);
    assert(reports.some((row) => row.id === "bg3-package-compatibility" && row.replace.count > 0));
    entries[0].enabled = false;
    state.persistent.loadOrder.smoke = entries;
    await order.serializeLoadOrder(entries, []);
    const click = async (label, signal) => {
        const done = once(events, signal, { signal: AbortSignal.timeout(12000) });
        buttons[label]();
        await done.catch((error) => {
            throw new Error(
                label +
                    " did not emit " +
                    signal +
                    ". Recent notifications: " +
                    reports
                        .slice(-5)
                        .map((n) => n.id || n.message)
                        .join(", "),
                { cause: error },
            );
        });
    };
    await click("Export to Game", "bg3-loadorder-exported");
    const xml = await fsp.readFile(settings, "utf8");
    assert(xml.includes(entries[1].data.uuid));
    assert(!xml.includes(entries[0].data.uuid));
    state.persistent.loadOrder.smoke = entries.map((row) => ({ ...row, name: "stale name" }));
    await click("Import from Game", "bg3-loadorder-imported");
    assert.deepEqual(
        imported.map((row) => row.data.uuid),
        [entries[1].data.uuid, entries[0].data.uuid],
    );
    assert(imported.every((row) => row.name !== "stale name"));
    const gameProcess = spawn("prlimit", [
        "--nofile=64:64",
        "--",
        path.join(game, "bin/bg3"),
        "-c",
        "read -r -t 30 unused",
    ]);
    try {
        await once(gameProcess, "spawn");
        for (let attempt = 0; attempt < 50; attempt++) {
            if (
                (await fsp.readlink("/proc/" + gameProcess.pid + "/exe")) ===
                path.join(game, "bin/bg3")
            )
                break;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        await click("Check Linux Mod Setup", "bg3-file-budget");
        assert(reports.find((note) => note.id === "bg3-file-budget").message.includes("64"));
    } finally {
        gameProcess.kill();
    }
    const logDir = path.join(process.env.XDG_STATE_HOME, "Larian Studios/Baldur's Gate 3/logs");
    await mkdir(logDir);
    await fsp.writeFile(
        path.join(logDir, "network.2026-12-01T12-00-00.log"),
        "CLIENT STATE SWAP from: Idle to: LoadModule",
    );
    const diagnosis = once(events, "Last BG3 launch", { signal: AbortSignal.timeout(5000) });
    buttons["Diagnose Last BG3 Launch"]();
    assert((await diagnosis)[0].text.includes("LoadModule"));
    assert.equal(
        state.persistent.loadOrder.smoke.find((row) => row.id === entries[0].id).enabled,
        false,
    );
    await hooks["did-purge"](profile.id, [destination]);
    assert.equal(reports.at(-1).replace.managed, 1);
    await fsp.unlink(deployed);
    await fsp.writeFile(deployed, "external replacement");
    await hooks["did-purge"](profile.id, [destination]);
    assert.equal(reports.at(-1).replace.left, 1);
    assert.equal(reports.at(-1).replace.managed, 0);
    await fsp.unlink(deployed);
    manifest.files.length = 0;
    await fsp.writeFile(path.join(destination, "unmanaged.pak"), "fixture");
    await hooks["did-purge"](profile.id, [destination]);
    assert.equal(reports.at(-1).replace.left, 1);
    await fsp.writeFile(path.join(destination, "returned.pak"), "fixture");
    await hooks["did-deploy"](profile.id, {});
    assert.equal(reports.filter((item) => item.id === "bg3-purge-report").at(-1).replace.added, 1);
    assert.equal((await fsp.stat(staged)).nlink, 1);
    console.log(
        "Packaged BG3 plugin and reader passed install, hardlink deployment, module disable, export, import and purge checks.",
    );
}

async function runPackagedHost(root, app, tools) {
    const profile = path.join(root, "profile");
    const plugin = path.join(profile, "plugins/packaged-smoke");
    for (const name of [
        "game/bin",
        "game/Data",
        "config/Vortex",
        "staging/library",
        "data",
        "input",
        "profile/plugins/packaged-smoke",
    ]) {
        await fsp.mkdir(path.join(root, name), { recursive: true });
    }
    await fsp.writeFile(path.join(root, "game/bin/bg3"), Buffer.from("\x004.1.1.9999999\x00"));
    await fsp.writeFile(path.join(root, "game/Data/Gustav.pak"), "");
    await fsp.symlink(tools, path.join(root, "staging/library/tools"));
    await fsp.copyFile(
        path.join(__dirname, "bg3-ubuntu-fixture/driver.cjs"),
        path.join(plugin, "index.cjs"),
    );
    await fsp.writeFile(
        path.join(plugin, "info.json"),
        JSON.stringify({ name: "Packaged smoke fixture", version: "1.0.0", author: "Fixture" }),
    );
    await fsp.copyFile(
        path.join(
            __dirname,
            "../extensions/games/game-baldursgate3/src/__fixtures__/two-modules.pak",
        ),
        path.join(root, "input/ModFixer.pak"),
    );
    execFileSync("zip", ["-q", path.join(root, "fixture.zip"), "ModFixer.pak"], {
        cwd: path.join(root, "input"),
    });
    const child = spawn(
        "xvfb-run",
        ["-a", path.join(app, "com.nexusmods.vortex"), "--disable-gpu", "--no-sandbox"],
        {
            detached: true,
            stdio: "ignore",
            env: {
                ...process.env,
                VORTEX_E2E: "1",
                VORTEX_E2E_HEADLESS: "1",
                BG3_SMOKE_ROOT: root,
                ELECTRON_USERDATA: profile,
                ELECTRON_APPDATA: path.join(root, "config"),
                XDG_CONFIG_HOME: path.join(root, "config"),
                XDG_CACHE_HOME: path.join(root, "cache"),
                XDG_DATA_HOME: path.join(root, "data"),
                XDG_STATE_HOME: path.join(root, "state"),
            },
        },
    );
    await once(child, "spawn");
    const exited = once(child, "exit");
    try {
        for (let attempt = 0; attempt < 180; attempt++) {
            const result = await fsp.readFile(path.join(root, "result"), "utf8").catch((error) => {
                if (error.code !== "ENOENT") throw error;
            });
            if (result) {
                assert.equal(result, "ok");
                console.log(await fsp.readFile(path.join(root, "progress"), "utf8"));
                return;
            }
            if (child.exitCode !== null || child.signalCode) break;
            await new Promise((resolve) => setTimeout(resolve, 500));
        }
        const log = await fsp.readFile(path.join(profile, "vortex.log"), "utf8").catch(() => "");
        throw new Error(
            "Packaged Vortex workflow did not complete. " + log.split("\n").slice(-12).join("\n"),
        );
    } finally {
        if (child.exitCode === null && !child.signalCode) process.kill(-child.pid, "SIGTERM");
        await exited;
    }
}

async function main() {
    if (process.argv[2] === "--child") {
        const watchdog = setTimeout(() => {
            console.error("Packaged smoke test timed out");
            process.exit(1);
        }, 60000);
        try {
            await smoke(...process.argv.slice(3));
        } finally {
            clearTimeout(watchdog);
        }
        return;
    }
    const [deb, lslib] = process.argv.slice(2);
    if (!deb || !lslib)
        throw new Error(
            "Usage: node scripts/test-bg3-ubuntu.cjs <package.deb> <path/to/LSLib.dll>",
        );
    const root = await fsp.mkdtemp(path.join(os.tmpdir(), "vortex-bg3-smoke-"));
    try {
        const app = path.join(root, "opt/Vortex");
        execFileSync("dpkg-deb", ["-x", path.resolve(deb), root]);
        const newer = path.join(
            app,
            "resources/app.asar.unpacked/bundledPlugins/game-baldursgate3",
        );
        const built = path.join(__dirname, "../extensions/games/game-baldursgate3/dist");
        for (const name of ["index.cjs", "info.json", "linux-reader/PakReader.dll"]) {
            assert(
                (await fsp.readFile(path.join(newer, name))).equals(
                    await fsp.readFile(path.join(built, name)),
                ),
                "Package differs from current build: " + name,
            );
        }
        execFileSync(
            path.join(app, "com.nexusmods.vortex"),
            [__filename, "--child", root, app, path.dirname(path.resolve(lslib))],
            {
                stdio: "inherit",
                env: {
                    ...process.env,
                    ELECTRON_RUN_AS_NODE: "1",
                    XDG_DATA_HOME: path.join(root, "data"),
                    XDG_STATE_HOME: path.join(root, "state"),
                    XDG_CONFIG_HOME: path.join(root, "config"),
                },
            },
        );
        await runPackagedHost(path.join(root, "live"), app, path.dirname(path.resolve(lslib)));
    } finally {
        await fsp.rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
    }
}
main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
