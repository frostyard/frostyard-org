import { sectionHtml } from "./release-page-checks.mjs";

const catalogSnapshotPath = "src/data/extensions.json";
const syncScriptPath = "scripts/sync-extensions.mjs";
const commitPattern = /^[0-9a-f]{40}$/;
const anchorPattern = /<a\b[^>]*\shref="([^"]*)"(?=[\s>])/g;

// Every sysext page whose Sources cite the catalog snapshot, by route. They
// must cite it at a full commit. index.mdx also cites the sync script.
export const extensionCatalogRoutes = [
  "/docs/sysexts",
  "/docs/sysexts/1password-cli",
  "/docs/sysexts/code-server",
  "/docs/sysexts/coder",
  "/docs/sysexts/debdev",
  "/docs/sysexts/dev",
  "/docs/sysexts/docker",
  "/docs/sysexts/himmelblau",
  "/docs/sysexts/incus",
  "/docs/sysexts/k3s",
  "/docs/sysexts/lemonade",
  "/docs/sysexts/lodge",
  "/docs/sysexts/maild",
  "/docs/sysexts/nix",
  "/docs/sysexts/notesd",
  "/docs/sysexts/podman",
  "/docs/sysexts/porterd",
  "/docs/sysexts/sunshine",
  "/docs/sysexts/tailscale",
  "/docs/sysexts/vscode",
];

const siteForms = [
  ["blob", "https://github.com/frostyard/frostyard-org/blob/"],
  ["tree", "https://github.com/frostyard/frostyard-org/tree/"],
  ["raw", "https://raw.githubusercontent.com/frostyard/frostyard-org/"],
];

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Every anchor href on the page, so a data-href decoy or a URL as text does
// not count as a citation.
function anchorHrefs(html) {
  const hrefs = [];
  for (const match of html.matchAll(anchorPattern)) hrefs.push(match[1]);
  return hrefs;
}

// citationRef reads the ref of a link whose path ends with the exact target,
// optionally followed by a fragment or query. Everything between the form
// prefix and that final path is the ref, slashes included, so a branch such as
// refs/heads/main or feature/catalog cannot hide as an unrelated path.
function citationRef(href, target) {
  for (const [form, prefix] of siteForms) {
    const pattern = new RegExp(`^${escapeRegExp(prefix)}(.+)${escapeRegExp(`/${target}`)}(?:[#?].*)?$`);
    const match = pattern.exec(href);
    if (match) return { form, ref: match[1] };
  }
  return null;
}

// extensionSourceProblems checks one rendered page. It returns one message for
// each failure and nothing when the Sources evidence is a full commit. The
// body is ignored: a pinned link there is not evidence. A moving or non-blob
// citation fails even when a canonical pin sits beside it.
export function extensionSourceProblems(route, html, { requiresSync = false } = {}) {
  const sources = sectionHtml(html, "sources");
  if (!sources) return [`${route} must render a Sources section.`];

  const problems = [];
  const citations = [
    { path: catalogSnapshotPath, label: "catalog snapshot", required: true },
    { path: syncScriptPath, label: "catalog sync script", required: requiresSync },
  ];

  for (const { path, label, required } of citations) {
    let pinned = false;
    for (const href of anchorHrefs(sources)) {
      const siteRef = citationRef(href, path);
      if (!siteRef) continue;
      if (siteRef.form === "blob" && commitPattern.test(siteRef.ref)) {
        pinned = true;
        continue;
      }
      problems.push(`${route} Sources must not cite the ${label} ${path} through the ref "${siteRef.ref}" (${siteRef.form}); cite a full 40-character commit in a /blob/ link.`);
    }
    if (required && !pinned) {
      problems.push(`${route} Sources must cite the ${label} ${path} at a canonical github.com /blob/<40 hex>/ link.`);
    }
  }

  return problems;
}
