import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const fixture = new URL("./product-pages/website/", import.meta.url);
const [index, status, image] = await Promise.all([
  readFile(new URL("index.md", fixture), "utf8"),
  readFile(new URL("status.md", fixture)),
  readFile(new URL("status.png", fixture)),
]);
const hash = bytes => createHash("sha1").update(bytes).digest("hex");
const api = "https://api.github.com";

export const allowlist = [
  {
    repo: "example/update-tool", directory: "website", prefix: "/release-update-tool/",
    aliases: ["/old-update-tool/"], fallback: "/docs/", role: "guide",
    releaseLine: { major: 2, optionalPatch: false },
  },
  {
    repo: "example/package-tool", directory: "docs/website", prefix: "/release-package-tool/",
    aliases: [], fallback: "/docs/", role: "guide",
    releaseLine: { major: 1, optionalPatch: true },
  },
];

export function fixtureGitHub() {
  const repos = new Map();
  const calls = [];
  function repository(product, numericId) {
    const base = `/repos/${product.repo}`;
    const state = { releases: [], refs: new Map(), objects: new Map(), pages: null, override: new Map() };
    repos.set(base, state);
    function blob(path, data) {
      const bytes = Buffer.from(data);
      const sha = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
      state.objects.set(`/git/blobs/${sha}`, {
        sha, size: bytes.length, encoding: "base64", content: bytes.toString("base64").replace(/.{60}/g, "$&\n"),
      });
      return { path, mode: "100644", type: "blob", sha, size: bytes.length };
    }
    function tree(path, entries) {
      const sha = hash(JSON.stringify(entries));
      state.objects.set(`/git/trees/${sha}`, { sha, truncated: false, tree: entries });
      return { path, mode: "040000", type: "tree", sha };
    }

    return {
      state,
      publish(tag, marker, { draft = false, prerelease = false, published = "2026-12-01T12:00:00Z",
        invalid = "", annotated = false, assets, symlink = false, extra } = {}) {
        const id = (numericId * 100) + state.releases.length + 1;
        const release = {
          id, tag_name: tag, target_commitish: "main", draft, prerelease, published_at: published,
          html_url: "https://fixture-redirect.invalid", assets_url: "https://fixture-redirect.invalid",
        };
        state.releases.push(release);
        const packageName = `tool-${tag}.deb`;
        const citation = product.directory.includes("/") ? "../../README.md" : "../README.md";
        const markdown = index.replace("frozencompass", marker)
          .replace("../README.md", citation)
          .replace(/^- \[Pinned source\].*$/m, "")
          .replace("## Install", `${invalid}\n\n## Install`)
          .replace("Run `example install`.", `[Download the package](https://github.com/${product.repo}/releases/download/${tag}/${packageName}). Run \`example install\`.`);
        const entries = [blob("status.png", image), blob("index.md", markdown), blob("status.md", status.toString().replace("../README.md", citation))];
        if (extra) entries.unshift(blob(...extra));
        if (symlink) entries.unshift({ ...blob("link.md", "../README.md"), mode: "120000" });
        let root = tree("website", entries);
        const contentTree = root.sha;
        if (product.directory.includes("/")) root = tree("docs", [root]);
        const citationEntry = blob("README.md", "Citation source bytes must stay out of assembly");
        const unrelated = tree("unregistered", [blob("unregistered.txt", "Never request or assemble this tree")]);
        root = tree("", [root, citationEntry, unrelated]);
        const commit = hash(`${product.repo}:${tag}:${root.sha}`);
        state.objects.set(`/git/commits/${commit}`, { sha: commit, tree: { sha: root.sha } });
        let object = { type: "commit", sha: commit };
        if (annotated) {
          for (let depth = 0; depth < 2; depth++) {
            const sha = hash(`annotation ${depth} ${commit}`);
            state.objects.set(`/git/tags/${sha}`, { sha, object });
            object = { type: "tag", sha };
          }
        }
        state.refs.set(tag, object);
        const available = assets ?? [packageName];
        state.objects.set(`/releases/${id}/assets`, available.map(name =>
          ({ name, state: "uploaded", browser_download_url: "https://fixture-redirect.invalid" })));
        return { commit, release, contentTree, citationEntry, unrelated, markdown, packageName };
      },
      pages(...pages) {
        state.pages = pages.map(rows => rows.map(row => row.release));
      },
      move(tag, commit) {
        state.refs.set(tag, { type: "commit", sha: commit });
      },
    };
  }

  async function fetch(url, options) {
    calls.push(url);
    const parsed = new URL(url);
    if (parsed.origin !== api || options.redirect !== "error") throw new Error(`Unexpected host or redirect: ${url}`);
    const base = parsed.pathname.split("/").slice(0, 4).join("/");
    const state = repos.get(base);
    if (!state) throw new Error(`Unregistered repository requested: ${base}`);
    const path = parsed.pathname.slice(base.length);
    if (state.override.has(path)) return state.override.get(path)(parsed, options);
    if (path === "/releases") {
      const page = Number(parsed.searchParams.get("page"));
      const pages = state.pages ?? [state.releases];
      const link = page < pages.length ? `<${api}${base}/releases?page=${page + 1}>; rel="next"` : null;
      return Response.json(pages[page - 1], link ? { headers: { Link: link } } : {});
    }
    if (path === "/tags") {
      const page = Number(parsed.searchParams.get("page"));
      const tags = [...state.refs].map(([name, object]) => {
        while (object.type === "tag") object = state.objects.get(`/git/tags/${object.sha}`).object;
        return { name, commit: { sha: object.sha } };
      });
      const next = tags.length > page * 100;
      const headers = next ? { Link: `<${api}${base}/tags?page=${page + 1}>; rel="next"` } : {};
      return Response.json(tags.slice((page - 1) * 100, page * 100), { headers });
    }
    if (path.startsWith("/git/ref/tags/")) {
      const tag = decodeURIComponent(path.slice("/git/ref/tags/".length));
      if (state.refs.has(tag)) return Response.json({ ref: `refs/tags/${tag}`, object: state.refs.get(tag) });
    }
    if (state.objects.has(path)) return Response.json(state.objects.get(path));
    throw new Error(`Unexpected GitHub request: ${url}`);
  }
  return { calls, fetch, primary: repository(allowlist[0], 1), secondary: repository(allowlist[1], 2) };
}

export { image };
