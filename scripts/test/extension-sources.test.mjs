import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";

import { extensionCatalogRoutes, extensionSourceProblems } from "../lib/extension-sources.mjs";

const route = "/docs/sysexts/nix";
const sha = "6dd3ec61a2acc982a81ef3e060aec1b3d0c7bfd1";
const snapshotPinned = `<a href="https://github.com/frostyard/frostyard-org/blob/${sha}/src/data/extensions.json"><code>src/data/extensions.json</code></a>`;
const snapshotMoving = '<a href="https://github.com/frostyard/frostyard-org/blob/main/src/data/extensions.json"><code>src/data/extensions.json</code></a>';
const syncPinned = `<a href="https://github.com/frostyard/frostyard-org/blob/${sha}/scripts/sync-extensions.mjs"><code>scripts/sync-extensions.mjs</code></a>`;
const syncMoving = '<a href="https://github.com/frostyard/frostyard-org/blob/main/scripts/sync-extensions.mjs"><code>scripts/sync-extensions.mjs</code></a>';
const otherLink = '<a href="https://github.com/frostyard/snosi/blob/859f45434aa7960d42b1f7ad35e01f12fd4aafb3/docs/design/sysexts.md">docs/design/sysexts.md</a>';

const body = '<p>Run the command. <a href="/docs/sysexts/manage/">Manage extensions</a></p>';
const sources = links => `${body}<h2 id="sources">Sources</h2><ul><li>${links}</li></ul>`;

const snapshotMissing = `${route} Sources must cite the catalog snapshot src/data/extensions.json at a canonical github.com /blob/<40 hex>/ link.`;
const snapshotMovingRef = `${route} Sources must not cite the catalog snapshot src/data/extensions.json through the ref "main" (blob); cite a full 40-character commit in a /blob/ link.`;
const syncMissing = `${route} Sources must cite the catalog sync script scripts/sync-extensions.mjs at a canonical github.com /blob/<40 hex>/ link.`;
const syncMovingRef = `${route} Sources must not cite the catalog sync script scripts/sync-extensions.mjs through the ref "main" (blob); cite a full 40-character commit in a /blob/ link.`;

test("a full-commit snapshot link in Sources is accepted", () => {
  assert.deepEqual(extensionSourceProblems(route, sources(`${snapshotPinned}${otherLink}`)), []);
});

test("the index also needs the pinned sync script", () => {
  const index = "/docs/sysexts";
  assert.deepEqual(extensionSourceProblems(index, sources(`${snapshotPinned}${syncPinned}`), { requiresSync: true }), []);
  assert.deepEqual(extensionSourceProblems(index, sources(`${snapshotPinned}${syncMoving}`), { requiresSync: true }), [
    `${index} Sources must not cite the catalog sync script scripts/sync-extensions.mjs through the ref "main" (blob); cite a full 40-character commit in a /blob/ link.`,
    `${index} Sources must cite the catalog sync script scripts/sync-extensions.mjs at a canonical github.com /blob/<40 hex>/ link.`,
  ]);
});

test("a guide without the snapshot link fails", () => {
  assert.deepEqual(extensionSourceProblems(route, sources(otherLink)), [snapshotMissing]);
});

test("a moving link fails and is also reported as missing evidence", () => {
  assert.deepEqual(extensionSourceProblems(route, sources(snapshotMoving)), [snapshotMovingRef, snapshotMissing]);
});

test("a moving link fails even when a full commit sits beside it", () => {
  assert.deepEqual(extensionSourceProblems(route, sources(`${snapshotPinned}${snapshotMoving}`)), [snapshotMovingRef]);
});

const slashRef = '<a href="https://github.com/frostyard/frostyard-org/blob/refs/heads/main/src/data/extensions.json"><code>src/data/extensions.json</code></a>';
const featureRef = '<a href="https://github.com/frostyard/frostyard-org/blob/feature/catalog/src/data/extensions.json"><code>src/data/extensions.json</code></a>';

function movingRef(ref, form = "blob") {
  return `${route} Sources must not cite the catalog snapshot src/data/extensions.json through the ref "${ref}" (${form}); cite a full 40-character commit in a /blob/ link.`;
}

test("a slash-delimited branch fails even beside a valid pin", () => {
  assert.deepEqual(extensionSourceProblems(route, sources(`${snapshotPinned}${slashRef}`)), [movingRef("refs/heads/main")]);
  assert.deepEqual(extensionSourceProblems(route, sources(`${snapshotPinned}${featureRef}`)), [movingRef("feature/catalog")]);
});

test("a lone slash-delimited branch fails and is also reported as missing evidence", () => {
  assert.deepEqual(extensionSourceProblems(route, sources(slashRef)), [movingRef("refs/heads/main"), snapshotMissing]);
});

test("slash-delimited refs fail on tree and raw forms too", () => {
  const tree = '<a href="https://github.com/frostyard/frostyard-org/tree/refs/heads/main/src/data/extensions.json">snapshot</a>';
  const raw = '<a href="https://raw.githubusercontent.com/frostyard/frostyard-org/refs/heads/main/src/data/extensions.json">snapshot</a>';
  assert.deepEqual(extensionSourceProblems(route, sources(`${snapshotPinned}${tree}`)), [movingRef("refs/heads/main", "tree")]);
  assert.deepEqual(extensionSourceProblems(route, sources(`${snapshotPinned}${raw}`)), [movingRef("refs/heads/main", "raw")]);
});

test("unrelated slash paths near the target path stay ignored", () => {
  const links = [
    '<a href="https://github.com/frostyard/frostyard-org/blob/refs/heads/main/src/data/archive/extensions.json">archive copy</a>',
    '<a href="https://github.com/frostyard/frostyard-org/blob/refs/heads/main/src/data/extensions.json.bak">backup</a>',
    '<a href="https://github.com/frostyard/frostyard-org/blob/refs/heads/main/scripts/sync-extensions.mjs.bak">backup</a>',
  ].join("");
  assert.deepEqual(extensionSourceProblems(route, sources(`${snapshotPinned}${links}`)), []);
  assert.deepEqual(extensionSourceProblems(route, sources(links)), [snapshotMissing]);
});

test("a pinned link outside Sources is not evidence", () => {
  const html = `${body.replace("<p>", `<p>${snapshotPinned}`)}<h2 id="sources">Sources</h2><ul><li>${otherLink}</li></ul>`;
  assert.ok(html.includes(snapshotPinned));
  assert.deepEqual(extensionSourceProblems(route, html), [snapshotMissing]);
});

test("a page without a Sources section fails", () => {
  assert.deepEqual(extensionSourceProblems(route, body), [`${route} must render a Sources section.`]);
});

test("a fragment on the pinned snapshot link is accepted", () => {
  const link = `<a href="https://github.com/frostyard/frostyard-org/blob/${sha}/src/data/extensions.json#L1">snapshot</a>`;
  assert.deepEqual(extensionSourceProblems(route, sources(link)), []);
});

test("unrelated paths do not satisfy the snapshot evidence", () => {
  const links = [
    `<a href="https://github.com/frostyard/frostyard-org/blob/${sha}/src/data/extensions.json.bak">backup</a>`,
    `<a href="https://github.com/frostyard/frostyard-org/blob/${sha}/src/data/other.json">other data</a>`,
    `<a href="https://github.com/frostyard/frostyard-org/blob/${sha}/src/data/extensions.mjs">same stem</a>`,
    `<a href="https://github.com/frostyard/snosi/blob/${sha}/src/data/extensions.json">other repo</a>`,
    `<a href="https://github.com/frostyard/frostyard-org/blob/${sha}/scripts/sync-extensions.mjs">sync script</a>`,
  ].join("");
  assert.deepEqual(extensionSourceProblems(route, sources(links)), [snapshotMissing]);
});

test("a data-href decoy or a URL as text does not satisfy the evidence", () => {
  const decoy = `<a data-href="https://github.com/frostyard/frostyard-org/blob/${sha}/src/data/extensions.json">snapshot</a>`;
  const text = `<code>https://github.com/frostyard/frostyard-org/blob/${sha}/src/data/extensions.json</code>`;
  assert.ok(decoy.includes(sha) && text.includes(sha));
  assert.deepEqual(extensionSourceProblems(route, sources(`${decoy}${text}`)), [snapshotMissing]);
});

test("a tree link with a full commit is not the canonical blob form", () => {
  const link = `<a href="https://github.com/frostyard/frostyard-org/tree/${sha}/src/data/extensions.json">snapshot</a>`;
  assert.deepEqual(extensionSourceProblems(route, sources(link)), [
    `${route} Sources must not cite the catalog snapshot src/data/extensions.json through the ref "${sha}" (tree); cite a full 40-character commit in a /blob/ link.`,
    snapshotMissing,
  ]);
});

test("a moving tree link fails", () => {
  const link = '<a href="https://github.com/frostyard/frostyard-org/tree/main/src/data/extensions.json">snapshot</a>';
  assert.deepEqual(extensionSourceProblems(route, sources(link)), [
    `${route} Sources must not cite the catalog snapshot src/data/extensions.json through the ref "main" (tree); cite a full 40-character commit in a /blob/ link.`,
    snapshotMissing,
  ]);
});

test("an uppercase 40-character ref is not the canonical commit form", () => {
  const link = `<a href="https://github.com/frostyard/frostyard-org/blob/${sha.toUpperCase()}/src/data/extensions.json">snapshot</a>`;
  assert.deepEqual(extensionSourceProblems(route, sources(link)), [
    `${route} Sources must not cite the catalog snapshot src/data/extensions.json through the ref "${sha.toUpperCase()}" (blob); cite a full 40-character commit in a /blob/ link.`,
    snapshotMissing,
  ]);
});

test("the sync script is not required on a guide", () => {
  assert.deepEqual(extensionSourceProblems(route, sources(snapshotPinned)), []);
});

// The route list must cover every sysext page whose source cites the snapshot
// at a commit, so a new page cannot be added without reaching the check.
test("the route list covers every sysext page that cites the snapshot", async () => {
  const docs = new URL("../../src/content/docs/docs/sysexts/", import.meta.url);
  const snapshotLink = /\]\(https:\/\/github\.com\/frostyard\/frostyard-org\/(?:blob|tree)\/[^)]+\/src\/data\/extensions\.json(?:[#?][^)]*)?\)/;
  const cited = [];
  for (const name of (await readdir(docs)).filter(name => name.endsWith(".mdx")).sort()) {
    if (!snapshotLink.test(await readFile(new URL(name, docs), "utf8"))) continue;
    cited.push(name === "index.mdx" ? "/docs/sysexts" : `/docs/sysexts/${name.slice(0, -4)}`);
  }
  assert.equal(new Set(extensionCatalogRoutes).size, extensionCatalogRoutes.length);
  assert.deepEqual([...extensionCatalogRoutes].sort(), cited.sort());
});
