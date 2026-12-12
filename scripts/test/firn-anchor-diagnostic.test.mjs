import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { promisify } from "node:util";

import { assertOneAnchor, sectionHtml } from "../lib/release-page-checks.mjs";

// The Firn page renders this kiosk-guide link once, in the body prose. The
// fixtures are trimmed copies of that rendered /docs/tools/firn HTML (the
// dist/client page), not a second implementation of the check: the assertion
// below is the function check-site.mjs uses for its exactly-one Firn anchors.
const run = promisify(execFile);
const root = fileURLToPath(new URL("../..", import.meta.url));
const fixtures = join(root, "scripts/test/fixtures/firn-anchor");
const href = "https://frostyard.github.io/firn/guides/graphical-installer/#kiosk-mode";
const label = "/docs/tools/firn";
const diagnostic = found => `${label} must carry exactly 1 anchor to ${href}; found ${found}.`;
const fixture = name => readFile(join(fixtures, name), "utf8");

// A site check exits 1 when one of its assertions throws, with the message on
// stderr. Each exit-status case runs the production assertion in a Node
// subprocess, so the assertion, its throw and the process exit status are the
// ones check-site uses; only the rendered HTML is a fixture.
const program = `
  import { readFile } from "node:fs/promises";
  import { assertOneAnchor } from ${JSON.stringify(pathToFileURL(join(root, "scripts/lib/release-page-checks.mjs")).href)};
  const [path, href, label] = process.argv.slice(1);
  assertOneAnchor(await readFile(path, "utf8"), href, label);
`;

async function exitStatus(name) {
  const args = ["--input-type=module", "--eval", program, join(fixtures, name), href, label];
  const outcome = promise => promise.then(
    result => ({ code: 0, stdout: result.stdout, stderr: result.stderr }),
    error => ({ code: error.code, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }),
  );
  return outcome(run(process.execPath, args, { cwd: root }));
}

test("the rendered fixture with one exact kiosk anchor exits 0", async () => {
  const { code, stdout, stderr } = await exitStatus("one-anchor.html");
  assert.equal(code, 0, stderr || stdout);
});

test("the rendered fixture with no exact kiosk anchor exits 1 with found 0.", async () => {
  const { code, stderr } = await exitStatus("zero-anchor.html");
  assert.equal(code, 1);
  assert.ok(stderr.includes(diagnostic(0)), stderr);
});

test("the rendered fixture with two exact kiosk anchors exits 1 with found 2.", async () => {
  const { code, stderr } = await exitStatus("two-anchors.html");
  assert.equal(code, 1);
  assert.ok(stderr.includes(diagnostic(2)), stderr);
});

// The boundaries below are the matcher's, characterized on the fixture's own
// markup; assertOneAnchor reports each miss with the same Firn diagnostic.
// Case: the tag name and the href attribute are lowercase, and the href value
// compares case-sensitively, so an uppercase spelling is a different string.
test("case is a boundary: an uppercase tag, attribute or href is not the anchor", async () => {
  const page = await fixture("one-anchor.html");
  for (const changed of [
    page.replace(`<a href="${href}">`, `<A href="${href}">`),
    page.replace(`href="${href}"`, `HREF="${href}"`),
    page.replace(`href="${href}"`, `href="${href.replace("graphical-installer", "Graphical-Installer")}"`),
  ]) {
    assert.notEqual(changed, page);
    assert.throws(() => assertOneAnchor(changed, href, label), { message: diagnostic(0) });
  }
});

// Tag spelling: only <a ... href="value"> counts, and the value ends at
// whitespace or ">". A decoy attribute, a single-quoted or unquoted value, a
// longer path and the URL as plain text are outside the boundary; trailing
// attributes after the quoted value stay inside it.
test("tag spelling is a boundary: only a double-quoted standalone href counts", async () => {
  const page = await fixture("one-anchor.html");
  const anchor = `<a href="${href}">Kiosk mode</a>`;
  assert.ok(page.includes(anchor));
  for (const changed of [
    page.replace(anchor, `<a data-href="${href}">Kiosk mode</a>`),
    page.replace(anchor, `<a href='${href}'>Kiosk mode</a>`),
    page.replace(anchor, `<a href=${href}>Kiosk mode</a>`),
    page.replace(anchor, `<a href="${href}/extra">Kiosk mode</a>`),
    page.replace(anchor, `See ${href} for the controls.`),
  ]) {
    assert.notEqual(changed, page);
    assert.throws(() => assertOneAnchor(changed, href, label), { message: diagnostic(0) });
  }
  const trailingAttribute = page.replace(anchor, `<a href="${href}" target="_blank">Kiosk mode</a>`);
  assert.notEqual(trailingAttribute, page);
  assert.doesNotThrow(() => assertOneAnchor(trailingAttribute, href, label));
});

// Section scope: sectionHtml returns one h2's body up to the next h2, so the
// scope of assertOneAnchor is the fragment it is given, not the page it came
// from. The same page passes as a whole; its Sources slice cites the kiosk
// guide through github.com anchors, not this frostyard.github.io anchor, so a
// Sources-scoped assertion, like check-site's exactly-one Firn anchors, finds 0.
test("section scope is the fragment passed, from one h2 to the next", async () => {
  const page = await fixture("one-anchor.html");
  assert.doesNotThrow(() => assertOneAnchor(page, href, label));
  const sources = sectionHtml(page, "sources");
  assert.ok(sources.includes("site/content/guides/graphical-installer.md#kiosk-mode"));
  assert.throws(() => assertOneAnchor(sources, href, label), { message: diagnostic(0) });
});
