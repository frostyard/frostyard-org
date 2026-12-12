import { textOf } from "./site-files.mjs";

// Match the rendered Starlight Sources heading marker, not a link to it.
export function splitReleasePage(route, html) {
  const parts = html.split(/<h2 id="sources"(?=[\s>])/);
  if (parts.length !== 2) {
    throw new Error(`${route} must render exactly one Sources boundary (<h2 id="sources"); found ${parts.length - 1}.`);
  }
  const [bodyHtml, sourcesHtml] = parts;
  return { bodyHtml, sourcesHtml };
}

const repogenGuideHref = "https://frostyard.github.io/repogen/";
const repogenReadmeHref = "https://github.com/frostyard/repogen/blob/c3c9f63c0f9b04106cfdb84318f5ec935566ab89/README.md";

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// sectionHtml returns the body of the h2 whose id is id, from after its
// opening tag to the next h2 or the end. "" when the section is absent.
export function sectionHtml(html, id) {
  const opening = new RegExp(`<h2 id="${id}"[^>]*>`).exec(html);
  if (!opening) return "";
  const rest = html.slice(opening.index + opening[0].length);
  const next = rest.search(/<h2\b/);
  return next < 0 ? rest : rest.slice(0, next);
}

// anchorHrefMatcher finds the rendered anchor with this standalone href. The
// href is escaped, so regex characters stay literal, and its value ends at
// whitespace or ">": a data-href decoy and the URL as text miss.
function anchorHrefMatcher(href) {
  return new RegExp(String.raw`<a\b[^>]*\shref="${escapeRegExp(href)}"(?=[\s>])`, "g");
}

// hasAnchorHref matches the rendered anchor with this standalone href, not a
// data-href decoy or the URL as text.
export function hasAnchorHref(html, href) {
  return anchorHrefMatcher(href).test(html);
}

// countAnchorHref counts those anchors, for a caller that requires exactly one.
export function countAnchorHref(html, href) {
  return html.match(anchorHrefMatcher(href))?.length ?? 0;
}

// The Firn guide cites its current release above the single Historical sources
// heading and the v0.13.0 introduction, which added kiosk mode, below it. The
// tag is exported so check-site reads the same pin for the guide sentence.
export const firnGuide = {
  repo: "https://github.com/frostyard/firn",
  tag: "v0.13.1",
  commit: "d0a7f07ea20596a1e69b1609a5078cc65907866a",
  kioskTag: "v0.13.0",
  kioskCommit: "92baf6ec4c72d68811575b685c82a62443c06803",
  currentSources: [
    "cmd/firn/install.go#L49-L148",
    "cmd/firn/root.go#L81-L87",
    "internal/recipe/validate.go#L15-L24",
    "internal/recipe/validate.go#L97-L121",
    "internal/tui/wizard_pages.go#L546-L570",
  ],
  historicalSources: [
    "site/content/guides/graphical-installer.md#kiosk-mode",
    "gui/cmd/firn-gui/main.go#L50",
    "gui/internal/installer/app.go#L262-L297",
    "gui/internal/installer/installpage.go#L216-L275",
  ],
};

// assertOneAnchor is the production exactly-one gate for one rendered anchor:
// it counts the anchors countAnchorHref accepts and, for any count other than
// 1, throws with the label, the href and the count. Its scope is the html
// fragment it is given, not the page it came from: assertFirnSources passes
// the current and historical halves it splits out of the Sources slice, and
// check-site hands that gate the whole rendered page.
//
// The boundaries are the matcher's, unchanged: the attribute name is the
// lowercase href, its double-quoted value compares case-sensitively, and the
// value ends at whitespace or ">". The tag name is not the exact string "a":
// the matcher requires <a followed by a word boundary, so <a-widget href="...">
// is an anchor too, while <abbr ...> is not. An uppercase tag or attribute, a
// single-quoted or unquoted value, a data-href decoy, the URL as plain text or
// a longer path is not an anchor.
export function assertOneAnchor(html, href, label) {
  const found = countAnchorHref(html, href);
  if (found !== 1) throw new Error(`${label} must carry exactly 1 anchor to ${href}; found ${found}.`);
}

// assertFirnSources is the production gate for the Firn guide's Sources
// citations, including the exactly-one check on the historical kiosk-guide blob
// link. It splits the rendered page at its single Sources heading, then at the
// single Historical sources heading, so each exactly-one check is scoped to the
// slice it is given: a citation above the Historical sources heading is not
// counted for the historical one, and the current and historical halves may not
// carry each other's release, commit or source citations. The historical half
// is a tail of the page input, so a later h2 does not end it: a citation after
// a subsequent heading still counts toward the historical one.
export function assertFirnSources(route, html) {
  const { sourcesHtml } = splitReleasePage(route, html);
  const parts = sourcesHtml.split(/<h3 id="historical-sources"(?=[\s>])/);
  if (parts.length !== 2) throw new Error(`${route} Sources must render exactly 1 "historical-sources" heading; found ${parts.length - 1}.`);
  const [current, historical] = parts;
  assertOneAnchor(current, `${firnGuide.repo}/releases/tag/${firnGuide.tag}`, `${route} current Sources`);
  assertOneAnchor(current, `${firnGuide.repo}/tree/${firnGuide.commit}`, `${route} current Sources`);
  for (const source of firnGuide.currentSources) {
    assertOneAnchor(current, `${firnGuide.repo}/blob/${firnGuide.commit}/${source}`, `${route} current Sources`);
  }
  if (current.includes(firnGuide.kioskCommit) || current.includes(`releases/tag/${firnGuide.kioskTag}`)) {
    throw new Error(`${route} current Sources must not carry the v0.13.0 release, commit or kiosk citations.`);
  }
  assertOneAnchor(historical, `${firnGuide.repo}/releases/tag/${firnGuide.kioskTag}`, `${route} historical Sources`);
  assertOneAnchor(historical, `${firnGuide.repo}/tree/${firnGuide.kioskCommit}`, `${route} historical Sources`);
  for (const source of firnGuide.historicalSources) {
    assertOneAnchor(historical, `${firnGuide.repo}/blob/${firnGuide.kioskCommit}/${source}`, `${route} historical Sources`);
  }
  if (historical.includes(firnGuide.commit) || historical.includes(`releases/tag/${firnGuide.tag}`)) {
    throw new Error(`${route} historical Sources must not carry the v0.13.1 release, commit or source citations.`);
  }
}

// repogenLinkProblems checks the /docs Repogen links: the guide in its own
// Package repositories section, and the pinned README in Sources. It returns
// one message for each failure, and nothing when both hold.
export function repogenLinkProblems(html) {
  const { sourcesHtml } = splitReleasePage("/docs", html);
  const section = sectionHtml(html, "package-repositories");
  const sources = sectionHtml(`<h2 id="sources"${sourcesHtml}`, "sources");
  const problems = [];
  if (!section) {
    problems.push('must render the "package-repositories" section');
  } else if (!hasAnchorHref(section, repogenGuideHref)) {
    problems.push("must link the Repogen guide from the Package repositories section");
  }
  if (!hasAnchorHref(sources, repogenReadmeHref)) {
    problems.push("Sources must cite the pinned Repogen README");
  }
  return problems.map(problem => `/docs ${problem}.`);
}

export function assertCurrentUpdexRelease(route, html, selected) {
  const matches = [...textOf(html).matchAll(/\bCurrent Updex release\b/g)];
  if (matches.length !== (selected ? 1 : 0)) {
    throw new Error(`${route} must render ${selected ? "exactly one" : "no"} current Updex release label.`);
  }
  if (!selected) return;
  const { release, commit } = selected;
  const tag = escapeRegExp(release.tag);
  const url = escapeRegExp(release.url);
  const tree = `https://github.com/frostyard/updex/tree/${commit}`;
  const label = new RegExp(`Current Updex release\\s+<a\\b[^>]*\\shref="${url}"[^>]*>${tag}</a>\\s+\\((?:source commit\\s+)?<a\\b[^>]*\\shref="${escapeRegExp(tree)}"[^>]*>(?:source commit\\s+)?(?:<code>)?${commit}(?:</code>)?</a>\\)\\.`);
  if (!label.test(html)) {
    throw new Error(`${route} current Updex release label must link ${release.tag} and immutable commit ${commit} from the build manifest.`);
  }
}
