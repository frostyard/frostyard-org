import { readFileSync } from "node:fs";

export const template = new URL("./template.md", import.meta.url);
export const schema = new URL("./frontmatter.schema.json", import.meta.url);
export const voiceGuide = new URL("../../docs/agents/skills/docs-voice.md", import.meta.url);
export const rulesVersion = JSON.parse(readFileSync(new URL("./package.json", import.meta.url))).version;

export function diagnostic(path, location, rule, fix) {
  return { path, location, rule, fix, rulesVersion };
}

export function formatDiagnostic({ path, location, rule, fix, rulesVersion }) {
  return `${path}:${location}: [${rule}] ${fix} (product pages rules ${rulesVersion})`;
}
