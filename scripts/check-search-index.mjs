import { readFile } from "node:fs/promises";

const path = "dist/client/pagefind/pagefind-entry.json";
try {
  // Pagefind can report success before its buffered writes reach disk.
  const entry = JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), "utf8"));
  const english = entry?.languages?.en;
  if (typeof entry?.version !== "string" || !entry.version ||
      typeof english?.hash !== "string" || !english.hash ||
      !Number.isSafeInteger(english.page_count) || english.page_count < 1) {
    throw new Error("expected a version and a nonempty English search index");
  }
} catch (error) {
  console.error(`Invalid Pagefind entry (${path}): ${error.message}`);
  process.exitCode = 1;
}
