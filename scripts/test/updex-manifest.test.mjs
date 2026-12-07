import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { reconcileReleases } from "../../packages/product-pages/release-discovery.mjs";
import { localReleaseStorage } from "../../packages/product-pages/release-snapshots.mjs";
import { assembleReleasedSite } from "../../packages/product-pages/site-assembly.mjs";

const site = new URL("../../", import.meta.url);
const product = {
  repo: "frostyard/updex", directory: "website", prefix: "/updex/",
  aliases: [], fallback: "/docs/tools/updex/", role: "guide",
  releaseLine: { major: 2, optionalPatch: false },
};
const sources = ["src/data/extensions.json", "src/data/problem-stats.json", "src/content/docs/docs/index.mdx"];
const localGuideUrl = new URL("src/content/docs/docs/tools/updex.md", site);

function fixture(guide) {
  const records = [];
  const publish = (tag, id, { prerelease = false, packageName } = {}) => {
    const commit = String(id).repeat(40);
    const version = tag.slice(1);
    const asset = packageName ?? `frostyard-updex_${version}_amd64.deb`;
    const release = { id, tag_name: tag, draft: false, prerelease, published_at: `2026-12-0${id}T12:00:00Z` };
    const url = `https://github.com/${product.repo}/releases/tag/${tag}`;
    const [body, sources] = guide.split("\n## Sources\n");
    const releaseLinks = [];
    const pinnedSources = sources
      .replace(/\/tree\/([0-9a-f]{40})/g, "/commit/$1")
      .replace(/\[([^\]]+)\]\((https:\/\/github\.com\/frostyard\/updex\/(?:pull|releases)\/[^)]+)\)/g,
        (link, title) => { releaseLinks.push(`- ${link}`); return title; });
    const markdown = body
      .replace(/\nfollows:\n  repo: frostyard\/updex\n  tag: v2\.4\.1/, "")
      .replace("This guide follows Updex v2.4.1.", "")
      .replace(/## Install Updex on another system[\s\S]*?(?=## Catalogs)/, section => section
        .replace("https://github.com/frostyard/updex/releases/latest", url)
        .replaceAll("frostyard-updex_2.4.1_amd64.deb", asset)
        .replaceAll("v2.4.1", tag)
        .replace("should show `2.4.1`", `should show \`${version}\``))
      + `\n${releaseLinks.join("\n")}\n\n## Sources\n${pinnedSources}`;
    const files = new Map([
      ["index.md", Buffer.from(markdown)],
      ["status.md", Buffer.from("---\ntitle: Updex status\ndescription: Read the guide for lifecycle commands.\n---\n\n[Read the Updex guide](./index.md).\n\n## Sources\n\n- [Product README](../README.md)\n")],
    ]);
    records.push({ release, commit, asset, files });
    return { commit, asset };
  };
  const byTag = tag => records.find(item => item.release.tag_name === tag);
  const client = {
    listReleases: async () => records.map(item => item.release).reverse(),
    listTags: async () => new Map(records.map(({ release, commit }) => [release.tag_name, commit])),
    resolveTag: async tag => byTag(tag).commit,
    listAssets: async id => [records.find(item => item.release.id === id).asset, "checksums.txt"].map(name => ({ name, state: "uploaded" })),
    openCommit: async commit => ({
      readFiles: async () => records.find(item => item.commit === commit).files,
      sourceIsFile: async path => path === "README.md",
    }),
  };
  return { publish, client };
}

function command(script, directory, nodeArgs = []) {
  const result = spawnSync(process.execPath, [...nodeArgs, fileURLToPath(new URL(`scripts/${script}.mjs`, site)), "--assembled-dir", directory], {
    cwd: site, encoding: "utf8",
  });
  assert.ifError(result.error);
  return result;
}

async function withChangedFile(path, change, callback) {
  const original = await readFile(path, "utf8");
  const altered = change(original);
  assert.notEqual(altered, original, `Mutation must alter ${path}`);
  await writeFile(path, altered);
  try {
    callback();
  } finally {
    await writeFile(path, original);
  }
}

test("accepted Updex releases drive the full offline site gate and pinned dependency drift", async t => {
  const root = await mkdtemp(join(tmpdir(), "updex-manifest-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const original = await Promise.all(sources.map(path => readFile(new URL(path, site), "utf8")));
  const { publish, client } = fixture(await readFile(localGuideUrl, "utf8"));
  const options = { allowlist: [product], openProduct: () => client,
    storage: localReleaseStorage(join(root, "state")), stagingParent: root };
  const discover = async () => (await reconcileReleases(options))[0];
  const gate = directory => command("check-site", directory);
  const first = publish("v2.4.1", 1);
  const baseline = await discover();
  assert.equal(baseline.status, "advanced", baseline.reason);
  const initial = await assembleReleasedSite(baseline, options);
  const initialGate = gate(initial);
  assert.equal(initialGate.status, 0, initialGate.stderr);
  const landing = directory => readFile(join(directory, "dist/client/docs/index.html"), "utf8");
  assert.ok((await landing(initial)).includes(`/tree/${first.commit}`));

  const next = publish("v2.4.2", 2, { packageName: "updex-example-2.4.2-amd64.deb" });
  const updated = await discover();
  assert.equal(updated.status, "advanced", updated.reason);
  const assembled = await assembleReleasedSite(updated, options);
  const latestGate = gate(assembled);
  assert.equal(latestGate.status, 0, latestGate.stderr);
  t.diagnostic(latestGate.stdout.trim());
  assert.match(await landing(assembled), new RegExp(`/tree/${next.commit}`));

  publish("v2.5.0-dev", 3, { prerelease: true });
  const prerelease = await discover();
  assert.equal(prerelease.status, "unchanged", prerelease.reason);
  assert.deepEqual(prerelease.accepted, updated.accepted);
  assert.equal(gate(assembled).status, 0);
  t.diagnostic("v2.5.0-dev left accepted v2.4.2 unchanged");

  const preload = join(root, "offline.mjs");
  await writeFile(preload, `
    globalThis.fetch = async url => {
      if (url.includes("/frostyard/updex/") || !url.startsWith("https://api.github.com/repos/")) {
        throw new Error("Unexpected request " + url);
      }
      console.log("legacy release lookup " + url);
      return Response.json({ tag_name: "v99.0.0" });
    };
  `);
  const drift = command("check-release-drift", assembled, ["--import", preload]);
  assert.equal(drift.status, 1, drift.stderr);
  assert.match(drift.stdout, /legacy release lookup https:\/\/api\.github\.com\/repos\/frostyard\/firn\/releases\/latest/);
  const lag = drift.stdout.split("\n").filter(line => /  v2\.4\.1  v2\.4\.2  frostyard\/frostyard-org  BEHIND$/.test(line));
  assert.equal(lag.length, 34, drift.stdout);
  for (const route of ["/docs", "/docs/sysexts", "/docs/sysexts/manage"]) {
    assert(lag.some(line => line.startsWith(`${route}  `)), drift.stdout);
  }
  t.diagnostic(`${lag.length} retained pins behind selected v2.4.2, including ${lag[0]}`);

  function reject(message) {
    const result = gate(assembled);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, message);
    t.diagnostic(result.stderr.match(/^(?:AssertionError \[ERR_ASSERTION\]|Error): .+$/m)?.[0] ?? result.stderr.trim());
  }

  const built = join(assembled, "dist/client");
  const catalog = join(built, "docs/sysexts/index.html");
  await withChangedFile(catalog, html => html.replace(
    /\/blob\/28f1b87e4102cb3654af51e268d60f49205203d6\/docs\/specs\/cli-reference\.md/g,
    `/blob/${next.commit}/docs/specs/cli-reference.md`,
  ), () => reject(/\/docs\/sysexts must cite the verified Updex CLI reference/));
  await withChangedFile(join(built, "updex/index.html"), html => html.replace(/<pre\b[\s\S]*?<\/pre>/g, block => block.replaceAll("attestation", "withdrawn")),
    () => reject(/\/updex install section must show exactly one `gh attestation verify` command/));
  await withChangedFile(join(built, "docs/index.html"), html => html.replace(">v2.4.2</a>", ">v2.4.1</a>"),
    () => reject(/\/docs current Updex release label must link v2\.4\.2 and immutable commit/));
  await withChangedFile(join(built, "docs/index.html"), html => html.replace(`/tree/${next.commit}`, `/tree/${first.commit}`),
    () => reject(/\/docs current Updex release label must link v2\.4\.2 and immutable commit/));
  await withChangedFile(join(assembled, "src/content/docs/docs/sysexts/docker.mdx"),
    text => text.replace(/\nfollows:\n  repo: frostyard\/updex\n  tag: v2\.4\.1/, ""),
    () => reject(/\/docs\/sysexts\/docker must declare Updex follows metadata/));
  await withChangedFile(join(assembled, "src/data/released-product.json"), text => text.replace(next.asset, first.asset),
    () => reject(/\/updex install section must download the package and checksum assets published on v2\.4\.2/));
  await withChangedFile(join(assembled, "src/data/released-product.json"), text => text.replace('"tag":"v2.4.2"', '"tag":"dev"'),
    () => reject(/Malformed released product manifest/));

  const status = join(built, "updex/status/index.html");
  await rename(status, `${status}.removed`);
  try {
    reject(/Imported route \/updex\/status is missing from the built site/);
  } finally {
    await rename(`${status}.removed`, status);
  }
  assert.deepEqual(await Promise.all(sources.map(path => readFile(new URL(path, site), "utf8"))), original);
});
