/** LSLib's list rows contain path and uncompressed byte size, separated by a tab. */
export function packageWarnings(fileName: string, entries: string[]): string[] {
  const findings: string[] = [];
  for (const entry of entries) {
    const [name, bytes] = entry.split("\t");
    const relative = name.replace(/\\/g, "/");
    if (/^(?:Public|Mods)\/[^/]+\/GUI\/.*\.dds$/i.test(relative) && !relative.endsWith(".DDS")) {
      findings.push(`${fileName} — ${name} (check icon filename and reference capitalization)`);
    }
    if (bytes === "0" && /(?:\/ScriptExtender\/Lua\/Bootstrap(?:Client|Server)\.lua$|^Public\/[^/]+\/Stats\/Generated\/Data\/[^/]+\.txt$|^Scripts\/[^/]+\/helpers\/.*\.khn$|\/Story\/RawFiles\/story_definitions\.div$)/i.test(relative)) {
      findings.push(`${fileName} — ${name} (empty script or story input)`);
    }
  }
  return findings;
}
