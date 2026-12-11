import { execFileSync } from "node:child_process";
import * as path from "node:path";

import { createConfig, bundle } from "../../../scripts/extensions-rolldown.mjs";

const extensionPath = path.resolve(import.meta.dirname);
const entryPoint = path.resolve(extensionPath, "src", "index.tsx");
const output = path.resolve(extensionPath, "dist", "index.cjs");

const config = createConfig(entryPoint, output);
await bundle(config);

if (process.platform === "linux") {
  execFileSync("dotnet", ["build", "linux-reader/PakReader.csproj", "-c", "Release", "-o", "dist/linux-reader"], {
    cwd: extensionPath,
    stdio: "inherit",
  });
}
