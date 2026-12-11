// Loaded as an extension only inside the disposable packaged Vortex instance.
const { actions, selectors, util } = require("@nexusmods/vortex-api");
const fs = require("node:fs/promises");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = process.env.BG3_SMOKE_ROOT;
const gameId = "baldursgate3";
const profileId = "packaged-smoke";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, description) {
    for (let attempt = 0; attempt < 120; attempt++) {
        if (await fn()) return;
        await wait(250);
    }
    throw new Error("Timed out waiting for " + description);
}
async function run(api) {
    const game = path.join(root, "game");
    const staging = path.join(root, "staging");
    const dispatch = (action) => api.store.dispatch(action);
    const progress = (text) => fs.appendFile(path.join(root, "progress"), text + "\n");
    await progress("Configuring the disposable game");
    assert.equal(path.resolve(util.getVortexPath("userData")), path.join(root, "profile"));
    dispatch(
        actions.addDiscoveredGame(gameId, {
            path: game,
            pathSetManually: true,
            executable: "bin/bg3",
        }),
    );
    dispatch(actions.setInstallPath(gameId, staging));
    dispatch(actions.setActivator(gameId, "hardlink_activator"));
    dispatch(
        actions.addMod(gameId, {
            id: "library",
            installationPath: "library",
            type: "bg3-lslib-divine-tool",
            attributes: { version: "1.20.4" },
            state: "installed",
        }),
    );
    dispatch(
        actions.setProfile({
            id: profileId,
            gameId,
            name: "Packaged smoke",
            modState: {},
            lastActivated: Date.now(),
        }),
    );
    dispatch(actions.setNextProfile(profileId));
    await until(() => selectors.activeGameId(api.getState()) === gameId, "BG3 profile activation");
    assert.equal(selectors.installPathForGame(api.getState(), gameId), staging);
    const installed = await new Promise((resolve, reject) => {
        api.events.emit("start-install", path.join(root, "fixture.zip"), (error, id) =>
            error ? reject(error) : resolve(id),
        );
    });
    await progress("Installed " + installed);
    assert(installed);
    const deploy = () =>
        new Promise((resolve, reject) =>
            api.events.emit(
                "deploy-mods",
                (err) => (err ? reject(err) : resolve()),
                profileId,
                undefined,
                { manual: true },
            ),
        );
    const enable = (value) => dispatch(actions.setModEnabled(profileId, installed, value));
    const destination = util.getGame(gameId).getModPaths(game)[""];
    assert(destination.startsWith(path.join(root, "data") + path.sep));
    const deployed = path.join(destination, "ModFixer.pak");
    const mod = api.getState().persistent.mods[gameId][installed];
    const staged = path.join(staging, mod.installationPath, "ModFixer.pak");
    enable(true);
    await deploy();
    assert.equal((await fs.stat(deployed)).ino, (await fs.stat(staged)).ino);
    await progress("Verified hardlink deployment");
    const loadOrder = () => api.getState().persistent.loadOrder[profileId] ?? [];
    await until(() => loadOrder().length === 2, "both package modules in the load order");
    const [first, second] = loadOrder();
    dispatch(actions.setFBLoadOrderEntry(profileId, { ...first, enabled: false }));
    const settings = path.join(path.dirname(destination), "PlayerProfiles/Public/modsettings.lsx");
    await until(async () => {
        const xml = await fs.readFile(settings, "utf8");
        return xml.includes(second.data.uuid) && !xml.includes(first.data.uuid);
    }, "export of the enabled module to the game profile");
    await progress("Verified the module checkbox action and automatic XML export");
    enable(false);
    await deploy();
    await assert.rejects(fs.stat(deployed), { code: "ENOENT" });
    await progress("Verified disabling the installed mod removes its deployment");
    enable(true);
    await deploy();
    assert.equal((await fs.stat(deployed)).ino, (await fs.stat(staged)).ino);
    const unmanaged = path.join(destination, "external.pak");
    await fs.copyFile(staged, unmanaged);
    await new Promise((resolve, reject) =>
        api.events.emit("purge-mods", false, (err) => (err ? reject(err) : resolve())),
    );
    await assert.rejects(fs.stat(deployed), { code: "ENOENT" });
    assert((await fs.stat(unmanaged)).isFile());
    assert((await fs.stat(staged)).isFile());
    await progress("Verified real purge preserved external and staged files");
}
module.exports = (context) => {
    context.once(() => {
        setTimeout(() => {
            run(context.api).then(
                () => fs.writeFile(path.join(root, "result"), "ok"),
                (err) => fs.writeFile(path.join(root, "result"), String(err.stack || err)),
            );
        }, 2500);
    });
    return true;
};
