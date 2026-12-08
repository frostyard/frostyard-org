import { sectionHtml } from "./release-page-checks.mjs";

const catalogSnapshotPath = "src/data/extensions.json";
const syncScriptPath = "scripts/sync-extensions.mjs";
const siteOwner = "frostyard";
const siteRepo = "frostyard-org";
const commitPattern = /^[0-9a-f]{40}$/;
const anchorPattern = /<a\b[^>]*\shref="([^"]*)"(?=[\s>])/g;

// Every site-owned page whose Sources cite the catalog snapshot, by route.
// /docs and the three already-pinned guides were pinned before this change;
// they stay in the list so the citation cannot drift back to a moving ref.
export const extensionCatalogRoutes = [
  "/docs",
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

// Every anchor href on the page, so a data-href decoy or a URL as text does
// not count as a citation.
function anchorHrefs(html) {
  const hrefs = [];
  for (const match of html.matchAll(anchorPattern)) hrefs.push(match[1]);
  return hrefs;
}

function decode(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

// A .git suffix names the same repository, so it must not hide a citation.
function repoName(repo) {
  return repo.toLowerCase().replace(/\.git$/, "");
}

function isSiteRepo(owner, repo) {
  return owner.toLowerCase() === siteOwner && repoName(repo) === siteRepo;
}

// The path must end with the exact target; the ref is everything before it,
// slashes included, so refs/heads/main cannot hide as a path.
function refBeforeTarget(pathname, target) {
  const suffix = `/${target}`;
  if (!pathname.endsWith(suffix)) return null;
  return pathname.slice(0, -suffix.length) || null;
}

// parseCitation reads one href as a citation of target in this repository.
// Host and repository identity compare case-insensitively; the scheme, the
// host form, the GitHub form and the ref decide whether it is canonical.
// Returns {form, ref, canonical} or null for an unrelated link.
export function parseCitation(href, target) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;

  const rawHost = url.hostname.toLowerCase();
  const host = rawHost.replace(/\.$/, "");
  const bareHost = host.startsWith("www.") ? host.slice(4) : host;
  const segments = url.pathname.split("/").filter(Boolean).map(decode);
  // Only an exact https github.com blob link at a full commit is evidence.
  const canonical = (owner, repo, form, ref) => url.protocol === "https:"
    && rawHost === "github.com"
    && owner.toLowerCase() === siteOwner
    && repo.toLowerCase() === siteRepo
    && form === "blob"
    && commitPattern.test(ref);

  if (bareHost === "github.com") {
    if (segments.length < 4) return null;
    const [owner, repo, form] = segments;
    if (!isSiteRepo(owner, repo)) return null;
    // Any view name (blob, edit, commits, unknown) is a citation of the exact
    // file; the view decides whether it is the canonical evidence.
    const ref = refBeforeTarget(segments.slice(3).join("/"), target);
    if (!ref) return null;
    return { form, ref, canonical: canonical(owner, repo, form, ref) };
  }

  if (bareHost === "raw.githubusercontent.com") {
    if (segments.length < 5) return null;
    const [owner, repo] = segments;
    if (!isSiteRepo(owner, repo)) return null;
    const ref = refBeforeTarget(segments.slice(2).join("/"), target);
    if (!ref) return null;
    return { form: "raw", ref, canonical: false };
  }

  if (bareHost === "api.github.com") {
    const match = /^\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/.exec(url.pathname);
    if (!match || !isSiteRepo(decode(match[1]), decode(match[2]))) return null;
    if (decode(match[3]) !== target) return null;
    // A missing ref asks for the default branch, so it is a moving citation.
    const ref = url.searchParams.get("ref");
    return { form: "api contents", ref, missingRef: !ref, canonical: false };
  }

  return null;
}

function citationText(citation) {
  return citation.missingRef ? "no ref" : `the ref "${citation.ref}"`;
}

function problem(route, label, path, citation) {
  return `${route} Sources must not cite the ${label} ${path} through ${citationText(citation)} (${citation.form}); cite an https github.com /blob/<40 lowercase hex>/ link.`;
}

function missing(route, label, path) {
  return `${route} Sources must cite the ${label} ${path} at an https github.com /blob/<40 lowercase hex>/ link.`;
}

// extensionSourceProblems checks one rendered page. It returns one message for
// each failure and nothing when the Sources evidence is canonical. The body is
// ignored: a pinned link there is not evidence. Any recognized non-canonical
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
      const citation = parseCitation(href, path);
      if (!citation) continue;
      if (citation.canonical) {
        pinned = true;
        continue;
      }
      problems.push(problem(route, label, path, citation));
    }
    if (required && !pinned) problems.push(missing(route, label, path));
  }

  return problems;
}

// checkExtensionSources runs the Sources check for every route and prints how
// many it checked. A late route failure still stops the run; the line is
// printed only when every route passed.
export async function checkExtensionSources({ routes = extensionCatalogRoutes, readRoute, log = console.log } = {}) {
  let checked = 0;
  for (const route of routes) {
    const problems = extensionSourceProblems(route, await readRoute(route), { requiresSync: route === "/docs/sysexts" });
    if (problems.length) throw new Error(problems.join(" "));
    checked += 1;
  }
  log(`Checked ${checked} extension Sources routes`);
  return checked;
}
