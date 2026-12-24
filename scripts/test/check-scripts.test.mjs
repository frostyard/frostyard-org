import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

async function fixtureDir() {
  return mkdtemp(join(tmpdir(), "check-scripts-"));
}

async function copyScripts(root, names) {
  const scriptsDir = join(root, "scripts");
  await mkdir(scriptsDir, { recursive: true });
  for (const name of names) {
    const target = join(scriptsDir, name);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(new URL(`../${name}`, import.meta.url), target);
  }
  return scriptsDir;
}

async function copyProseCheck(root) {
  const scriptsDir = await copyScripts(root, ["check-prose.mjs", "prose-rules.json", "lib/site-files.mjs"]);
  const module = "packages/product-pages/prose.mjs";
  const destination = join(root, module);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(new URL(`../../${module}`, import.meta.url), destination);
  return scriptsDir;
}

async function copySiteCheck(root) {
  const scriptsDir = await copyScripts(root, [
    "check-site.mjs",
    "extension-versions.mjs",
    "lib/extension-catalog.mjs",
    "lib/problem-page-checks.mjs",
    "lib/site-files.mjs",
    "lib/release-drift.mjs",
    "lib/release-page-checks.mjs",
    "lib/snow-desktop-checks.mjs",
    "lib/released-product.mjs",
    "lib/updex-pins.mjs",
    "lib/extension-sources.mjs",
  ]);
  const directory = "packages/product-pages";
  await mkdir(join(root, directory), { recursive: true });
  for (const file of ["content.mjs", "github-releases.mjs"]) {
    await copyFile(new URL(`../../${directory}/${file}`, import.meta.url), join(root, directory, file));
  }
  return scriptsDir;
}

function run(script, root) {
  return spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
}

test("check-prose fails when the docs directory has no pages", async () => {
  const root = await fixtureDir();
  try {
    const scriptsDir = await copyProseCheck(root);
    await mkdir(join(root, "src/content/docs"), { recursive: true });

    const result = run(join(scriptsDir, "check-prose.mjs"), root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /no \.md or \.mdx pages/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("check-prose checks nested Markdown and MDX pages", async () => {
  const root = await fixtureDir();
  try {
    const scriptsDir = await copyProseCheck(root);
    const docsDir = join(root, "src/content/docs");
    await mkdir(join(docsDir, "nested"), { recursive: true });
    await writeFile(join(docsDir, "index.md"), "Enable the extension.");

    await writeFile(join(docsDir, "nested/story.mdx"), "Enable the extension.");
    await writeFile(join(docsDir, "ignore.txt"), "Leverage the extension.");

    const result = run(join(scriptsDir, "check-prose.mjs"), root);

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /checked 2 pages/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("check-prose reports a banned phrase and file name", async () => {
  const root = await fixtureDir();
  try {
    const scriptsDir = await copyProseCheck(root);
    const docsDir = join(root, "src/content/docs");
    await mkdir(docsDir, { recursive: true });
    await writeFile(join(docsDir, "index.md"), "Leverage the extension.");

    const result = run(join(scriptsDir, "check-prose.mjs"), root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /index\.md:1: "Leverage"/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("the committed problem report schema copy is the pinned byte copy", async () => {
  const pin = JSON.parse(await readFile(new URL("../../src/data/problem-report-schema-pin.json", import.meta.url), "utf8"));
  const copy = await readFile(new URL("../../public/schemas/problem-report/v1.json", import.meta.url));

  assert.equal(createHash("sha256").update(copy).digest("hex"), pin.sha256);
  assert.equal(JSON.parse(copy.toString("utf8")).$id, "https://frostyard.org/schemas/problem-report/v1.json");
});

test("check-site fails when dist/client is empty", async () => {
  const root = await fixtureDir();
  try {
    const scriptsDir = await copySiteCheck(root);
    await mkdir(join(root, "dist/client"), { recursive: true });

    const result = run(join(scriptsDir, "check-site.mjs"), root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /no built HTML pages in dist\/client/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("check-site fails when dist/client has only a non-HTML file", async () => {
  const root = await fixtureDir();
  try {
    const scriptsDir = await copySiteCheck(root);
    await mkdir(join(root, "dist/client"), { recursive: true });
    await writeFile(join(root, "dist/client/_redirects"), "/cayo /floe 301\n");

    const result = run(join(scriptsDir, "check-site.mjs"), root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /no built HTML pages in dist\/client/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("check-site fails when dist is missing", async () => {
  const root = await fixtureDir();
  try {
    const scriptsDir = await copySiteCheck(root);

    const result = run(join(scriptsDir, "check-site.mjs"), root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /no built HTML pages in dist\/client/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
