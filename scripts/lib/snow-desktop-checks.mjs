// Checks for the Snow Desktop controls section, so they can run on a fixture
// instead of a full build.
//
// The section teaches 2 controls, each in its own list item. A check over the
// whole section passes while a term missing from an item is supplied by the
// next paragraph or by another item (frostyard-org#169). Each control's ordered
// terms must therefore match one rendered <li> inside the section, so nearby
// prose and neighboring list items cannot supply them.

import { textOf } from "./site-files.mjs";

// The ordered terms of each control, as the section states them.
const CONTROLS = [
  {
    pattern: /\bHot Edge\b.*\bbottom edge\b.*\bActivities overview\b.*\bSuper\b/i,
    failure: "explain Hot Edge at the bottom edge and Super as ways to open the Activities overview",
  },
  {
    pattern: /\bLogo Menu\b.*\blogo\b.*\btop bar\b.*\bSystem Monitor\b.*\bGNOME System Monitor\b/i,
    failure: "explain how to open GNOME System Monitor from the top bar logo",
  },
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

// The text of each top-level list item in the section, with nested lists
// removed. A nested <li> is its own instruction, so its text must not satisfy
// the outer item's terms.
function topLevelItemTexts(html) {
  const items = [];
  const tag = /<\/?li\b[^>]*>|<\/?(?:ul|ol)\b[^>]*>/gi;
  let depth = 0;
  let start = -1;
  for (const match of html.matchAll(tag)) {
    const name = match[0].toLowerCase();
    if (name.startsWith("<li")) {
      if (depth === 0) start = match.index + match[0].length;
      depth++;
    } else if (name.startsWith("</li")) {
      depth--;
      if (depth === 0 && start >= 0) {
        items.push(textOf(withoutNestedLists(html.slice(start, match.index))));
        start = -1;
      }
    }
  }
  return items;
}

function withoutNestedLists(html) {
  let own = html;
  let previous;
  do {
    previous = own;
    own = own.replace(/<(?:ul|ol)\b[^>]*>[\s\S]*?<\/(?:ul|ol)>/gi, " ");
  } while (own !== previous);
  return own;
}

// The rendered HTML between the desktop-controls H2 and the next H2. It also
// checks that the heading sits between the First boot and Updates and rollback
// headings, as the page orders them.
export function desktopControlsSection(route, html) {
  const headings = [...html.matchAll(/<h2(\s[^>]*)?>[\s\S]*?<\/h2>/g)];
  const indexOf = (id) => headings.findIndex(([, attrs]) => attrs?.match(/\sid="([^"]+)"/)?.[1] === id);
  const firstBoot = indexOf("first-boot");
  const desktopControls = indexOf("desktop-controls");
  const updates = indexOf("updates-and-rollback");
  assert(
    firstBoot >= 0 && firstBoot < desktopControls && desktopControls < updates,
    `${route} must render the desktop-controls H2 between the First boot and Updates and rollback H2s.`,
  );
  const heading = headings[desktopControls];
  return html.slice(heading.index + heading[0].length, headings[desktopControls + 1].index);
}

// Every assertion about the section. The landing link to the section lives in
// the docs landing page check, not here.
export function checkSnowDesktopControls(route, html) {
  const section = desktopControlsSection(route, html);
  const sectionText = textOf(section);
  // Ordinary inline markup (<strong>, <code>, links) is folded into text, so a
  // term counts wherever the item renders it. Nested list items are not part of
  // their outer item.
  const items = topLevelItemTexts(section);

  for (const { pattern, failure } of CONTROLS) {
    assert(
      items.some((item) => pattern.test(item)),
      `${route} Desktop controls must ${failure}, with all of its terms in one rendered list item.`,
    );
  }

  assert(
    sectionText.includes("built-in GNOME Shell extensions") && sectionText.includes("Updex manages system extensions"),
    `${route} Desktop controls must distinguish built-in GNOME Shell extensions from system extensions that Updex manages.`,
  );

  return section;
}
