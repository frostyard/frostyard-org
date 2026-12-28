import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

for (const [name, entry] of [
  ["missing", undefined],
  ["empty", ""],
  ["truncated", '{"version":"1.5.2",'],
  ["no indexed English pages", '{"version":"1.5.2","languages":{"en":{"hash":"en_hash","page_count":0}}}'],
  ["valid", '{"version":"1.5.2","languages":{"en":{"hash":"en_hash","page_count":61}}}'],
]) {
  test(`production build: ${name} Pagefind entry`, async t => {
    const root = await mkdtemp(join(tmpdir(), "pagefind-build-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await mkdir(join(root, "scripts"));
    await mkdir(join(root, "node_modules/.bin"), { recursive: true });
    await copyFile(new URL("../../package.json", import.meta.url), join(root, "package.json"));
    await copyFile(new URL("../check-search-index.mjs", import.meta.url), join(root, "scripts/check-search-index.mjs"));
    // Skip the snapshot refresh without disabling npm lifecycle hooks.
    for (const script of ["sync-extensions", "sync-problem-stats"]) {
      await writeFile(join(root, `scripts/${script}.mjs`), "");
    }
    // Model Astro exiting 0 after leaving this artifact, without a site build or network access.
    await writeFile(join(root, "node_modules/.bin/astro"), `#!${process.execPath}
const { mkdirSync, writeFileSync } = require("node:fs");
const entry = ${JSON.stringify(entry)};
if (entry !== undefined) {
  mkdirSync("dist/client/pagefind", { recursive: true });
  writeFileSync("dist/client/pagefind/pagefind-entry.json", entry);
}
`, { mode: 0o755 });
    const { status, stderr, error } = spawnSync("npm", ["run", "build"], {
      cwd: root, encoding: "utf8", timeout: 15_000,
    });
    assert.ifError(error);
    if (name === "valid") {
      assert.equal(status, 0, stderr);
    } else {
      assert.equal(status, 1, stderr);
      assert.match(stderr, /Invalid Pagefind entry \(dist\/client\/pagefind\/pagefind-entry\.json\):/);
    }
  });
}
