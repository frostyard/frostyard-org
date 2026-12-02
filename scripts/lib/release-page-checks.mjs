// Match the rendered Starlight Sources heading marker, not a link to it.
export function splitReleasePage(route, html) {
  const parts = html.split(/<h2 id="sources"(?=[\s>])/);
  if (parts.length !== 2) {
    throw new Error(`${route} must render exactly one Sources boundary (<h2 id="sources"); found ${parts.length - 1}.`);
  }
  const [bodyHtml, sourcesHtml] = parts;
  return { bodyHtml, sourcesHtml };
}

export const repogenGuideHref = "https://frostyard.github.io/repogen/";
export const repogenReadmeHref = "https://github.com/frostyard/repogen/blob/c3c9f63c0f9b04106cfdb84318f5ec935566ab89/README.md";

// sectionHtml returns the body of the h2 whose id is id, from after its
// opening tag to the next h2 or the end. "" when the section is absent.
export function sectionHtml(html, id) {
  const opening = new RegExp(`<h2 id="${id}"[^>]*>`).exec(html);
  if (!opening) return "";
  const rest = html.slice(opening.index + opening[0].length);
  const next = rest.search(/<h2\b/);
  return next < 0 ? rest : rest.slice(0, next);
}

// repogenLinkProblems checks the /docs Repogen links: the guide in its own
// Package repositories section, and the pinned README in Sources. It returns
// one message for each failure, and nothing when both hold.
export function repogenLinkProblems(html) {
  const { bodyHtml, sourcesHtml } = splitReleasePage("/docs", html);
  const section = sectionHtml(bodyHtml, "package-repositories");
  const problems = [];
  if (!section) {
    problems.push('must render the "package-repositories" section');
  } else if (!section.includes(`href="${repogenGuideHref}"`)) {
    problems.push("must link the Repogen guide from the Package repositories section");
  }
  if (!sourcesHtml.includes(`href="${repogenReadmeHref}"`)) {
    problems.push("Sources must cite the pinned Repogen README");
  }
  return problems.map(problem => `/docs ${problem}.`);
}
