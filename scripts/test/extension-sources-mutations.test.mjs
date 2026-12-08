import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

import { extensionCatalogRoutes, extensionSourceProblems } from "../lib/extension-sources.mjs";

const site = new URL("../../", import.meta.url);
const sha = "6dd3ec61a2acc982a81ef3e060aec1b3d0c7bfd1";
const route = "/docs/sysexts/nix";
const pinned = `<a href="https://github.com/frostyard/frostyard-org/blob/${sha}/src/data/extensions.json"><code>src/data/extensions.json</code></a>`;
const syncPinned = `<a href="https://github.com/frostyard/frostyard-org/blob/${sha}/scripts/sync-extensions.mjs"><code>scripts/sync-extensions.mjs</code></a>`;
const syncMoving = '<a href="https://github.com/frostyard/frostyard-org/blob/main/scripts/sync-extensions.mjs"><code>scripts/sync-extensions.mjs</code></a>';
const moving = '<a href="https://github.com/frostyard/frostyard-org/blob/main/src/data/extensions.json"><code>src/data/extensions.json</code></a>';
const sources = links => `<h2 id="sources">Sources</h2><ul><li>${links}</li></ul>`;
const checkedLine = `Checked ${extensionCatalogRoutes.length} extension Sources routes`;

// A copy of the helper's small import graph, with one mutation applied.
async function mutantModule(mutate) {
  const dir = await mkdtemp(join(tmpdir(), "extension-sources-mutant-"));
  for (const name of ["extension-sources.mjs", "release-page-checks.mjs", "site-files.mjs"]) {
    let source = await readFile(new URL(`scripts/lib/${name}`, site), "utf8");
    if (name === "extension-sources.mjs") {
      const mutated = mutate(source);
      assert.notEqual(mutated, source, "the mutation must apply to extension-sources.mjs");
      source = mutated;
    }
    await writeFile(join(dir, name), source);
  }
  return dir;
}

test("the exact 40-lowercase-hex rule is load-bearing", async t => {
  const dir = await mutantModule(source => source.replace("const commitPattern = /^[0-9a-f]{40}$/;", "const commitPattern = /^[0-9a-f]{7,40}$/;"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const mutant = await import(pathToFileURL(join(dir, "extension-sources.mjs")));
  const shortRef = `<a href="https://github.com/frostyard/frostyard-org/blob/abcdef0/src/data/extensions.json">snapshot</a>`;
  assert.equal(extensionSourceProblems(route, sources(shortRef)).length, 2, "the real rule must reject the 7-character ref");
  assert.deepEqual(mutant.extensionSourceProblems(route, sources(shortRef)), [], "the {7,40} mutant must accept the 7-character ref, so the test kills it");
});

test("the exact target-end anchor is load-bearing", async t => {
  const dir = await mutantModule(source => source
    .replace("if (!pathname.endsWith(suffix)) return null;", "if (!pathname.includes(suffix)) return null;")
    .replace("return pathname.slice(0, -suffix.length) || null;", "return pathname.slice(0, pathname.indexOf(suffix)) || null;"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const mutant = await import(pathToFileURL(join(dir, "extension-sources.mjs")));
  const longerPath = `<a href="https://github.com/frostyard/frostyard-org/blob/${sha}/src/data/extensions.json/extra">snapshot</a>`;
  assert.deepEqual(extensionSourceProblems(route, sources(longerPath)).length, 1, "the real target check must not match a longer path");
  assert.deepEqual(mutant.extensionSourceProblems(route, sources(longerPath)), [], "the unanchored mutant must accept the longer path, so the test kills it");
});

// A copy of the real CLI with its helper graph, so the wiring runs as the
// command does. Mutations apply to check-site.mjs or the copied helper.
async function cliCopy({ site: mutateSite, helper: mutateHelper } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "check-site-mutant-"));
  await cp(new URL("scripts/lib/", site), join(dir, "scripts/lib"), { recursive: true });
  await cp(new URL("packages/product-pages/", site), join(dir, "packages/product-pages"), { recursive: true });
  let cli = await readFile(new URL("scripts/check-site.mjs", site), "utf8");
  if (mutateSite) {
    const mutated = mutateSite(cli);
    assert.notEqual(mutated, cli, "the mutation must apply to check-site.mjs");
    cli = mutated;
  }
  await writeFile(join(dir, "scripts/check-site.mjs"), cli);
  if (mutateHelper) {
    const path = join(dir, "scripts/lib/extension-sources.mjs");
    const source = await readFile(path, "utf8");
    const mutated = mutateHelper(source);
    assert.notEqual(mutated, source, "the mutation must apply to extension-sources.mjs");
    await writeFile(path, mutated);
  }
  return join(dir, "scripts/check-site.mjs");
}

async function pagesCopy({ overrides = {}, sync = syncPinned } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "extension-sources-pages-"));
  for (const name of extensionCatalogRoutes) {
    const links = overrides[name] ?? (name === "/docs/sysexts" ? `${pinned}${sync}` : pinned);
    await mkdir(join(dir, name), { recursive: true });
    await writeFile(join(dir, name, "index.html"), sources(links));
  }
  return dir;
}

function runCli(cli, pages) {
  return spawnSync(process.execPath, [cli, "--extension-sources-dir", pages], { encoding: "utf8" });
}

test("the real CLI reports every route from the list", async t => {
  const pages = await pagesCopy();
  const cli = await cliCopy();
  t.after(() => Promise.all([rm(pages, { recursive: true, force: true }), rm(cli, { recursive: true, force: true })]));
  const result = runCli(cli, pages);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, new RegExp(`^${checkedLine}$`, "m"));
});

test("check-site keeps both call sites, so removing one is caught", async () => {
  const source = await readFile(new URL("scripts/check-site.mjs", site), "utf8");
  assert.match(source, /import \{[^}]*checkExtensionSources[^}]*\} from "\.\/lib\/extension-sources\.mjs";/);
  assert.equal(source.split("await checkExtensionSources({ readRoute });").length - 1, 2, "check-site must call the runner once for --extension-sources-dir and once for the site run");
});

test("removing the CLI call is caught: the count line disappears", async t => {
  const pages = await pagesCopy();
  const cli = await cliCopy({
    site: source => source.replace("if (sourcesOnly) {\n  await checkExtensionSources({ readRoute });\n  process.exit(0);\n}", "if (sourcesOnly) {\n  process.exit(0);\n}"),
  });
  t.after(() => Promise.all([rm(pages, { recursive: true, force: true }), rm(cli, { recursive: true, force: true })]));
  const result = runCli(cli, pages);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(!result.stdout.includes("extension Sources routes"), "the mutant must not print the count");
});

test("checking only the first route is caught: the count is wrong", async t => {
  const pages = await pagesCopy();
  const cli = await cliCopy({
    site: source => source.replace("await checkExtensionSources({ readRoute });", 'await checkExtensionSources({ readRoute, routes: ["/docs"] });'),
  });
  t.after(() => Promise.all([rm(pages, { recursive: true, force: true }), rm(cli, { recursive: true, force: true })]));
  const result = runCli(cli, pages);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^Checked 1 extension Sources routes$/m);
  assert.notEqual(`Checked 1 extension Sources routes`, checkedLine);
});

test("disabling the index sync guard is caught", async t => {
  const pages = await pagesCopy({ sync: syncMoving });
  const real = await cliCopy();
  const mutant = await cliCopy({ helper: source => source.replace(
    '    { path: syncScriptPath, label: "catalog sync script", required: requiresSync },\n', "") });
  t.after(() => Promise.all([rm(pages, { recursive: true, force: true }), rm(real, { recursive: true, force: true }), rm(mutant, { recursive: true, force: true })]));
  const realResult = runCli(real, pages);
  assert.equal(realResult.status, 1);
  assert.match(`${realResult.stdout}${realResult.stderr}`, /\/docs\/sysexts Sources must not cite the catalog sync script/);
  const mutantResult = runCli(mutant, pages);
  assert.equal(mutantResult.status, 0, "the mutant accepts the moving sync link");
  assert.match(mutantResult.stdout, new RegExp(`^${checkedLine}$`, "m"));
});

test("a late route failure names that route", async t => {
  const last = extensionCatalogRoutes.at(-1);
  const pages = await pagesCopy({ overrides: { [last]: moving } });
  const cli = await cliCopy();
  t.after(() => Promise.all([rm(pages, { recursive: true, force: true }), rm(cli, { recursive: true, force: true })]));
  const result = runCli(cli, pages);
  assert.equal(result.status, 1);
  assert.match(`${result.stdout}${result.stderr}`, new RegExp(`${last.replace(/[/.]/g, "\\$&")} Sources must not cite the catalog snapshot`));
});

test("/docs fails on a moving catalog link", async t => {
  const pages = await pagesCopy({ overrides: { "/docs": moving } });
  const cli = await cliCopy();
  t.after(() => Promise.all([rm(pages, { recursive: true, force: true }), rm(cli, { recursive: true, force: true })]));
  const result = runCli(cli, pages);
  assert.equal(result.status, 1);
  assert.match(`${result.stdout}${result.stderr}`, /\/docs Sources must not cite the catalog snapshot src\/data\/extensions.json/);
});
