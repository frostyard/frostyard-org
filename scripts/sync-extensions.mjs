import { mkdir, readFile, writeFile } from "node:fs/promises";
import { featureCopyCommit, publishedExtensions } from "./lib/extension-catalog.mjs";

const output = new URL("../src/data/extensions.json", import.meta.url);

try {
  await mkdir(new URL("../src/data/", import.meta.url), { recursive: true });
  await writeFile(output, `${JSON.stringify(await publishedExtensions(), null, 2)}\n`);
  console.log("Synced published Frostyard system extensions.");
} catch (error) {
  const snapshot = JSON.parse(await readFile(output, "utf8"));
  if (snapshot.featureCopyCommit !== featureCopyCommit) {
    throw new Error(`Could not refresh the extension catalog for snosi ${featureCopyCommit}: ${error.message}`, { cause: error });
  }
  console.warn(`Could not refresh extension catalog (${error.message}); using the committed snapshot.`);
}
