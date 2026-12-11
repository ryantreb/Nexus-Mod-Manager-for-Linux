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
  const engines = (await names(engineDir)).filter((name) => /^network\..*\.log$/.test(name) && Number.isFinite(startTime(name))).sort();
  let engine = engines[engines.length - 1];
  const extenders = (await names(extenderDir)).filter((name) => /^bg3le-.*\.log$/.test(name) && Number.isFinite(startTime(name))).sort();
  if (!engine && !extenders.length) return "No BG3 engine or Linux extender session log was found.";
  const newestExtender = extenders[extenders.length - 1];
  if (engine && newestExtender && startTime(newestExtender) - startTime(engine) > 60_000) engine = undefined;
  const start = engine ? startTime(engine) : undefined;
  const extender = !engine ? extenders[extenders.length - 1] : extenders
    .map((name) => ({name, distance: Math.abs(startTime(name) - start)}))
    .filter(({name, distance}) => distance <= 60_000 && engines.slice(0, -1).every((older) =>
      Math.abs(startTime(older) - startTime(name)) > distance))
    .sort((a,b) => a.distance - b.distance)[0]?.name;
  const lines = (file: string) => createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  let stage: string | undefined;
  if (engine) {
    for await (const line of lines(path.join(engineDir, engine))) {
      const match = /CLIENT STATE SWAP.*\bto:\s*([\w]+)/.exec(line);
      if (match) stage = match[1];
    }
  }
  const details = [engine ?? "Latest extender session has no matching engine log.", "Last recorded client stage: " + (stage ?? "unknown")];
  if (extender) {
    details.push(extender);
    const errors = new Set<string>();
    let versions: string | undefined;
    for await (const line of lines(path.join(extenderDir, extender))) {
      const version = /Game version v([\d.]+).*layouts were established against v([\d.]+)/i.exec(line);
      if (version && version[1] !== version[2]) versions = `Game build ${version[1]}; extender layouts ${version[2]}.`;
      if (errors.size < 12 && /(?:lua error:|lua:.*(?:Error while|failed:|Callback failed|attempt to .* nil value|property does not exist))/i.test(line)) {
        errors.add(line.replace(/^.*?lua(?: error)?:\s*/i, "").slice(0, 400));
      }
    }
    if (versions) details.push(versions);
    details.push(...errors);
  } else details.push("No matching Linux extender log was found for this launch.");
  details.push("The last recorded stage and script messages alone cannot identify the cause of a crash.");
  return details.join("\n");
}
