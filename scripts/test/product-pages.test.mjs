import assert from "node:assert/strict";
import { access, cp, lstat, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { formatDiagnostic, preview, rulesVersion, validate, voiceGuide } from "../../packages/product-pages/index.mjs";

const fixture = fileURLToPath(new URL("fixtures/product-pages/", import.meta.url));
const options = {
  candidateRoot: fixture,
  repo: "example/tool",
  commit: "0123456789abcdef0123456789abcdef01234567",
  prefix: "/authoring-fixture/",
};

async function candidate(t) {
  const root = await mkdtemp(join(tmpdir(), "product-candidate-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp(fixture, root, { recursive: true });
  return { ...options, candidateRoot: root };
}

async function editIndex(input, before, after) {
  const file = join(input.candidateRoot, "website/index.md");
  const original = await readFile(file, "utf8");
  assert.ok(original.includes(before), "Negative control must change the fixture.");
  await writeFile(file, original.replace(before, after));
}

function reports(result, path, location, rule, fix, assertion) {
  assert.ok(result.diagnostics.some(item =>
    item.path === path && item.location === location && item.rule === rule &&
    item.rulesVersion === rulesVersion && fix.test(item.fix)
  ), `${assertion}\n${result.diagnostics.map(formatDiagnostic).join("\n")}`);
}

test("broken source reports the candidate file, line and fix", async t => {
  const input = await candidate(t);
  await editIndex(input, "../README.md#L3", "../missing.md#L3");
  reports(await validate(input), "website/index.md", 25, "source-link", /missing\.md.*regular file/, "Reject a missing source file");
});

test("unpinned source reports the candidate file, line and fix", async t => {
  const input = await candidate(t);
  await editIndex(input, "/blob/0123456789abcdef0123456789abcdef01234567/", "/blob/main/");
  reports(await validate(input), "website/index.md", 26, "source-link", /full commit SHA/, "Reject a moving source reference");
});

test("missing Sources footer reports the required section", async t => {
  const input = await candidate(t);
  await editIndex(input, "## Sources", "## More");
  reports(await validate(input), "website/index.md", "body", "sources", /level-two Sources section/, "Require a Sources footer");
});

test("duplicate Sources headings report the original heading", async t => {
  const input = await candidate(t);
  // Use a nested duplicate so only the one-Sources check can reject it.
  await editIndex(input, "## Sources\n\n", "## Sources\n\n### Sources\n\n");
  reports(await validate(input), "website/index.md", 23, "sources", /End the page with one level-two Sources section/, "Reject duplicate Sources headings");
});

test("level-three Sources heading reports the required depth", async t => {
  const input = await candidate(t);
  await editIndex(input, "## Sources", "### Sources");
  reports(await validate(input), "website/index.md", 23, "sources", /End the page with one level-two Sources section/, "Require the Sources heading at level two");
});

test("heading after Sources reports the required final section", async t => {
  const input = await candidate(t);
  await editIndex(input, "## Sources\n\n", "## Sources\n\n## More\n\n");
  reports(await validate(input), "website/index.md", 23, "sources", /End the page with one level-two Sources section/, "Reject a level-two heading after Sources");
});

test("Sources without citations reports the immutable citation requirement", async t => {
  const input = await candidate(t);
  await editIndex(input,
    `- [Command reference](../README.md#L3)\n- [Pinned source](https://github.com/${options.repo}/blob/${options.commit}/README.md)`,
    "Read the command reference.");
  reports(await validate(input), "website/index.md", 23, "sources", /Cite at least one immutable source in this section/, "Require an immutable citation in Sources");
});

test("missing image reports the candidate file, line and fix", async t => {
  const input = await candidate(t);
  await editIndex(input, "](status.png)", "](missing.png)");
  reports(await validate(input), "website/index.md", 13, "asset-link", /missing\.png.*under website/, "Reject a missing image");
});

test("wrong image bytes report an actionable type mismatch", async t => {
  const input = await candidate(t);
  await writeFile(join(input.candidateRoot, "website/status.png"), "This file contains text.");
  reports(await validate(input), "website/status.png", "file", "asset-type", /bytes.*extension/, "Reject mismatched image bytes");
});

test("missing heading reports the candidate file, line and fix", async t => {
  const input = await candidate(t);
  await editIndex(input, "#check-the-status", "#missing-heading");
  reports(await validate(input), "website/index.md", 19, "page-link", /missing-heading.*status\.md.*existing heading/, "Reject a missing heading anchor");
});

test("banned phrase uses the canonical rule and reports a fix", async t => {
  const input = await candidate(t);
  await editIndex(input, "Use the example tool", "Leverage the example tool");
  reports(await validate(input), "website/index.md", 6, "prose", /Leverage.*[Uu]se/, "Reject the canonical banned phrase");
  const guide = await readFile(voiceGuide, "utf8");
  assert.match(guide, /Write docs for the person at the keyboard/);
});

test("frontmatter rejects site presentation overrides", async t => {
  const input = await candidate(t);
  await editIndex(input, "title: Example tool", "title: Example tool\nslug: privacy\ntemplate: splash\nsidebar: { hidden: true }");
  const result = await validate(input);
  for (const field of ["slug", "template", "sidebar"]) {
    reports(result, "website/index.md", `frontmatter.${field}`, "frontmatter", /Remove this field/, `Reject the ${field} override`);
  }
});

for (const [field, line] of [
  ["title", "title: Example tool\n"],
  ["description", "description: Install and update the example tool.\n"],
]) {
  test(`missing ${field} reports a frontmatter diagnostic`, async t => {
    const input = await candidate(t);
    await editIndex(input, line, "");
    const assertion = `Report a missing ${field} as a frontmatter diagnostic`;
    let result;
    await assert.doesNotReject(async () => { result = await validate(input); }, assertion);
    reports(result, "website/index.md", `frontmatter.${field}`, "frontmatter",
      new RegExp(`Set a nonblank single-line ${field}`), assertion);
  });
}

test("missing product index reports the required file", async t => {
  const input = await candidate(t);
  await rm(join(input.candidateRoot, "website/index.md"));
  reports(await validate(input), "website/index.md", "file", "index", /Add the product section's index\.md/, "Require website/index.md");
});

test("raw HTML and component directives cannot enter the preview", async t => {
  const input = await candidate(t);
  await editIndex(input, "## Install", "<script>throw new Error('candidate code')</script>\n\n:::note\nText\n:::\n\n## Install");
  const result = await preview(input);
  reports(result, "website/index.md", 9, "markdown", /without raw HTML/, "Reject raw HTML before building");
  reports(result, "website/index.md", 11, "markdown", /without.*component directives/, "Reject component directives before building");
  assert.equal(result.directory, undefined);
});

test("MDX and config in website are rejected before building", async t => {
  const input = await candidate(t);
  for (const name of ["runtime.mdx", "astro.config.mjs"]) {
    await writeFile(join(input.candidateRoot, "website", name), "throw new Error('candidate code');");
  }
  const result = await preview(input);
  for (const name of ["runtime.mdx", "astro.config.mjs"]) {
    reports(result, `website/${name}`, "file", "content-type", /only Markdown/, `Reject ${name} before building`);
  }
  assert.equal(result.directory, undefined);
});

test("symlinked pages, directories and source files are rejected", async t => {
  const input = await candidate(t);
  await symlink("../README.md", join(input.candidateRoot, "website/linked.md"));
  await symlink("..", join(input.candidateRoot, "website/linked-dir"), "dir");
  await symlink("README.md", join(input.candidateRoot, "linked-source.md"));
  await editIndex(input, "../README.md#L3", "../linked-source.md#L3");
  const result = await validate(input);
  for (const path of ["website/linked.md", "website/linked-dir"]) {
    reports(result, path, "file", "content-path", /Replace the symlink/, "Reject a content symlink");
  }
  reports(result, "website/index.md", 25, "source-link", /Replace the symlink/, "Reject a source symlink");
});

test("candidate links cannot traverse above their allowed root", async t => {
  const input = await candidate(t);
  await editIndex(input, "](status.png)", "](%2e%2e/website/status.png)");
  await editIndex(input, "../README.md#L3", "../../product-pages/README.md#L3");
  const result = await validate(input);
  reports(result, "website/index.md", 13, "asset-link", /inside its allowed root/, "Reject image traversal");
  reports(result, "website/index.md", 25, "source-link", /inside its allowed root/, "Reject source traversal");
});

test("candidate links reject unsafe schemes and encoded separators", async t => {
  const input = await candidate(t);
  await editIndex(input, "](status.png)", "](nested%2fstatus.png)");
  await editIndex(input, "](/privacy)", "](javascript:alert%281%29)");
  const result = await validate(input);
  reports(result, "website/index.md", 13, "asset-link", /literal path separators/, "Reject encoded path separators");
  reports(result, "website/index.md", 19, "page-link", /Use an HTTPS destination/, "Reject a non-HTTPS link scheme");
});

test("candidate routes cannot collide with other pages", async t => {
  const input = await candidate(t);
  await cp(join(input.candidateRoot, "website/status.md"), join(input.candidateRoot, "website/status/index.md"));
  reports(await validate(input), "website/status.md", "file", "route-collision", /website\/status\/index\.md.*authoring-fixture\/status/, "Reject a duplicate product route");
  reports(await validate({ ...input, prefix: "/privacy/" }), "website", "prefix", "route-collision", /existing routes/, "Reject a central route collision");
  reports(await validate({ ...input, prefix: "/cayo/" }), "website", "prefix", "route-collision", /existing routes/, "Reject a central redirect collision");
});

async function fragments(client) {
  const root = join(client, "pagefind/fragment");
  const files = await readdir(root);
  return Promise.all(files.filter(file => file.endsWith(".pf_fragment")).map(async file => {
    const data = gunzipSync(await readFile(join(root, file))).toString();
    return JSON.parse(data.slice(data.indexOf("{")));
  }));
}

test("preview rejects output inside the ordinary source and public trees", async t => {
  const input = await candidate(t);
  const alias = join(input.candidateRoot, "output");
  await symlink(fileURLToPath(new URL("../../src/content", import.meta.url)), alias, "dir");
  for (const stagingParent of [alias, fileURLToPath(new URL("../../public", import.meta.url))]) {
    await assert.rejects(async () => {
      const built = await preview(options, { stagingParent });
      t.after(() => rm(built.directory, { recursive: true, force: true }));
    }, /Choose a staging parent outside/, "Reject preview output inside ordinary site inputs");
  }
});

test("preview renders the fixture in the real site and indexes its route", async t => {
  const stagingParent = process.env.PRODUCT_PAGES_TEST_OUTPUT;
  const built = await preview(options, stagingParent ? { stagingParent } : undefined);
  assert.equal(dirname(built.directory), await realpath(stagingParent ?? tmpdir()), "Return the preview under the requested output parent");
  if (!stagingParent) t.after(() => rm(built.directory, { recursive: true, force: true }));
  assert.deepEqual(built.diagnostics, []);
  assert.equal(built.rulesVersion, rulesVersion);
  const product = join(built.client, "authoring-fixture");
  const html = await readFile(join(product, "index.html"), "utf8");
  const status = await readFile(join(product, "status/index.html"), "utf8");
  assert.match(html, /<h1[^>]*>Example tool<\/h1>/, "Render the product at its assigned URL");
  assert.match(html, /href="\/docs\/images\/snowfield\/"/, "Render the site's Starlight sidebar");
  assert.match(html, /<\/footer><p class="site-privacy"[^>]*><a href="\/privacy"[^>]*>Privacy<\/a>/, "Render the central privacy footer");
  assert.ok(/<a\s[^>]*\bhref="\/privacy"[^>]*>privacy page<\/a>/.test(html), "Render the candidate body privacy link at /privacy");
  assert.match(html, /src="\/authoring-fixture\/_assets\/status\.png"/, "Render the local image");
  assert.deepEqual(await readFile(join(product, "_assets/status.png")), await readFile(join(fixture, "website/status.png")), "Copy only the approved image bytes");
  assert.match(html, /href="\/authoring-fixture\/status\/#check-the-status"/, "Rewrite the reference link to the product route");
  assert.match(status, /id="check-the-status"/, "Render the referenced heading");
  assert.match(status, /href="\/authoring-fixture\/#install"/, "Rewrite the link back to the index");
  assert.ok(html.includes(`href="https://github.com/${options.repo}/blob/${options.commit}/README.md#L3"`), "Rewrite the source to the candidate SHA");
  assert.ok(html.includes(`href="https://github.com/${options.repo}/blob/${options.commit}/README.md"`), "Keep the immutable source URL");
  assert.equal((await lstat(join(built.directory, "astro.config.mjs"))).isFile(), true);
  await assert.rejects(access(join(built.directory, "README.md")), { code: "ENOENT" }, "Do not stage source citation files");
  await assert.rejects(access(join(built.client, "website")), { code: "ENOENT" }, "Do not stage the candidate checkout");
  const indexed = (await fragments(built.client)).filter(fragment => fragment.url === options.prefix);
  assert.equal(indexed.length, 1, "Pagefind must index the assigned route once");
  assert.match(indexed[0].content, /frozencompass/, "Pagefind must include the fixture body");
});

test("missing public heading reports the source line after rendering", async t => {
  const input = await candidate(t);
  await editIndex(input, "](/privacy)", "](/privacy#missing-public-heading)");
  const stagingParent = await mkdtemp(join(tmpdir(), "product-preview-test-"));
  t.after(() => rm(stagingParent, { recursive: true, force: true }));
  reports(await preview(input, { stagingParent }), "website/index.md", 19, "public-link", /missing-public-heading.*existing public/, "Reject a missing public heading");
});
