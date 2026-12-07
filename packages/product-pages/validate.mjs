import { readFile, readdir } from "node:fs/promises";
import { posix, resolve } from "node:path";
import { candidateEntry, pageFile, prefixPattern, readContent, resolveSegments, routeFor, segment, validImage } from "./content.mjs";
import { parsePage } from "./markdown.mjs";
import { diagnostic, rulesVersion } from "./rules.mjs";

const sha = /^[0-9a-f]{40}$/;
const repository = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*$/i;
const remoteSource = /^\/[^/]+\/[^/]+\/(?:blob\/[0-9a-f]{40}\/.+|commit\/[0-9a-f]{40})$/;
const site = new URL("../../", import.meta.url);

async function reservedSections(siteRoot, siteConfig) {
  const roots = new Set(["404", "pagefind"]);
  for (const dir of ["src/pages/", "src/content/docs/", "public/"]) {
    for (const entry of await readdir(new URL(dir, siteRoot), { withFileTypes: true })) {
      roots.add(entry.isDirectory() ? entry.name : entry.name.split(".")[0]);
    }
  }
  for (const path of Object.keys(siteConfig.redirects ?? {})) roots.add(path.split("/")[1]);
  const redirects = await readFile(new URL("public/_redirects", siteRoot), "utf8");
  for (const line of redirects.split("\n")) {
    if (line.startsWith("/")) roots.add(line.split(/[\s/]/)[1]);
  }
  return roots;
}

function targetParts(url) {
  if (/[\x00-\x1f\x7f]/.test(url)) throw new Error("Remove control characters from the link.");
  const [, path, query = "", hash = ""] = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(url);
  return { path, query, hash, fragment: decodeURIComponent(hash.slice(1)) };
}

function externalUrl(url) {
  if (!/^https:\/\//i.test(url) || /[\\\s\u0000-\u001f\u007f]/.test(url)) {
    throw new Error("Use an HTTPS destination without whitespace or a local page path.");
  }
  const target = new URL(url);
  if (target.username || target.password) throw new Error("Remove credentials from the link.");
  return target;
}

async function sourceLink(url, page, { sourceIsFile, repo, commit, directory }) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) {
    const target = externalUrl(url);
    if (target.origin !== "https://github.com" || !remoteSource.test(target.pathname)) {
      throw new Error("Use a GitHub blob or commit link pinned to a full commit SHA.");
    }
    const candidateBlob = `/${repo}/blob/${commit}/`;
    if (target.pathname.toLowerCase().startsWith(candidateBlob.toLowerCase())) {
      const local = resolveSegments("", target.pathname.slice(candidateBlob.length));
      await sourceFile(sourceIsFile, local);
    }
    return target.href;
  }
  const { path, query, hash } = targetParts(url);
  if (!path || path.startsWith("/") || query) {
    throw new Error("Use a repository-relative file path or a GitHub link pinned to a full commit SHA.");
  }
  const local = resolveSegments(`${directory}/${page.dir}`.replace(/\/$/, ""), path);
  await sourceFile(sourceIsFile, local);
  return `https://github.com/${repo}/blob/${commit}/${local.split("/").map(encodeURIComponent).join("/")}${hash}`;
}

async function sourceFile(sourceIsFile, path) {
  if (path.split("/").includes(".git")) throw new Error("Cite a tracked source file outside Git metadata.");
  try {
    if (await sourceIsFile(path)) return;
  } catch (error) {
    if (!error.code) throw error;
  }
  throw new Error(`Source file "${path}" is missing. Link to a regular file in the candidate repository.`);
}

function fromCandidatePath(path, page, context) {
  const { prefix, pages, assets } = context;
  if (path.startsWith("/")) {
    if (path === prefix.slice(0, -1)) return { page: pages.get("") };
    if (path.startsWith(prefix)) {
      const local = resolveSegments("", path.slice(prefix.length));
      return { page: pages.get(local), asset: assets.has(local) && local };
    }
    const publicPath = resolveSegments("", path);
    const trailingSlash = publicPath && path.endsWith("/") ? "/" : "";
    return { publicPath: `/${publicPath}${trailingSlash}` };
  }

  const local = resolveSegments(page.dir, path);
  const target = local.endsWith(".md") ? routeFor(local) : local;
  return { page: pages.get(target), asset: assets.has(local) && local };
}

function pageLink(url, page, image, line, context) {
  if (url.startsWith("//")) throw new Error("Use an explicit HTTPS URL or a path inside the product section.");
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) {
    const target = externalUrl(url);
    if (target.origin === context.siteConfig?.site) {
      url = target.pathname + target.search + target.hash;
    } else if (!image) {
      return target.href;
    } else {
      throw new Error("Put the image file under website/ and use a local image link.");
    }
  }

  const { path, query, hash, fragment } = targetParts(url);
  const target = path ? fromCandidatePath(path, page, context) : { page };
  if (target.asset) return `${context.prefix}_assets/${target.asset}${query}${hash}`;
  if (image) throw new Error(`Image "${path}" is missing. Add a PNG, JPEG or WebP under website/ or fix the path.`);
  if (target.publicPath !== undefined) {
    page.publicLinks.push({ line, path: target.publicPath, fragment });
    return `${target.publicPath.split("/").map(encodeURIComponent).join("/")}${query}${hash}`;
  }
  if (!target.page) throw new Error(`Page "${path}" is missing. Link to a Markdown file or route in the product section.`);
  if (fragment && !target.page.anchors.has(fragment)) {
    throw new Error(`Heading "#${fragment}" is missing in website/${target.page.file}. Use an existing heading anchor.`);
  }
  const route = target.page.route ? `${target.page.route}/` : "";
  return `${context.prefix}${route}${query}${hash}`;
}

function checkReleaseAsset(url, { repo, release }) {
  if (!release || !/^https:\/\//i.test(url)) return;
  const target = new URL(url);
  const [, owner, name, releases, kind, ...parts] = target.pathname.split("/").map(decodeURIComponent);
  if (target.origin !== "https://github.com" || `${owner}/${name}`.toLowerCase() !== repo.toLowerCase() ||
    releases !== "releases") return;
  if (kind === "latest") throw new Error("Link to the selected release tag instead of releases/latest.");
  if (kind === "download" && parts[0] === release.tag &&
    (parts.length !== 2 || !release.assets.includes(parts[1]))) {
    throw new Error(`Use a download published on release ${release.tag}.`);
  }
}

async function validateLinks(page, context, issue) {
  for (const { node, line, image, citation } of page.links) {
    const url = node.url ?? page.definitions.get(node.identifier)?.url;
    const rule = citation ? "source-link" : image ? "asset-link" : "page-link";
    if (url == null) {
      issue(line, rule, "Add a Markdown link destination.");
      continue;
    }
    try {
      const target = citation ? await sourceLink(url, page, context) : pageLink(url, page, image, line, context);
      checkReleaseAsset(target, context);
      if (page.rewrites.has(url) && page.rewrites.get(url) !== target) {
        throw new Error("Give the page link and the source citation distinct destinations.");
      }
      page.rewrites.set(url, target);
    } catch (error) {
      issue(line, rule, error instanceof URIError ? "Use a valid percent escape in the link." : error.message);
    }
  }
}

export async function validate({ candidateRoot, repo, commit, prefix, files, sourceIsFile, release, directory = "website" },
  { siteRoot = site } = {}) {
  const diagnostics = [];
  const report = (...details) => diagnostics.push(diagnostic(...details));
  const result = { rulesVersion, diagnostics };
  if (!files && (typeof candidateRoot !== "string" || !candidateRoot)) report("website", "candidateRoot", "input", "Supply the local candidate repository directory.");
  if (!repository.test(repo)) report("website", "repo", "input", "Supply the GitHub owner and repository name.");
  if (!sha.test(commit)) report("website", "commit", "input", "Supply the candidate's full lowercase commit SHA.");
  const siteConfig = siteRoot && (await import(new URL("astro.config.mjs", siteRoot))).default;
  if (!prefixPattern.test(prefix)) {
    report("website", "prefix", "route", "Assign an absolute URL prefix with lowercase slug segments and a trailing slash.");
  } else if (siteRoot && (await reservedSections(siteRoot, siteConfig)).has(prefix.split("/")[1])) {
    report("website", "prefix", "route-collision", `Choose a section outside the site's existing routes and assets (${prefix}).`);
  }
  if (diagnostics.length) return result;

  const root = files ? undefined : resolve(candidateRoot);
  const content = files ?? await readContent(root, report);
  sourceIsFile ??= async path => (await candidateEntry(root, path)).isFile();
  const pages = new Map();
  const assets = new Map();
  if (!content.has("index.md")) report("website/index.md", "file", "index", "Add the product section's index.md.");

  for (const [file, bytes] of content) {
    const issue = (...details) => report(`${directory}/${file}`, ...details);
    const parts = file.split("/");
    if (!pageFile.test(parts.pop()) || !parts.every(part => segment.test(part))) {
      issue("file", "content-type", "Use lowercase slug names and only Markdown, PNG, JPEG or WebP.");
      continue;
    }
    if (!file.endsWith(".md")) {
      if (!validImage(file, bytes)) {
        issue("file", "asset-type", "Use image bytes that match the file extension.");
        continue;
      }
      assets.set(file, bytes);
      continue;
    }
    const route = routeFor(file);
    const previous = pages.get(route);
    if (previous) {
      issue("file", "route-collision", `Choose a different route. website/${previous.file} also maps to ${prefix}${route}.`);
      continue;
    }
    const page = await parsePage(bytes, issue);
    if (page) {
      const dir = posix.dirname(file);
      pages.set(route, { ...page, file, route, dir: dir === "." ? "" : dir, rewrites: new Map(), publicLinks: [] });
    }
  }
  const context = { sourceIsFile, repo, commit, prefix, pages, assets, release, directory, siteConfig };
  for (const page of pages.values()) {
    await validateLinks(page, context, (...details) => report(`website/${page.file}`, ...details));
  }
  return diagnostics.length ? result : { ...result, prefix, pages, assets };
}
