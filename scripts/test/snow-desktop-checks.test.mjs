import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { checkSnowDesktopControls, desktopControlsSection } from "../lib/snow-desktop-checks.mjs";
import { textOf } from "../lib/site-files.mjs";

const ROUTE = "/docs/images/snow";

const HOT_EDGE_ITEM = `<li><strong>Hot Edge:</strong> Move the pointer against the bottom edge of the screen to
open the Activities overview. Or press <code dir="auto">Super</code> (often the Windows-logo key).</li>`;

const LOGO_MENU_ITEM = `<li><strong>Logo Menu:</strong> Click the logo at the left end of the top bar and choose
<code dir="auto">System Monitor</code> to open GNOME System Monitor. Logo Menu hides the top
bar’s Activities button by default.</li>`;

// A page with the headings around the Desktop controls section, so the checks
// exercise the same shape as the built Snow page.
function page({ hotEdge = HOT_EDGE_ITEM, logoMenu = LOGO_MENU_ITEM, extra = "" } = {}) {
  return `<!doctype html><html><body><main>
<h2 id="first-boot">First boot</h2>
<p>Sign in for the first time.</p>
<h2 id="desktop-controls">Desktop controls</h2>
<p>On Snow’s Debian Trixie image with GNOME 48, the top-left hot corner is off
by default.</p>
<ul>
${hotEdge}
${logoMenu}
</ul>
<p>Hot Edge and Logo Menu are built-in GNOME Shell extensions. They need no
separate install. Updex manages <a href="/docs/sysexts/">system extensions</a>, not GNOME
Shell extensions.</p>
${extra}
<h2 id="updates-and-rollback">Updates and rollback</h2>
<p>Updates are automatic.</p>
</main></body></html>`;
}

// The matchers of frostyard-org#168, which read the whole section. They are
// kept here to show that each fixture still satisfies the former check.
const FORMER_HOT_EDGE = /\bHot Edge\b.*\bbottom edge\b.*\bActivities overview\b.*\bSuper\b/i;
const FORMER_LOGO_MENU = /\bLogo Menu\b.*\blogo\b.*\btop bar\b.*\bSystem Monitor\b.*\bGNOME System Monitor\b/i;

test("the Snow Desktop controls check accepts the current markup", () => {
  const html = page();

  assert.doesNotThrow(() => checkSnowDesktopControls(ROUTE, html));
  assert.match(textOf(desktopControlsSection(ROUTE, html)), FORMER_HOT_EDGE);
  assert.match(textOf(desktopControlsSection(ROUTE, html)), FORMER_LOGO_MENU);
});

test("a nested list item cannot supply an outer item's terms", () => {
  // The Super step is a nested item. The former per-item matcher read the
  // nested text as part of the outer item, so it accepted this markup.
  const hotEdge = `<li><strong>Hot Edge:</strong> Move the pointer against the bottom edge of the screen to
open the Activities overview.<ul><li>Or press <code dir="auto">Super</code>.</li></ul></li>`;
  const html = page({ hotEdge });

  assert.throws(
    () => checkSnowDesktopControls(ROUTE, html),
    /Desktop controls must explain Hot Edge at the bottom edge and Super as ways to open the Activities overview, with all of its terms in one rendered list item\./,
  );
});

test("a multi-depth nested list item cannot supply an outer item's terms", () => {
  // Super sits in a sibling of a doubly nested item. A lazy nested-list strip
  // would match the outer <ul> to the inner </ul> and leave Super behind.
  const hotEdge = `<li><strong>Hot Edge:</strong> Move the pointer against the bottom edge of the screen to
open the Activities overview.<ul><li>Nested<ul><li>Deeper</li></ul></li><li>Or press <code dir="auto">Super</code>.</li></ul></li>`;
  const html = page({ hotEdge });

  assert.throws(
    () => checkSnowDesktopControls(ROUTE, html),
    /Desktop controls must explain Hot Edge at the bottom edge and Super as ways to open the Activities overview, with all of its terms in one rendered list item\./,
  );
});

test("moving the Hot Edge terms out of its list item fails while the section still has them", () => {
  // The Super step moves to the paragraph after the list. The old section-wide
  // matcher still accepts it, because the terms stay in the same section.
  const hotEdge = `<li><strong>Hot Edge:</strong> Move the pointer against the bottom edge of the screen to
open the Activities overview.</li>`;
  const extra = `<p>Press <code dir="auto">Super</code> (often the Windows-logo key) to open the Activities overview.</p>`;
  const html = page({ hotEdge, extra });

  assert.match(textOf(desktopControlsSection(ROUTE, html)), FORMER_HOT_EDGE);
  assert.throws(
    () => checkSnowDesktopControls(ROUTE, html),
    /Desktop controls must explain Hot Edge at the bottom edge and Super as ways to open the Activities overview, with all of its terms in one rendered list item\./,
  );
});

test("moving the Logo Menu terms out of its list item fails while the section still has them", () => {
  // The System Monitor step moves to a neighboring list item. The old
  // section-wide matcher still accepts it, because the terms stay in the same
  // section.
  const logoMenu = `<li><strong>Logo Menu:</strong> Click the logo at the left end of the top bar to open
the menu.</li>
<li>Choose <code dir="auto">System Monitor</code> to open GNOME System Monitor.</li>`;
  const html = page({ logoMenu });

  assert.match(textOf(desktopControlsSection(ROUTE, html)), FORMER_LOGO_MENU);
  assert.throws(
    () => checkSnowDesktopControls(ROUTE, html),
    /Desktop controls must explain how to open GNOME System Monitor from the top bar logo, with all of its terms in one rendered list item\./,
  );
});

test("check-site runs the Snow Desktop controls check", async () => {
  const source = await readFile(new URL("../check-site.mjs", import.meta.url), "utf8");

  assert.ok(source.includes('from "./lib/snow-desktop-checks.mjs"'));
  assert.match(source, /checkSnowDesktopControls\(\s*"\/docs\/images\/snow"\s*,\s*snow\s*\)/);
});
