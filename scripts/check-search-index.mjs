import { readFile, readdir, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const directory = "dist/client/pagefind";
const path = `${directory}/pagefind-entry.json`;
try {
  // Pagefind before 1.6.0 could report success before its writes reached disk.
  // package.json requires the fix; this check stays as a backstop.
  const entry = JSON.parse(await readFile(join(root, path), "utf8"));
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

if (!process.exitCode) {
  try {
    for (const file of await readdir(join(root, directory), { recursive: true, withFileTypes: true })) {
      if (!file.isFile()) continue;
      const filename = join(file.parentPath, file.name);
      if ((await stat(filename)).size === 0) {
        throw new Error(`empty file: ${relative(root, filename)}`);
      }
    }
  } catch (error) {
    console.error(`Invalid Pagefind output (${directory}): ${error.message}`);
    process.exitCode = 1;
  }
}
