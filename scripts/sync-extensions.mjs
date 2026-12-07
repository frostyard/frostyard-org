import { mkdir, readFile, writeFile } from "node:fs/promises";
import { publishedExtensions } from "./lib/extension-catalog.mjs";

const output = new URL("../src/data/extensions.json", import.meta.url);

try {
  await mkdir(new URL("../src/data/", import.meta.url), { recursive: true });
  await writeFile(output, `${JSON.stringify(await publishedExtensions(), null, 2)}\n`);
  console.log("Synced published Frostyard system extensions.");
} catch (error) {
  console.warn(`Could not refresh extension catalog (${error.message}); using the committed snapshot.`);
  await readFile(output);
}
