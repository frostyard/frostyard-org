import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { promisify } from "node:util";

import { assertFirnSources } from "../lib/release-page-checks.mjs";

// The rendered /docs/tools/firn page cites the pinned kiosk-guide source once,
// under its single Historical sources heading. assertFirnSources is the
// production gate for that page: check-site.mjs calls it with the built page,
// and the fixtures here are trimmed copies of that rendered page, so the
// assertion, its scope and its throw are the production ones rather than a
// copy. Each exit-status case runs assertFirnSources in a Node subprocess, so
// the process exit status is the one a site check reports.
const run = promisify(execFile);
const root = fileURLToPath(new URL("../..", import.meta.url));
const fixtures = join(root, "scripts/test/fixtures/firn-anchor");
const route = "/docs/tools/firn";
const kioskHref = "https://github.com/frostyard/firn/blob/92baf6ec4c72d68811575b685c82a62443c06803/site/content/guides/graphical-installer.md#kiosk-mode";
const kioskAnchor = `<a href="${kioskHref}"><code dir="auto">site/content/guides/graphical-installer.md</code></a>`;
const diagnostic = found => `${route} historical Sources must carry exactly 1 anchor to ${kioskHref}; found ${found}.`;
const fixture = name => readFile(join(fixtures, name), "utf8");

const program = `
  import { readFile } from "node:fs/promises";
  import { assertFirnSources } from ${JSON.stringify(pathToFileURL(join(root, "scripts/lib/release-page-checks.mjs")).href)};
  const [path, route] = process.argv.slice(1);
  assertFirnSources(route, await readFile(path, "utf8"));
`;

async function exitStatus(name) {
  const args = ["--input-type=module", "--eval", program, join(fixtures, name), route];
  const outcome = promise => promise.then(
    result => ({ code: 0, stdout: result.stdout, stderr: result.stderr }),
    error => ({ code: error.code, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }),
  );
  return outcome(run(process.execPath, args, { cwd: root }));
}

test("the rendered fixture with one exact kiosk-guide anchor exits 0", async () => {
  const { code, stdout, stderr } = await exitStatus("one-anchor.html");
  assert.equal(code, 0, stderr || stdout);
});

test("the rendered fixture with no exact kiosk-guide anchor exits 1 with found 0.", async () => {
  const { code, stderr } = await exitStatus("zero-anchor.html");
  assert.equal(code, 1);
  assert.ok(stderr.includes(diagnostic(0)), stderr);
});

test("the rendered fixture with two exact kiosk-guide anchors exits 1 with found 2.", async () => {
  const { code, stderr } = await exitStatus("two-anchors.html");
  assert.equal(code, 1);
  assert.ok(stderr.includes("historical Sources"), stderr);
  assert.ok(stderr.includes(diagnostic(2)), stderr);
});

// The boundaries below are the matcher's, characterized on the fixture's own
// markup. The historical kiosk-guide check reports each miss with the same
// Firn diagnostic.

// Case: the tag name and the href attribute are lowercase, and the href value
// compares case-sensitively, so an uppercase spelling is a different string.
test("case is a boundary: an uppercase tag, attribute or href is not the anchor", async () => {
  const page = await fixture("one-anchor.html");
  for (const changed of [
    page.replace(kioskAnchor, `<A href="${kioskHref}"><code dir="auto">site/content/guides/graphical-installer.md</code></A>`),
    page.replace(`href="${kioskHref}"`, `HREF="${kioskHref}"`),
    page.replace(`href="${kioskHref}"`, `href="${kioskHref.replace("/site/content/", "/Site/content/")}"`),
  ]) {
    assert.notEqual(changed, page);
    assert.throws(() => assertFirnSources(route, changed), { message: diagnostic(0) });
  }
});

// Tag spelling: only <a ... href="value"> counts, and the value ends at
// whitespace or ">". A decoy attribute, a single-quoted or unquoted value, a
// longer path and the URL as plain text are outside the boundary; a trailing
// attribute after the quoted value stays inside it.
test("tag spelling is a boundary: only a double-quoted standalone href counts", async () => {
  const page = await fixture("one-anchor.html");
  const label = `<code dir="auto">site/content/guides/graphical-installer.md</code>`;
  assert.ok(page.includes(kioskAnchor));
  for (const changed of [
    page.replace(kioskAnchor, `<a data-href="${kioskHref}">${label}</a>`),
    page.replace(kioskAnchor, `<a href='${kioskHref}'>${label}</a>`),
    page.replace(kioskAnchor, `<a href=${kioskHref}>${label}</a>`),
    page.replace(kioskAnchor, `<a href="${kioskHref}/extra">${label}</a>`),
    page.replace(kioskAnchor, `See ${kioskHref} for the controls.`),
  ]) {
    assert.notEqual(changed, page);
    assert.throws(() => assertFirnSources(route, changed), { message: diagnostic(0) });
  }
  const trailingAttribute = page.replace(kioskAnchor, `<a href="${kioskHref}" target="_blank">${label}</a>`);
  assert.notEqual(trailingAttribute, page);
  assert.doesNotThrow(() => assertFirnSources(route, trailingAttribute));
});

// Section scope: the exactly-one check is scoped to the Historical sources
// fragment, which runs from its <h3 id="historical-sources"> heading to the
// next h2. A copy of the same anchor in the body prose, above Sources, is not
// counted; a copy above the Historical sources heading is rejected by the
// current-Sources exclusion instead of counting toward the historical one.
test("section scope is the Historical sources fragment, not the page", async () => {
  const page = await fixture("one-anchor.html");
  const label = "site/content/guides/graphical-installer.md#kiosk-mode";
  const bodyCopy = page
    .replace(kioskAnchor, label)
    .replace('<div class="sl-heading-wrapper level-h2">', `<p>The guide source is ${kioskAnchor}.</p>\n<div class="sl-heading-wrapper level-h2">`);
  assert.notEqual(bodyCopy, page);
  assert.throws(() => assertFirnSources(route, bodyCopy), { message: diagnostic(0) });

  const inScopeAndBody = page.replace('<div class="sl-heading-wrapper level-h2">', `<p>See ${kioskAnchor} for the controls.</p>\n<div class="sl-heading-wrapper level-h2">`);
  assert.notEqual(inScopeAndBody, page);
  assert.doesNotThrow(() => assertFirnSources(route, inScopeAndBody));

  const currentSourcesCopy = page.replace('<div class="sl-heading-wrapper level-h3">', `<p>The guide source is ${kioskAnchor}.</p>\n<div class="sl-heading-wrapper level-h3">`);
  assert.notEqual(currentSourcesCopy, page);
  assert.throws(() => assertFirnSources(route, currentSourcesCopy), {
    message: `${route} current Sources must not carry the v0.13.0 release, commit or kiosk citations.`,
  });
});
