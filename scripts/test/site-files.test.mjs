import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { htmlFiles, markdownFiles, pageName } from "../lib/site-files.mjs";

// frostyard-org#92: a checkout path with a space or a non-ASCII character
// must not break the site check. A URL pathname is percent-encoded, so the
// helpers must give decoded file system paths.
async function fixtureDist() {
  const root = await mkdtemp(join(tmpdir(), "check site é-"));
  const dist = join(root, "dist", "client");
  await mkdir(join(dist, "docs", "naïve page"), { recursive: true });
  await writeFile(join(dist, "index.html"), "<h1>home</h1>");
  await writeFile(join(dist, "docs", "naïve page", "index.html"), "<h1>nested</h1>");
  await writeFile(join(dist, "docs", "notes.txt"), "not a page");
  return { root, distUrl: pathToFileURL(`${dist}/`) };
}

test("htmlFiles lists readable paths under a directory with a space and a non-ASCII name", async () => {
  const { root, distUrl } = await fixtureDist();
  try {
    const files = await htmlFiles(distUrl);

    assert.equal(files.length, 2);
    for (const file of files) {
      assert.match(file, /check site é-/);
      assert.match(await readFile(file, "utf8"), /<h1>/);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("pageName gives the decoded page path relative to dist", async () => {
  const { root, distUrl } = await fixtureDist();
  try {
    const pages = (await htmlFiles(distUrl)).map(file => pageName(distUrl, file)).sort();

    assert.deepEqual(pages, ["/docs/naïve page/index.html", "/index.html"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// Characterization of the discovery helpers as they behave today: the
// traversal order, the decoding of URL names, the exact extension filters,
// the form of each result path, symlinks and the errors a missing directory
// gives. They hold for the shared traversal that follows.

async function scratchTree(prefix = "site files ") {
  const root = await mkdtemp(join(tmpdir(), prefix));
  return root;
}

// The files of a directory tree in the order a depth-first walk reports them:
// each directory's entries in its own readdir order, a directory before the
// files that follow it. It takes the walk's own report of each entry, so a
// readdir order that differs between machines still matches.
async function walkOrder(directory, list) {
  const out = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) out.push(...(await walkOrder(path, list)));
    else if (list(path)) out.push(path);
  }
  return out;
}

test("htmlFiles decodes nested URL names and keeps the depth-first readdir order", async () => {
  const root = await scratchTree("site files encoded ");
  try {
    const dist = join(root, "dist");
    await mkdir(join(dist, "a b", "naïve #1?%"), { recursive: true });
    await mkdir(join(dist, "docs", "spaced name"), { recursive: true });
    await writeFile(join(dist, "index.html"), "home");
    await writeFile(join(dist, "a b", "one.html"), "one");
    await writeFile(join(dist, "a b", "naïve #1?%", "deep.html"), "deep");
    await writeFile(join(dist, "docs", "spaced name", "page.html"), "page");
    await writeFile(join(dist, "docs", "notes.txt"), "not a page");

    const distUrl = pathToFileURL(`${dist}/`);
    const files = await htmlFiles(distUrl);
    const pages = files.map(file => relative(fileURLToPath(distUrl), file)).sort();

    assert.deepEqual(pages, [
      "a b/naïve #1?%/deep.html",
      "a b/one.html",
      "docs/spaced name/page.html",
      "index.html",
    ]);
    for (const file of files) assert.match(file, /^\/|^[A-Za-z]:\\/);

    // The order is the walk's, not a sort: it equals a depth-first walk that
    // takes each directory's entries in its own readdir order.
    const topLevel = (await readdir(dist, { withFileTypes: true })).map(entry => entry.name);
    assert.ok(topLevel.length > 0);
    const expected = await walkOrder(dist, path => path.endsWith(".html"));
    assert.deepEqual(files, expected);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("the extension filters are exact: htmlFiles takes lowercase .html only, markdownFiles .md and .mdx", async () => {
  const root = await scratchTree("site files extensions ");
  try {
    const dist = join(root, "dist");
    await mkdir(dist, { recursive: true });
    for (const name of ["upper.HTML", "title.Html", "page.html", "draft.md", "draft.MDX", "note.mdx", "readme.markdown"]) {
      await writeFile(join(dist, name), name);
    }

    const html = (await htmlFiles(pathToFileURL(`${dist}/`))).map(file => file.slice(dist.length + 1)).sort();
    assert.deepEqual(html, ["page.html"]);

    const markdown = (await markdownFiles(dist)).map(file => file.slice(dist.length + 1)).sort();
    assert.deepEqual(markdown, ["draft.md", "note.mdx"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("markdownFiles returns its paths sorted, where the walk's order is not", async () => {
  const root = await scratchTree("site files order ");
  try {
    const dist = join(root, "dist");
    // A space sorts before "/" but after a name's end, so a walk in name order
    // reports "a/z.md" before "a 1/z.md", while the sorted paths put it after
    // every "a N" path. 10 such directories keep the walk's order from
    // matching the sorted one by chance.
    for (const name of ["a", ...Array.from({ length: 9 }, (_, index) => `a ${index + 1}`)]) {
      await mkdir(join(dist, name), { recursive: true });
      await writeFile(join(dist, name, "z.md"), name);
    }
    await writeFile(join(dist, "zebra.md"), "zebra");
    await writeFile(join(dist, "apple.mdx"), "apple");

    const walk = await walkOrder(dist, path => /\.mdx?$/.test(path));
    const markdown = await markdownFiles(dist);
    const sorted = [...walk].sort();

    assert.deepEqual(markdown, sorted);
    assert.deepEqual(sorted.slice(0, 2), [join(dist, "a 1", "z.md"), join(dist, "a 2", "z.md")]);
    assert.deepEqual(sorted.slice(-3), [join(dist, "a", "z.md"), join(dist, "apple.mdx"), join(dist, "zebra.md")]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("markdownFiles keeps a relative input relative, while htmlFiles gives absolute decoded paths", async () => {
  const root = await scratchTree("site files paths ");
  try {
    const dist = join(root, "dist");
    await mkdir(join(dist, "b"), { recursive: true });
    await mkdir(join(dist, "a"), { recursive: true });
    await writeFile(join(dist, "b", "two.md"), "two");
    await writeFile(join(dist, "a", "one.mdx"), "one");
    await writeFile(join(dist, "b", "page.html"), "page");

    const relativeRoot = relative(process.cwd(), dist);
    const relativeMarkdown = await markdownFiles(relativeRoot);
    assert.deepEqual(relativeMarkdown, [...relativeMarkdown].sort());
    for (const file of relativeMarkdown) assert.equal(isAbsolute(file), false);
    assert.deepEqual(
      relativeMarkdown.map(file => file.slice(relativeRoot.length + 1)).sort(),
      ["a/one.mdx", "b/two.md"],
    );

    const html = await htmlFiles(pathToFileURL(`${dist}/`));
    assert.equal(html.length, 1);
    for (const file of html) {
      assert.equal(isAbsolute(file), true);
      assert.doesNotMatch(file, /%[0-9A-F]{2}/);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("markdownFiles rejects a Buffer or URL directory before any filter, even when every leaf is ignored", async () => {
  const root = await scratchTree("site files input ");
  try {
    const only = join(root, "only ignored");
    await mkdir(only, { recursive: true });
    await writeFile(join(only, "ignore.txt"), "not a page");

    // readdir takes a Buffer and a file URL, but each entry's path goes
    // through path.join, which takes neither, so both inputs reject as they
    // always have. An ignored leaf must not hide that.
    await assert.rejects(markdownFiles(Buffer.from(only)), { code: "ERR_INVALID_ARG_TYPE" });
    await assert.rejects(markdownFiles(pathToFileURL(`${only}/`)), { code: "ERR_INVALID_ARG_TYPE" });
    assert.deepEqual(await markdownFiles(only), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("htmlFiles rejects a plain string directory with the fileURLToPath error", async () => {
  const root = await scratchTree("site files input ");
  try {
    // readdir takes a plain string, so discovery reaches the leaf; then
    // fileURLToPath rejects the string directory, as it always has: it
    // parses the argument as a URL, and a file system path is not one.
    // The directly contained .html leaf is what makes the conversion run.
    await writeFile(join(root, "index.html"), "<h1>home</h1>");
    await assert.rejects(htmlFiles(root), { code: "ERR_INVALID_URL" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a symlinked directory is not descended, and a symlinked page is still listed", async () => {
  const root = await scratchTree("site files links ");
  try {
    const dist = join(root, "dist");
    await mkdir(join(dist, "real"), { recursive: true });
    await mkdir(join(dist, "notes"), { recursive: true });
    await writeFile(join(dist, "real", "index.html"), "real");
    await writeFile(join(dist, "notes", "draft.md"), "draft");
    await symlink(join(dist, "real"), join(dist, "linked"));
    await symlink(join(dist, "real", "index.html"), join(dist, "alias.html"));
    await symlink(join(dist, "notes"), join(dist, "linkednotes"));

    const html = (await htmlFiles(pathToFileURL(`${dist}/`))).map(file => file.slice(dist.length + 1)).sort();
    assert.deepEqual(html, ["alias.html", "real/index.html"]);

    const markdown = (await markdownFiles(dist)).map(file => file.slice(dist.length + 1)).sort();
    assert.deepEqual(markdown, ["notes/draft.md"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a missing directory rejects with the readdir error", async () => {
  const root = await scratchTree("site files missing ");
  try {
    const missing = join(root, "no-such-directory");
    await assert.rejects(htmlFiles(pathToFileURL(`${missing}/`)), { code: "ENOENT" });
    await assert.rejects(markdownFiles(missing), { code: "ENOENT" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
