import { createReadStream } from "node:fs";
import { readdir } from "node:fs/promises";
import * as path from "node:path";
import { createInterface } from "node:readline";

async function names(directory: string) {
  try { return await readdir(directory); }
  catch (error) { if (error.code === "ENOENT") return []; throw error; }
}

function startTime(name: string) {
  const match = /(\d{4})-?(\d\d)-?(\d\d)[T-](\d\d)-?(\d\d)-?(\d\d)/.exec(name);
  if (!match) return NaN;
  const [, y, m, d, h, min, sec] = match;
  return Date.UTC(+y, +m - 1, +d, +h, +min, +sec);
}

export async function diagnoseLaunch(engineDir: string, extenderDir: string) {
  const engine = (await names(engineDir)).filter((name) => /^network\..*\.log$/.test(name)).sort().pop();
  if (!engine) return "No BG3 engine session log was found.";
  const start = startTime(engine);
  const extender = (await names(extenderDir)).filter((name) => /^bg3le-.*\.log$/.test(name))
    .map((name) => ({name, distance: Math.abs(startTime(name) - start)}))
    .filter((entry) => entry.distance <= 60_000).sort((a,b) => a.distance - b.distance)[0]?.name;
  const lines = (file: string) => createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  let stage: string | undefined;
  for await (const line of lines(path.join(engineDir, engine))) {
    const match = /CLIENT STATE SWAP.*\bto:\s*([\w]+)/.exec(line);
    if (match) stage = match[1];
  }
  const details = [engine, "Last recorded client stage: " + (stage ?? "unknown")];
  if (extender) {
    details.push(extender);
    const errors = new Set<string>();
    let versions: string | undefined;
    for await (const line of lines(path.join(extenderDir, extender))) {
      const version = /Game version v([\d.]+).*layouts were established against v([\d.]+)/i.exec(line);
      if (version && version[1] !== version[2]) versions = `Game build ${version[1]}; extender layouts ${version[2]}.`;
      if (errors.size < 12 && /lua:.*(?:Error while|Callback failed|attempt to .* nil value|property does not exist)/i.test(line)) {
        errors.add(line.slice(line.indexOf("lua:") + 4).trim().slice(0, 400));
      }
    }
    if (versions) details.push(versions);
    details.push(...errors);
  } else details.push("No matching Linux extender log was found for this launch.");
  details.push("The last recorded stage and script messages alone cannot identify the cause of a crash.");
  return details.join("\n");
}
