import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";

import { checkExtensionSources, extensionCatalogRoutes, extensionSourceProblems, parseCitation } from "../lib/extension-sources.mjs";

const route = "/docs/sysexts/nix";
const sha = "6dd3ec61a2acc982a81ef3e060aec1b3d0c7bfd1";
const pinned = `<a href="https://github.com/frostyard/frostyard-org/blob/${sha}/src/data/extensions.json"><code>src/data/extensions.json</code></a>`;
const moving = '<a href="https://github.com/frostyard/frostyard-org/blob/main/src/data/extensions.json"><code>src/data/extensions.json</code></a>';
const syncPinned = `<a href="https://github.com/frostyard/frostyard-org/blob/${sha}/scripts/sync-extensions.mjs"><code>scripts/sync-extensions.mjs</code></a>`;
const syncMoving = '<a href="https://github.com/frostyard/frostyard-org/blob/main/scripts/sync-extensions.mjs"><code>scripts/sync-extensions.mjs</code></a>';
const otherLink = '<a href="https://github.com/frostyard/snosi/blob/859f45434aa7960d42b1f7ad35e01f12fd4aafb3/docs/design/sysexts.md">docs/design/sysexts.md</a>';

const body = '<p>Run the command. <a href="/docs/sysexts/manage/">Manage extensions</a></p>';
const sources = links => `${body}<h2 id="sources">Sources</h2><ul><li>${links}</li></ul>`;

const snapshotMissing = `${route} Sources must cite the catalog snapshot src/data/extensions.json at an https github.com /blob/<40 lowercase hex>/ link.`;

function snapshotRef(ref, form = "blob") {
  return `${route} Sources must not cite the catalog snapshot src/data/extensions.json through the ref "${ref}" (${form}); cite an https github.com /blob/<40 lowercase hex>/ link.`;
}

function href(url) {
  return `<a href="${url}"><code>src/data/extensions.json</code></a>`;
}

const siteBlob = `https://github.com/frostyard/frostyard-org/blob/${sha}/src/data/extensions.json`;

test("a canonical full-commit snapshot link in Sources is accepted", () => {
  assert.deepEqual(extensionSourceProblems(route, sources(`${pinned}${otherLink}`)), []);
});

test("the index also needs the pinned sync script", () => {
  const index = "/docs/sysexts";
  assert.deepEqual(extensionSourceProblems(index, sources(`${pinned}${syncPinned}`), { requiresSync: true }), []);
  assert.deepEqual(extensionSourceProblems(index, sources(`${pinned}${syncMoving}`), { requiresSync: true }), [
    `${index} Sources must not cite the catalog sync script scripts/sync-extensions.mjs through the ref "main" (blob); cite an https github.com /blob/<40 lowercase hex>/ link.`,
    `${index} Sources must cite the catalog sync script scripts/sync-extensions.mjs at an https github.com /blob/<40 lowercase hex>/ link.`,
  ]);
});

test("a guide without the snapshot link fails", () => {
  assert.deepEqual(extensionSourceProblems(route, sources(otherLink)), [snapshotMissing]);
});

test("a moving link fails and is also reported as missing evidence", () => {
  assert.deepEqual(extensionSourceProblems(route, sources(moving)), [snapshotRef("main"), snapshotMissing]);
});

test("a moving link fails even when a full commit sits beside it", () => {
  assert.deepEqual(extensionSourceProblems(route, sources(`${pinned}${moving}`)), [snapshotRef("main")]);
});

test("a slash-delimited branch fails even beside a valid pin", () => {
  const branch = '<a href="https://github.com/frostyard/frostyard-org/blob/refs/heads/main/src/data/extensions.json">snapshot</a>';
  const feature = '<a href="https://github.com/frostyard/frostyard-org/blob/feature/catalog/src/data/extensions.json">snapshot</a>';
  assert.deepEqual(extensionSourceProblems(route, sources(`${pinned}${branch}`)), [snapshotRef("refs/heads/main")]);
  assert.deepEqual(extensionSourceProblems(route, sources(`${pinned}${feature}`)), [snapshotRef("feature/catalog")]);
  assert.deepEqual(extensionSourceProblems(route, sources(branch)), [snapshotRef("refs/heads/main"), snapshotMissing]);
});

test("refs that are not exactly 40 lowercase hex fail beside a valid pin", () => {
  for (const [name, ref] of [["7", "abcdef0"], ["39", "a".repeat(39)], ["41", "a".repeat(41)], ["prefixed", `x/${sha}`], ["uppercase", sha.toUpperCase()]]) {
    assert.deepEqual(extensionSourceProblems(route, sources(`${pinned}${href(`https://github.com/frostyard/frostyard-org/blob/${ref}/src/data/extensions.json`)}`)), [snapshotRef(ref)], `${name} ref must fail`);
  }
});

test("a pinned link outside Sources is not evidence", () => {
  const html = `${body.replace("<p>", `<p>${pinned}`)}<h2 id="sources">Sources</h2><ul><li>${otherLink}</li></ul>`;
  assert.ok(html.includes(pinned));
  assert.deepEqual(extensionSourceProblems(route, html), [snapshotMissing]);
});

test("a page without a Sources section fails", () => {
  assert.deepEqual(extensionSourceProblems(route, body), [`${route} must render a Sources section.`]);
});

test("a fragment on the pinned snapshot link is accepted", () => {
  assert.deepEqual(extensionSourceProblems(route, sources(href(`${siteBlob}#L1`))), []);
});

test("unrelated paths do not satisfy the snapshot evidence", () => {
  const links = [
    `<a href="https://github.com/frostyard/frostyard-org/blob/${sha}/src/data/extensions.json.bak">backup</a>`,
    `<a href="https://github.com/frostyard/frostyard-org/blob/${sha}/src/data/other.json">other data</a>`,
    `<a href="https://github.com/frostyard/frostyard-org/blob/${sha}/src/data/extensions.mjs">same stem</a>`,
    `<a href="https://github.com/frostyard/snosi/blob/${sha}/src/data/extensions.json">other repo</a>`,
    `<a href="https://github.com/frostyard/frostyard-org/blob/${sha}/scripts/sync-extensions.mjs">sync script</a>`,
    `<a href="https://example.com/src/data/extensions.json">other host</a>`,
  ].join("");
  assert.deepEqual(extensionSourceProblems(route, sources(links)), [snapshotMissing]);
});

test("a data-href decoy or a URL as text does not satisfy the evidence", () => {
  const decoy = `<a data-href="${siteBlob}">snapshot</a>`;
  const text = `<code>${siteBlob}</code>`;
  assert.ok(decoy.includes(sha) && text.includes(sha));
  assert.deepEqual(extensionSourceProblems(route, sources(`${decoy}${text}`)), [snapshotMissing]);
});

test("a tree link with a full commit is not the canonical blob form", () => {
  assert.deepEqual(extensionSourceProblems(route, sources(`${pinned}${href(`https://github.com/frostyard/frostyard-org/tree/${sha}/src/data/extensions.json`)}`)), [
    snapshotRef(sha, "tree"),
  ]);
});

test("an embedded canonical URL with a longer path is ignored", () => {
  const longer = `${siteBlob}/extra`;
  assert.deepEqual(extensionSourceProblems(route, sources(href(longer))), [snapshotMissing]);
});

test("a non-catalog file tail is ignored under any github.com view", () => {
  const links = [
    `<a href="https://github.com/frostyard/frostyard-org/edit/main/src/data/extensions.json.bak">backup</a>`,
    `<a href="https://github.com/frostyard/frostyard-org/edit/main/src/data/other.json">other</a>`,
  ].join("");
  assert.deepEqual(extensionSourceProblems(route, sources(links)), [snapshotMissing]);
});

test("alternate forms with a moving ref fail beside a valid pin", () => {
  const forms = [
    [`https://github.com/frostyard/frostyard-org/raw/main/src/data/extensions.json`, "main", "raw"],
    [`https://github.com/frostyard/frostyard-org/blame/main/src/data/extensions.json`, "main", "blame"],
    [`https://raw.githubusercontent.com/frostyard/frostyard-org/main/src/data/extensions.json`, "main", "raw"],
    [`http://github.com/frostyard/frostyard-org/blob/main/src/data/extensions.json`, "main", "blob"],
    [`https://www.github.com/frostyard/frostyard-org/blob/${sha}/src/data/extensions.json`, sha, "blob"],
    [`https://GitHub.com/FROSTYARD/FROSTYARD-ORG/blob/main/src/data/extensions.json`, "main", "blob"],
    [`https://api.github.com/repos/frostyard/frostyard-org/contents/src/data/extensions.json?ref=main`, "main", "api contents"],
    [`https://github.com/frostyard/frostyard-org/edit/main/src/data/extensions.json`, "main", "edit"],
    [`https://github.com/frostyard/frostyard-org/commits/main/src/data/extensions.json`, "main", "commits"],
    [`https://github.com/frostyard/frostyard-org/foo/main/src/data/extensions.json`, "main", "foo"],
    [`https://github.com./frostyard/frostyard-org/blob/main/src/data/extensions.json`, "main", "blob"],
    [`https://github.com/frostyard/frostyard-org.git/blob/main/src/data/extensions.json`, "main", "blob"],
  ];
  for (const [url, ref, form] of forms) {
    assert.deepEqual(extensionSourceProblems(route, sources(`${pinned}${href(url)}`)), [snapshotRef(ref, form)], `${url} must fail`);
  }
});

test("an api contents citation without a ref is a moving citation", () => {
  const url = "https://api.github.com/repos/frostyard/frostyard-org/contents/src/data/extensions.json";
  assert.equal(parseCitation(url, "src/data/extensions.json").missingRef, true);
  assert.deepEqual(extensionSourceProblems(route, sources(`${pinned}${href(url)}`)), [
    `${route} Sources must not cite the catalog snapshot src/data/extensions.json through no ref (api contents); cite an https github.com /blob/<40 lowercase hex>/ link.`,
  ]);
});

test("alternate forms with a full commit are still not the required evidence", () => {
  const forms = [
    [`http://github.com/frostyard/frostyard-org/blob/${sha}/src/data/extensions.json`, "blob"],
    [`https://github.com/frostyard/frostyard-org/raw/${sha}/src/data/extensions.json`, "raw"],
    [`https://github.com/frostyard/frostyard-org/blame/${sha}/src/data/extensions.json`, "blame"],
    [`https://raw.githubusercontent.com/frostyard/frostyard-org/${sha}/src/data/extensions.json`, "raw"],
    [`https://api.github.com/repos/frostyard/frostyard-org/contents/src/data/extensions.json?ref=${sha}`, "api contents"],
  ];
  for (const [url, form] of forms) {
    assert.deepEqual(extensionSourceProblems(route, sources(href(url))), [snapshotRef(sha, form), snapshotMissing], `${url} must fail`);
  }
});

test("host and repository identity are case-insensitive for the canonical form", () => {
  const url = `https://GitHub.com/Frostyard/Frostyard-Org/blob/${sha}/src/data/extensions.json`;
  assert.equal(parseCitation(url, "src/data/extensions.json").canonical, true);
  assert.deepEqual(extensionSourceProblems(route, sources(href(url))), []);
});

test("the sync script is not required on a guide", () => {
  assert.deepEqual(extensionSourceProblems(route, sources(pinned)), []);
});

test("/docs is in the checked route list", () => {
  assert.ok(extensionCatalogRoutes.includes("/docs"));
  assert.equal(new Set(extensionCatalogRoutes).size, extensionCatalogRoutes.length);
});

// Every local docs page, MD or MDX, recursive: each catalog citation that the
// validator recognizes must sit in that page's Sources section, and the route
// list must cover exactly those pages.
test("the route list covers every local docs page that cites the catalog in Sources", async () => {
  const docsRoot = new URL("../../src/content/docs/", import.meta.url);
  const files = (await readdir(docsRoot, { recursive: true })).filter(name => /\.mdx?$/.test(name)).sort();
  const snapshotRoutes = [];
  const syncRoutes = [];
  let cited = 0;
  for (const name of files) {
    const source = await readFile(new URL(name, docsRoot), "utf8");
    const sourcesAt = source.search(/^## Sources\s*$/m);
    const relative = name.replace(/\.mdx?$/, "");
    const routeName = `/${relative.replace(/\/index$/, "")}`;
    for (const match of source.matchAll(/https?:\/\/[^\s)<>"'`]+/g)) {
      const link = match[0].replace(/[.,;:]+$/, "");
      for (const [target, bucket] of [["src/data/extensions.json", snapshotRoutes], ["scripts/sync-extensions.mjs", syncRoutes]]) {
        if (!parseCitation(link, target)) continue;
        cited += 1;
        assert.ok(sourcesAt >= 0, `${relative}.md(x) cites ${target} without a Sources section`);
        assert.ok(match.index > sourcesAt, `${relative}.md(x) cites ${target} outside its Sources section`);
        assert.deepEqual(bucket.filter(entry => entry.route === routeName && entry.target === target), [], `${relative} cites ${target} more than once`);
        bucket.push({ route: routeName, target, link });
      }
    }
  }
  assert.equal(cited, 19, "expected 18 catalog snapshot citations and one sync citation");
  assert.deepEqual([...new Set(snapshotRoutes.map(entry => entry.route))].sort(), [...extensionCatalogRoutes].sort());
  assert.deepEqual([...new Set(syncRoutes.map(entry => entry.route))], ["/docs/sysexts"]);
});

// The multi-route runner: counts what it checked, fails on a late route, and
// enforces the sync pin on the index only.
function runnerPages(overrides = {}) {
  const pages = new Map();
  for (const name of extensionCatalogRoutes) {
    const links = name === "/docs/sysexts" ? `${pinned}${syncPinned}` : pinned;
    pages.set(name, sources(overrides[name] ?? links));
  }
  return pages;
}

test("the runner checks and reports every route in the list", async () => {
  const pages = runnerPages();
  const logged = [];
  const count = await checkExtensionSources({ readRoute: name => pages.get(name), log: line => logged.push(line) });
  assert.equal(count, extensionCatalogRoutes.length);
  assert.deepEqual(logged, [`Checked ${extensionCatalogRoutes.length} extension Sources routes`]);
});

test("a late route failure stops the runner", async () => {
  const last = extensionCatalogRoutes.at(-1);
  const pages = runnerPages({ [last]: moving });
  await assert.rejects(checkExtensionSources({ readRoute: name => pages.get(name), log: () => {} }), {
    message: new RegExp(`^${last.replace(/[/.]/g, "\\$&")} Sources must not cite`),
  });
});

test("the runner enforces the sync pin on the index only", async () => {
  const pages = runnerPages({ "/docs/sysexts": `${pinned}${syncMoving}` });
  await assert.rejects(checkExtensionSources({ readRoute: name => pages.get(name), log: () => {} }), {
    message: /^\/docs\/sysexts Sources must not cite the catalog sync script/,
  });
  const shorter = await checkExtensionSources({ routes: extensionCatalogRoutes.slice(0, 1), readRoute: name => pages.get(name), log: () => {} });
  assert.equal(shorter, 1);
});

test("the runner requires the sync pin on the index", async () => {
  const pages = runnerPages({ "/docs/sysexts": pinned });
  await assert.rejects(checkExtensionSources({ readRoute: name => pages.get(name), log: () => {} }), {
    message: /^\/docs\/sysexts Sources must cite the catalog sync script scripts\/sync-extensions\.mjs at an https github\.com/,
  });
});
