import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { featureCopyCommit } from "../lib/extension-catalog.mjs";

const repository = "https://repository.frostyard.org/ext/";
const snosi = `https://raw.githubusercontent.com/frostyard/snosi/${featureCopyCommit}/`;
const snapshotUrl = new URL("../../src/data/extensions.json", import.meta.url);
const checkoutModules = fileURLToPath(new URL("../../node_modules", import.meta.url));
const retired = ["frostmarks", "lodge", "maild", "notesd", "pilothouse", "porterd", "readd"];
const forky = `[Match]
Release=forky

[Content]
# These extensions are omitted from the Forky base image.
RemoveFiles=/usr/lib/sysupdate.himmelblau.d
            /usr/lib/sysupdate.sunshine.d
`;

// Use text unrelated to the names so a copy baked into the site cannot pass.
const copy = String.raw`name = "A display name"
summary = 'One line & a literal ampersand'
description = "Open the tool and choose \"Run\". <Example>"

[links]
project = "https://example.com/"
`;
const expectedCopy = {
  label: "A display name",
  summary: "One line & a literal ampersand",
  description: 'Open the tool and choose "Run". <Example>',
};

// Run the real generator in a disposable copy, so the tracked snapshot is
// never rewritten. Only exact commit URLs are served by the fixture.
async function fixture(t, { feed, metadata = copy, config = forky, saved } = {}) {
  const root = await mkdtemp(join(tmpdir(), "sync-extensions-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = join(root, "scripts", "sync-extensions.mjs");
  const output = join(root, "src", "data", "extensions.json");
  await mkdir(join(root, "scripts", "lib"), { recursive: true });
  await symlink(checkoutModules, join(root, "node_modules"), "dir");
  for (const name of ["extension-versions.mjs", "sync-extensions.mjs", "lib/extension-catalog.mjs"]) {
    await copyFile(new URL(`../${name}`, import.meta.url), join(root, "scripts", name));
  }
  if (saved !== undefined) {
    await mkdir(join(root, "src", "data"), { recursive: true });
    await writeFile(output, saved);
  }
  const requested = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requested.push(String(url));
    if (url === `${repository}index`) return new Response(feed);
    if (url === `${snosi}mkosi.images/base/mkosi.conf.d/forky.conf`) return new Response(config);
    if (["docker", "himmelblau", "sunshine"].some(id => url === `${snosi}mkosi.images/${id}/feature.toml`) && metadata !== null) {
      return new Response(metadata);
    }
    if (url === `${repository}docker/SHA256SUMS`) {
      return new Response("abc  docker_5+29.10.2-1+r1_amd64.raw.zst\ndef  docker_5+29.9.3-1+r1_amd64.raw.zst\n");
    }
    return new Response(null, { status: 404 });
  });
  return { run: () => import(pathToFileURL(script).href), read: () => readFile(output, "utf8"), requested };
}

test("sync joins pinned feature copy to published versions and base suite offerings", async (t) => {
  const { run, read, requested } = await fixture(t, { feed: [" docker", "himmelblau", "sunshine", ...retired, ""].join("\r\n") });
  await run();
  const snapshot = JSON.parse(await read());
  assert.deepEqual(snapshot.extensions, [
    { name: "docker", ...expectedCopy, suites: ["trixie", "forky"], version: "5+29.10.2-1+r1" },
    { name: "himmelblau", ...expectedCopy, suites: ["trixie"], version: null },
    { name: "sunshine", ...expectedCopy, suites: ["trixie"], version: null },
  ]);
  assert.equal(snapshot.source, `${repository}index`);
  assert.equal(snapshot.featureCopyCommit, featureCopyCommit);
  assert.match(snapshot.featureCopyCommit, /^[0-9a-f]{40}$/);
  for (const name of retired) {
    assert.ok(requested.every(url => !url.includes(`/${name}/`)), `sync must not fetch data for ${name}`);
  }
});

test("sync preserves a saved snapshot if required copy or suite metadata is unavailable or invalid", async (t) => {
  const saved = await readFile(snapshotUrl, "utf8");
  for (const [label, options] of [
    ["missing text", { metadata: null }],
    ["broken TOML", { metadata: 'name = "unclosed' }],
    ["missing summary and description", { metadata: 'name = "No summary or description"' }],
    ["unrecognized suite exclusions", { config: "[Content]\nRemoveFiles=/usr/lib/sysupdate.*.d\n" }],
    ["invalid published component", { feed: "docker\n../sunshine\n" }],
    ["published component beyond the pin", { feed: "new-component\n" }],
  ]) {
    await t.test(label, async (t) => {
      t.mock.method(console, "warn", () => {});
      const { run, read } = await fixture(t, { feed: "docker\n", saved, ...options });
      await run();
      assert.equal(await read(), saved);
      assert.equal(console.warn.mock.callCount(), 1);
    });
  }
});

test("sync cannot fall back to copy from a different pin", async (t) => {
  const saved = '{"featureCopyCommit":"1111111111111111111111111111111111111111"}\n';
  const { run, read } = await fixture(t, { feed: "docker\n", metadata: null, saved });
  await assert.rejects(run(), /Could not refresh .*docker\/feature\.toml returned HTTP 404/);
  assert.equal(await read(), saved);
});
