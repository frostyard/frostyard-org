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

// hasAnchorHref matches the rendered anchor with this standalone href, not a
// data-href decoy or the URL as text.
export function hasAnchorHref(html, href) {
  return new RegExp(`<a\\b[^>]*\\shref="${escapeRegExp(href)}"(?=[\\s>])`).test(html);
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

const clixRoute = "/docs/tools/clix";
const clixUpgradeId = "add-or-upgrade-the-go-module";
// The whole shell block, with an exact command boundary: the v0.5.2 command
// followed by the terminal's command separator, then go list.
const clixInstallCommand = "go get github.com/frostyard/clix@v0.5.2\u007fgo list -m github.com/frostyard/clix";
const clixCurrentInstall = "go get github.com/frostyard/clix@v0.5.2";
const clixApiHref = "https://pkg.go.dev/github.com/frostyard/clix@v0.5.2";

// clixInstallCommands returns every clix module install command rendered on
// the page, one entry per command: the data-code value of each rendered
// command block, split at shell command separators, with comments dropped and
// whitespace folded, keeping the go get and go install commands whose first
// package argument is the clix root package or one of its subpaths. Other
// clix commands (go list), unrelated packages and prose never match.
function clixInstallCommands(html) {
  const commands = [];
  for (const block of html.match(/data-code="[^"]*"/g) ?? []) {
    for (const part of block.slice('data-code="'.length, -1).split(/[\u007f;\n|]+|&&/)) {
      const command = part.replace(/(?:^|\s)#.*$/g, "").replace(/\s+/g, " ").trim();
      if (/^go\s+(?:get|install)(?:\s+-\S+)*\s+github\.com\/frostyard\/clix(?:\/[^\s@]*)?(?:@[^\s]*)?(?:\s|$)/.test(command)) {
        commands.push(command);
      }
    }
  }
  return commands;
}

// clixUpgradeProblems checks the rendered clix guide: the v0.5.2 install
// command, the expected go list output and the API link must sit in the
// upgrade section itself, ending at its next h2 or Sources, and the whole
// page must render exactly one clix module install command, so a second
// stale command cannot pass beside the correct one, hidden behind flags,
// go install, a clix subpath, repeated whitespace, extra commands in one
// block, or a place after Sources. Version mentions in prose, comments and
// non-install clix commands stay legal. It returns one message for each
// failure, and nothing when all checks hold.
export function clixUpgradeProblems(html) {
  const { bodyHtml } = splitReleasePage(clixRoute, html);
  const upgrade = sectionHtml(bodyHtml, clixUpgradeId);
  if (!upgrade) {
    return [`${clixRoute} must render the "${clixUpgradeId}" section before Sources.`];
  }
  const problems = [];
  if (!upgrade.includes(`data-code="${clixInstallCommand}"`)) {
    problems.push(`${clixRoute} must give exactly the v0.5.2 module install and upgrade commands.`);
  }
  if (!/Check that go list shows github\.com\/frostyard\/clix v0\.5\.2 \./.test(textOf(upgrade))) {
    problems.push(`${clixRoute} must state exactly the go list module version v0.5.2.`);
  }
  if (!upgrade.includes(`href="${clixApiHref}"`)) {
    problems.push(`${clixRoute} must link exactly the v0.5.2 API reference from the upgrade section.`);
  }
  const installs = clixInstallCommands(html);
  if (installs.length !== 1 || installs[0] !== clixCurrentInstall) {
    problems.push(`${clixRoute} must render exactly 1 clix module install command on the page, the v0.5.2 go get; found ${installs.length ? installs.join(" | ") : "none"}.`);
  }
  return problems;
}
