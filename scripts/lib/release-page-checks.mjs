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

// hasAnchorHref matches the rendered anchor with this standalone href, not a
// data-href decoy or the URL as text.
export function hasAnchorHref(html, href) {
  return new RegExp(`<a\\b[^>]*\\shref="${escapeRegExp(href)}"(?=[\\s>])`).test(html);
}

// sourcesListHtml returns the rendered Sources list: the <ul> that directly
// follows the Sources heading, through its close. The Starlight heading
// wrapper puts the anchor link and a </div> between the h2 and the list; a
// bare h2 puts nothing. A <ul> that starts after any other markup belongs to
// a later block or section, not to Sources, and a link past the list close is
// not a Sources citation.
function sourcesListHtml(sourcesHtml) {
  const close = sourcesHtml.indexOf("</h2>");
  if (close < 0) return "";
  let rest = sourcesHtml.slice(close + "</h2>".length);
  const anchor = /^<a\b[\s\S]*?<\/a>/.exec(rest);
  if (anchor) rest = rest.slice(anchor[0].length);
  const wrapper = /^\s*<\/div>/.exec(rest);
  if (wrapper) rest = rest.slice(wrapper[0].length);
  const open = /^\s*<ul\b/.exec(rest);
  if (!open) return "";
  rest = rest.slice(open.index + "<ul".length);
  const end = rest.indexOf("</ul>");
  return end < 0 ? rest : rest.slice(0, end);
}

// repogenLinkProblems checks the /docs Repogen links: the guide in its own
// Package repositories section before Sources, and the pinned README in the
// rendered Sources list. A page with a missing or duplicate Sources heading
// throws from splitReleasePage. It returns one message for each failure, and
// nothing when both hold.
export function repogenLinkProblems(html) {
  const { bodyHtml, sourcesHtml } = splitReleasePage("/docs", html);
  const section = sectionHtml(bodyHtml, "package-repositories");
  const sources = sourcesListHtml(sourcesHtml);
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
