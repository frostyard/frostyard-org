import { createHash } from "node:crypto";
import { pageFile, segment } from "./content.mjs";

export const commitPattern = /^[0-9a-f]{40}$/;
export const repoPattern = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*$/i;
const origin = "https://api.github.com";
const maxPages = 20;
const maxResponse = 2 * 1024 * 1024;
const maxBlob = 512 * 1024;
const maxContent = 4 * 1024 * 1024;
const modes = { "040000": "tree", "100644": "blob", "100755": "blob", "120000": "blob", "160000": "commit" };

function requireResponse(condition, detail) {
  if (!condition) throw new Error(`Invalid GitHub response: ${detail}`);
}

async function responseJson(response) {
  const reader = response.body?.getReader();
  requireResponse(reader, "missing response body");
  const chunks = [];
  let total = 0;
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      total += part.value.length;
      requireResponse(total <= maxResponse, "response exceeds size limit");
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
}

function hasNext(link, path, page) {
  if (!link) return false;
  const relations = new Map();
  for (const part of link.split(",")) {
    const match = /^\s*<([^>]+)>\s*;\s*rel="(next|prev|first|last)"\s*$/.exec(part);
    requireResponse(match && !relations.has(match[2]), "malformed pagination Link");
    const url = new URL(match[1]);
    const suffix = "/" + path.split("/").slice(4).join("/");
    const sameEndpoint = url.pathname === path ||
      (/^\/repositories\/\d+\//.test(url.pathname) && url.pathname.replace(/^\/repositories\/\d+/, "") === suffix);
    const number = Number(url.searchParams.get("page"));
    requireResponse(url.origin === origin && sameEndpoint && !url.username && !url.password &&
      Number.isSafeInteger(number) && number > 0, "pagination leaves the registered endpoint");
    relations.set(match[2], number);
  }
  const next = relations.get("next");
  requireResponse(next !== undefined ? next === page + 1 : (relations.get("last") ?? page) <= page,
    "incomplete or out-of-order pagination");
  return next !== undefined;
}

export function githubReleases({ fetch = globalThis.fetch, token } = {}) {
  return function forProduct({ repo, directory }) {
    if (typeof repo !== "string" || !repoPattern.test(repo)) throw new Error("Invalid registered repository");
    if (typeof directory !== "string" || !directory.split("/").every(part => segment.test(part))) {
      throw new Error(`Invalid registered content directory for ${repo}`);
    }
    const base = `/repos/${repo}`;
    const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    if (token) headers.Authorization = `Bearer ${token}`;
    // One budget per product, including metadata lookups for Sources.
    let remaining = 256;
    const budget = AbortSignal.timeout(60_000);
    async function request(path) {
      if (--remaining < 0) throw new Error("GitHub request budget exhausted");
      try {
        const response = await fetch(origin + base + path, {
          headers, redirect: "error", signal: AbortSignal.any([budget, AbortSignal.timeout(8_000)]),
        });
        if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
        return { body: await responseJson(response), link: response.headers.get("link") };
      } catch (error) {
        throw new Error(`GitHub ${path}: ${error.message}`, { cause: error });
      }
    }

    async function list(path) {
      const results = [];
      for (let page = 1; page <= maxPages; page++) {
        const { body, link } = await request(`${path}?per_page=100&page=${page}`);
        requireResponse(Array.isArray(body) && body.length <= 100, `${path} must be a list`);
        results.push(...body);
        if (!hasNext(link, base + path, page)) return results;
        requireResponse(body.length > 0, `empty continuation for ${path}`);
      }
      throw new Error(`GitHub pagination limit reached for ${path}`);
    }

    async function resolveTag(tag) {
      const ref = `refs/tags/${tag}`;
      const { body } = await request(`/git/ref/tags/${encodeURIComponent(tag)}`);
      requireResponse(body?.ref === ref, `expected ref ${ref}`);
      let object = body.object;
      for (let depth = 0; depth < 8; depth++) {
        requireResponse(commitPattern.test(object?.sha), `invalid object SHA for ${tag}`);
        if (object.type === "commit") return object.sha;
        requireResponse(object.type === "tag", `tag ${tag} must point to a commit`);
        const { body: annotation } = await request(`/git/tags/${object.sha}`);
        requireResponse(annotation?.sha === object.sha, `wrong tag object for ${tag}`);
        object = annotation.object;
      }
      throw new Error(`Tag ${tag} exceeds peel depth`);
    }

    async function openCommit(commit) {
      const { body } = await request(`/git/commits/${commit}`);
      requireResponse(body?.sha === commit && commitPattern.test(body.tree?.sha), "wrong commit or root tree");
      const trees = new Map();
      async function tree(sha) {
        if (trees.has(sha)) return trees.get(sha);
        const { body: result } = await request(`/git/trees/${sha}`);
        requireResponse(result?.sha === sha && result.truncated === false && Array.isArray(result.tree),
          "wrong, malformed or truncated tree");
        const entries = new Map();
        for (const entry of result.tree) {
          requireResponse(typeof entry?.path === "string" && !/^(?:\.|\.\.)$|[/\x00]/.test(entry.path) &&
            entry.path !== "" && Object.hasOwn(modes, entry.mode) && modes[entry.mode] === entry.type &&
            commitPattern.test(entry.sha) && !entries.has(entry.path), "malformed or duplicate tree entry");
          entries.set(entry.path, entry);
        }
        trees.set(sha, entries);
        return entries;
      }

      async function entryAt(path) {
        let entry = { type: "tree", sha: body.tree.sha };
        for (const part of path.split("/")) {
          if (entry?.type !== "tree") return;
          entry = (await tree(entry.sha)).get(part);
        }
        return entry;
      }

      return {
        async sourceIsFile(path) {
          const entry = await entryAt(path);
          return entry?.mode === "100644" || entry?.mode === "100755";
        },
        async readFiles() {
          const root = await entryAt(directory);
          if (root?.type !== "tree") throw new Error(`Missing registered content directory ${directory}`);
          const files = new Map();
          let size = 0;
          async function scan(sha, parent = "", depth = 0) {
            if (depth >= 12) throw new Error("Registered content exceeds directory depth limit");
            for (const entry of (await tree(sha)).values()) {
              const path = parent + entry.path;
              if (entry.type === "tree" && segment.test(entry.path)) {
                await scan(entry.sha, path + "/", depth + 1);
                continue;
              }
              if (entry.mode !== "100644" || !pageFile.test(entry.path)) {
                throw new Error(`Disallowed entry ${directory}/${path}. Use regular lowercase Markdown, PNG, JPEG or WebP.`);
              }
              requireResponse(Number.isSafeInteger(entry.size) && entry.size >= 0 &&
                entry.size <= maxBlob && size + entry.size <= maxContent, `content size limit for ${path}`);
              const { body: blob } = await request(`/git/blobs/${entry.sha}`);
              requireResponse(blob?.sha === entry.sha && blob.encoding === "base64" &&
                typeof blob.content === "string" && blob.size === entry.size, `malformed blob for ${path}`);
              const data = blob.content.replace(/[\r\n]/g, "");
              const bytes = Buffer.from(data, "base64");
              const hash = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
              requireResponse(bytes.length === entry.size && bytes.toString("base64") === data &&
                hash === entry.sha, `blob size or digest mismatch for ${path}`);
              size += bytes.length;
              files.set(path, bytes);
            }
          }
          await scan(root.sha);
          return files;
        },
      };
    }

    async function listTags() {
      const tags = new Map();
      for (const row of await list("/tags")) {
        requireResponse(typeof row?.name === "string" && row.name && !tags.has(row.name) &&
          typeof row.commit?.sha === "string" && commitPattern.test(row.commit.sha), "malformed or duplicate tag");
        tags.set(row.name, row.commit.sha);
      }
      return tags;
    }

    return {
      listTags,
      listReleases: () => list("/releases"),
      listAssets: id => list(`/releases/${id}/assets`),
      resolveTag,
      openCommit,
    };
  };
}
