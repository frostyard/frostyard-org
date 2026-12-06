// Fails when a docs page uses a banned phrase from scripts/prose-rules.json.
// The rules and the reasons for them are in docs/agents/skills/docs-voice.md.
import { readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { findings } from "../packages/product-pages/prose.mjs";
import { markdownFiles } from "./lib/site-files.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const docsDir = join(root, "src/content/docs");

// Self-test: the check must catch a banned phrase in prose and skip code and Sources.
const sample = [
  "The pinned sources do not contain a test record.",
  "`ensure` in code is fine.",
  "```bash",
  "leverage --now",
  "```",
  "## Sources",
  "- pinned commit evidence",
].join("\n");
const sampleFound = findings(sample).map((item) => item.line);
if (sampleFound.length === 0 || sampleFound.some((line) => line !== 1)) {
  throw new Error(`check-prose self-test failed: ${JSON.stringify(findings(sample))}`);
}

const pageFiles = await markdownFiles(docsDir);
if (pageFiles.length === 0) {
  console.error("check-prose: no .md or .mdx pages in src/content/docs.");
  process.exit(1);
}

let failures = 0;
for (const file of pageFiles) {
  const source = await readFile(file, "utf8");
  for (const item of findings(source)) {
    failures += 1;
    console.error(`${relative(root, file)}:${item.line}: "${item.phrase}" (${item.kind}). ${item.use}`);
  }
}

if (failures > 0) {
  console.error(`\ncheck-prose: ${failures} banned phrase(s) in ${pageFiles.length} pages. See docs/agents/skills/docs-voice.md.`);
  process.exit(1);
}
console.log(`check-prose: checked ${pageFiles.length} pages in src/content/docs, no banned phrases.`);
