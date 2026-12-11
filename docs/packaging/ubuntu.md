# Ubuntu packaging

Build on Ubuntu 24.04 amd64 for a package that can also run on Ubuntu 26.04.
Follow the [Debian-based setup](../install-instructions/debian-based.md) first.
From the repo root, build the production deploy tree and rebuild its native
Electron modules:

```bash
NODE_ENV=production VORTEX_ELECTRON_REBUILD=skip pnpm nx run @vortex/main:publish
(cd src/main/dist && PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false pnpm exec electron-rebuild)
PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false pnpm -F @vortex/main run package:ubuntu -c.extraMetadata.version=2.11.0
```

The release version overrides the source manifest's placeholder. The Debian
revision defaults to `1`; use `-c.buildNumber=2` for an updated package of the
same release. Both versions can be kept in `dist/` for rollback.

Install with `sudo apt install ./dist/vortex_2.11.0-1_amd64.deb`, then open
**Vortex** from the applications menu as a normal user. The package installs a
Nexus link handler. Enable **Handle Nexus Links** in Downloads settings if you
want Vortex to handle those links by default.

Close Vortex before installing an update. Back up the Vortex directory under
`${XDG_CONFIG_HOME:-$HOME/.config}/Vortex` and any mod staging or downloads
stored outside that directory. Install a newer `.deb` with `apt install` and
reopen Vortex. The package manager owns the application files, while your
profile and mod files are stored separately.

To roll back, close Vortex and install the previous package with
`sudo apt install --allow-downgrades ./dist/vortex_2.11.0-1_amd64.deb`. Restore
the matching profile backup if the newer build changed its data format. Keep
the current profile copy until the older build reopens successfully.
`sudo apt remove vortex` removes the application and its desktop entry.

The BG3 extension reads packages with LSLib and the .NET 9 runtime. Install
`dotnet-runtime-9.0` when available from your Ubuntu package sources. A
user-local .NET 9 installation also works when Vortex starts with
`DOTNET_ROOT` pointing to the directory containing its `dotnet` executable.
The **Re-install LSLib/Divine** action supplies the LSLib library.

If apt cannot locate the runtime, follow the [Ubuntu .NET backports setup](../install-instructions/debian-based.md) and install `dotnet-runtime-9.0`. Verify that `dotnet --list-runtimes` includes `Microsoft.NETCore.App 9.0`.

### Verify the packaged BG3 extension

Use the checkout that produced the package and an extracted LSLib release. The
test needs `xvfb-run`, `xauth`, `zip` and `prlimit`. It checks the shipped
renderer, extension and reader against the production outputs, then runs the
packaged application on a virtual display with a disposable profile. Vortex
installs the fixture ZIP, hardlinks its PAK, applies a module checkbox change,
exports the XML, disables the mod and purges it. A second fixture checks the
Linux diagnostics, import and ownership reporting.

```bash
node scripts/test-bg3-ubuntu.cjs dist/vortex_2.11.0-4_amd64.deb /path/to/Tools/LSLib.dll
```

The fixture PAK contains two copies of the test module in
`extensions/games/game-baldursgate3/src/__fixtures__/pakSource`, with distinct
UUIDs and names, and an empty stats file used by the compatibility check.
LSLib 1.20.4 created the archive.
