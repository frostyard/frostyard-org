import { readFile } from "node:fs/promises";

export const proseRules = new URL("../../scripts/prose-rules.json", import.meta.url);
const { rules } = JSON.parse(await readFile(proseRules, "utf8"));
const compiled = rules.map((rule) => ({ ...rule, regex: new RegExp(rule.pattern, "giu") }));

// Returns the prose of each line, or null for lines that are not checked:
// fenced code, MDX imports, and the "Sources" section (provenance lives there).
export function proseLines(source) {
  let fence = null;
  let inSources = false;
  return source.split("\n").map((line) => {
    const fenceMatch = line.match(/^\s*(```|~~~)/);
    if (fence) {
      if (fenceMatch && fenceMatch[1] === fence) fence = null;
      return null;
    }
    if (fenceMatch) {
      fence = fenceMatch[1];
      return null;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading && heading[1].length <= 2) inSources = /^sources$/i.test(heading[2].trim());
    if (inSources || /^import\s/.test(line)) return null;
    return line
      .replace(/`[^`]*`/g, " ")
      .replace(/\]\([^)]*\)/g, "]")
      .replace(/\bhref="[^"]*"/g, " ")
      .replace(/https?:\/\/\S+/g, " ");
  });
}

export function findings(source) {
  const found = [];
  proseLines(source).forEach((line, index) => {
    if (line === null) return;
    for (const rule of compiled) {
      for (const match of line.matchAll(rule.regex)) {
        found.push({ line: index + 1, phrase: match[0], kind: rule.kind, use: rule.use });
      }
    }
  });
  return found;
}
