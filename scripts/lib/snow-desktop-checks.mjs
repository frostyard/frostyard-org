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

// The text of each top-level list item in the section. Only text outside every
// nested list container counts: a nested <li> is its own instruction, so its
// text must not satisfy the outer item's terms.
function topLevelItemTexts(html) {
  const items = [];
  const tag = /<\/?(?:li|ul|ol)\b[^>]*>/gi;
  let listDepth = 0;
  let itemDepth = 0;
  let liDepth = 0;
  let spans = [];
  let spanStart = -1;
  const closeSpan = (end) => {
    if (spanStart >= 0) {
      spans.push(html.slice(spanStart, end));
      spanStart = -1;
    }
  };
  for (const match of html.matchAll(tag)) {
    const token = match[0].toLowerCase();
    const closing = token.startsWith("</");
    const kind = /^<\/?(li|ul|ol)/.exec(token)[1];
    if (kind === "ul" || kind === "ol") {
      if (!closing) {
        if (liDepth > 0 && listDepth === itemDepth) closeSpan(match.index);
        listDepth++;
      } else {
        listDepth--;
        if (liDepth > 0 && listDepth === itemDepth) spanStart = match.index + match[0].length;
      }
    } else if (!closing) {
      if (liDepth === 0) {
        itemDepth = listDepth;
        spans = [];
        spanStart = match.index + match[0].length;
      }
      liDepth++;
    } else {
      liDepth--;
      if (liDepth === 0) {
        closeSpan(match.index);
        items.push(textOf(spans.join(" ")));
      }
    }
  }
  return items;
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

  const matched = new Set();
  for (const { pattern, failure } of CONTROLS) {
    const index = items.findIndex((item, itemIndex) => !matched.has(itemIndex) && pattern.test(item));
    assert(
      index >= 0,
      `${route} Desktop controls must ${failure}, with all of its terms in its own rendered list item.`,
    );
    matched.add(index);
  }

  assert(
    sectionText.includes("built-in GNOME Shell extensions") && sectionText.includes("Updex manages system extensions"),
    `${route} Desktop controls must distinguish built-in GNOME Shell extensions from system extensions that Updex manages.`,
  );

  return section;
}
