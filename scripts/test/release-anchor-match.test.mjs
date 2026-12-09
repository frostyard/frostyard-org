import assert from "node:assert/strict";
import { test } from "node:test";

import { countAnchorHref, hasAnchorHref } from "../lib/release-page-checks.mjs";

// hasAnchorHref is a presence test for one rendered anchor, so these cases pin
// which markup counts as that anchor: the href value stays a literal string,
// the value must end at whitespace or ">", and a data-href attribute or the URL
// as plain text is no anchor.
const href = "https://frostyard.github.io/firn/guides/graphical-installer/#kiosk-mode";
const anchor = value => `<p><a class="sl-link" href="${value}">kiosk guide</a></p>`;

test("the escaped href matches only its own literal URL", () => {
  assert.equal(hasAnchorHref(anchor(href), href), true);
  const dotted = href.replace("frostyard.github.io", "frostyardXgithubXio");
  assert.equal(hasAnchorHref(anchor(dotted), href), false);
  assert.ok(anchor(dotted).includes("frostyard.github.io") === false);
});

test("regex characters in the href stay literal", () => {
  const literal = "https://example.org/report.frostyard.org/a+b[c](d)?q=1&x=2#top";
  assert.equal(hasAnchorHref(anchor(literal), literal), true);
  for (const changed of [
    literal.replace("+", "-"),
    literal.replace("[c]", "c"),
    literal.replace("(d)", "d"),
    literal.replace("?q=1", "/q=1"),
    literal.replace("#top", "/top"),
  ]) {
    assert.notEqual(changed, literal);
    assert.equal(hasAnchorHref(anchor(changed), literal), false, changed);
  }
});

test("a data-href decoy is not the anchor", () => {
  const decoy = `<p><a data-href="${href}">kiosk guide</a></p>`;
  assert.ok(decoy.includes(href));
  assert.equal(hasAnchorHref(decoy, href), false);
  const sibling = `<p><a href="/docs/tools/firn/" data-href="${href}">kiosk guide</a></p>`;
  assert.equal(hasAnchorHref(sibling, href), false);
});

test("the URL as plain text is not the anchor", () => {
  assert.equal(hasAnchorHref(`<p>See ${href} for kiosk mode.</p>`, href), false);
});

test("the boolean export reports presence for zero, one and two anchors", () => {
  assert.equal(hasAnchorHref(anchor("/docs/tools/firn/"), href), false);
  assert.equal(hasAnchorHref(anchor(href), href), true);
  assert.equal(hasAnchorHref(`${anchor(href)}${anchor(href)}`, href), true);
});

test("countAnchorHref counts no anchor for a decoy or plain text", () => {
  assert.equal(countAnchorHref(anchor("/docs/tools/firn/"), href), 0);
  assert.equal(countAnchorHref(`<p><a data-href="${href}">kiosk guide</a></p>`, href), 0);
  assert.equal(countAnchorHref(`<p>See ${href} for kiosk mode.</p>`, href), 0);
  assert.equal(countAnchorHref(`<p><a href="/docs/tools/firn/" data-href="${href}">kiosk guide</a></p>`, href), 0);
});

test("countAnchorHref counts one and two exact anchors", () => {
  assert.equal(countAnchorHref(anchor(href), href), 1);
  assert.equal(countAnchorHref(`${anchor(href)}<p><a data-href="${href}">decoy</a></p>`, href), 1);
  assert.equal(countAnchorHref(`${anchor(href)}${anchor(href)}`, href), 2);
});

test("the match ends at the href value, not at a longer path", () => {
  assert.equal(hasAnchorHref(anchor(`${href}/extra`), href), false);
  assert.equal(hasAnchorHref(`<p><a href="${href}" >kiosk guide</a></p>`, href), true);
  assert.equal(hasAnchorHref(`<p><a href="${href}">kiosk guide</a></p>`, href), true);
});
