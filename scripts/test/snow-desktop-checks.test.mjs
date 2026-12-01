import assert from "node:assert/strict";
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

// The whole-section matchers of frostyard-org#168. Only the tests below that
// assert them use them.
const FORMER_HOT_EDGE = /\bHot Edge\b.*\bbottom edge\b.*\bActivities overview\b.*\bSuper\b/i;
const FORMER_LOGO_MENU = /\bLogo Menu\b.*\blogo\b.*\btop bar\b.*\bSystem Monitor\b.*\bGNOME System Monitor\b/i;

test("the Snow Desktop controls check accepts the current markup", () => {
  const html = page();

  assert.doesNotThrow(() => checkSnowDesktopControls(ROUTE, html));
  assert.match(textOf(desktopControlsSection(ROUTE, html)), FORMER_HOT_EDGE);
  assert.match(textOf(desktopControlsSection(ROUTE, html)), FORMER_LOGO_MENU);
});

test("the Snow Desktop controls check accepts either list-item order", () => {
  const html = page({ hotEdge: LOGO_MENU_ITEM, logoMenu: HOT_EDGE_ITEM });

  assert.doesNotThrow(() => checkSnowDesktopControls(ROUTE, html));
});

test("one list item cannot hold both controls", () => {
  // Both controls' ordered terms sit in 1 list item. Each control needs its own
  // list item, so the second one has no unused item left.
  const merged = `<li><strong>Hot Edge:</strong> Move the pointer against the bottom edge of the screen to
open the Activities overview. Or press <code dir="auto">Super</code>.
<strong>Logo Menu:</strong> Click the logo at the left end of the top bar and choose
<code dir="auto">System Monitor</code> to open GNOME System Monitor.</li>`;
  const html = page({ hotEdge: merged, logoMenu: "" });

  assert.throws(
    () => checkSnowDesktopControls(ROUTE, html),
    /Desktop controls must explain how to open GNOME System Monitor from the top bar logo, with all of its terms in its own rendered list item\./,
  );
});

test("a nested list item cannot supply an outer item's terms", () => {
  // Super is a nested list item, so its text is not part of the outer item.
  const hotEdge = `<li><strong>Hot Edge:</strong> Move the pointer against the bottom edge of the screen to
open the Activities overview.<ul><li>Or press <code dir="auto">Super</code>.</li></ul></li>`;
  const html = page({ hotEdge });

  assert.throws(
    () => checkSnowDesktopControls(ROUTE, html),
    /Desktop controls must explain Hot Edge at the bottom edge and Super as ways to open the Activities overview, with all of its terms in its own rendered list item\./,
  );
});

test("a multi-depth nested list item cannot supply an outer item's terms", () => {
  // Super sits in a sibling of a doubly nested item, outside the top-level
  // item's text.
  const hotEdge = `<li><strong>Hot Edge:</strong> Move the pointer against the bottom edge of the screen to
open the Activities overview.<ul><li>Nested<ul><li>Deeper</li></ul></li><li>Or press <code dir="auto">Super</code>.</li></ul></li>`;
  const html = page({ hotEdge });

  assert.throws(
    () => checkSnowDesktopControls(ROUTE, html),
    /Desktop controls must explain Hot Edge at the bottom edge and Super as ways to open the Activities overview, with all of its terms in its own rendered list item\./,
  );
});

test("moving the Hot Edge terms out of its list item fails while the section still has them", () => {
  // The Super step moves to the paragraph after the list. The former
  // section-wide matcher still accepts it, because the terms stay in the same
  // section.
  const hotEdge = `<li><strong>Hot Edge:</strong> Move the pointer against the bottom edge of the screen to
open the Activities overview.</li>`;
  const extra = `<p>Press <code dir="auto">Super</code> (often the Windows-logo key) to open the Activities overview.</p>`;
  const html = page({ hotEdge, extra });

  assert.match(textOf(desktopControlsSection(ROUTE, html)), FORMER_HOT_EDGE);
  assert.throws(
    () => checkSnowDesktopControls(ROUTE, html),
    /Desktop controls must explain Hot Edge at the bottom edge and Super as ways to open the Activities overview, with all of its terms in its own rendered list item\./,
  );
});

test("moving the Logo Menu terms out of its list item fails while the section still has them", () => {
  // The System Monitor step moves to a neighboring list item. The former
  // section-wide matcher still accepts it, because the terms stay in the same
  // section.
  const logoMenu = `<li><strong>Logo Menu:</strong> Click the logo at the left end of the top bar to open
the menu.</li>
<li>Choose <code dir="auto">System Monitor</code> to open GNOME System Monitor.</li>`;
  const html = page({ logoMenu });

  assert.match(textOf(desktopControlsSection(ROUTE, html)), FORMER_LOGO_MENU);
  assert.throws(
    () => checkSnowDesktopControls(ROUTE, html),
    /Desktop controls must explain how to open GNOME System Monitor from the top bar logo, with all of its terms in its own rendered list item\./,
  );
});
