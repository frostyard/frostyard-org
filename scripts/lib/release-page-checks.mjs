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

// assertOneAnchor is the production exactly-one gate for one rendered anchor:
// it counts the anchors countAnchorHref accepts and, for any count other than
// 1, throws with the label, the href and the count. check-site passes the
// Sources slice it builds with sectionHtml(...), so the scope is the html
// fragment given, not the page it came from.
//
// The boundaries are the matcher's, unchanged: the href value compares
// case-sensitively, its tag name and attribute are the lowercase
// <a ... href="..."> spelling, and the value ends at whitespace or ">". An
// uppercase tag or attribute, a single-quoted or unquoted value, a data-href
// decoy, the URL as plain text or a longer path is not an anchor.
export function assertOneAnchor(html, href, label) {
  const found = countAnchorHref(html, href);
  if (found !== 1) throw new Error(`${label} must carry exactly 1 anchor to ${href}; found ${found}.`);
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
