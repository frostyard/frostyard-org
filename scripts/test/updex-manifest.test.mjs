import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { reconcileReleases } from "../../packages/product-pages/release-discovery.mjs";
import { localReleaseStorage } from "../../packages/product-pages/release-snapshots.mjs";
import { assembleReleasedSite } from "../../packages/product-pages/site-assembly.mjs";

import { extensionCatalogRoutes } from "../lib/extension-sources.mjs";
import { sectionHtml } from "../lib/release-page-checks.mjs";
import { textOf } from "../lib/site-files.mjs";

const site = new URL("../../", import.meta.url);
const product = {
  repo: "frostyard/updex", directory: "website", prefix: "/updex/",
  aliases: [], fallback: "/docs/tools/updex/", role: "guide",
  releaseLine: { major: 2, optionalPatch: false },
};
const sources = ["src/data/extensions.json", "src/data/problem-stats.json", "src/content/docs/docs/index.mdx"];
const localGuideUrl = new URL("src/content/docs/docs/tools/updex.md", site);
const verifiedCommit = "28f1b87e4102cb3654af51e268d60f49205203d6";
const expectedPins = ["/docs", "/docs/sysexts", ...[
  "1password", "1password-cli", "bitwarden", "chatgpt", "claude-desktop", "code-server",
  "coder", "debdev", "dev", "docker", "edge", "gitdesktop", "github-copilot", "himmelblau",
  "incus", "k3s", "lemonade", "localsend", "manage", "moonlight",
  "nix", "notesd", "obsidian", "paseo", "podman", "sunshine", "tailscale",
  "voxtype", "vscode",
].map(name => `/docs/sysexts/${name}`)].sort();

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

function command(script, directory, nodeArgs = [], cwd = site) {
  const args = [...nodeArgs, fileURLToPath(new URL(`scripts/${script}.mjs`, site))];
  if (directory) args.push("--assembled-dir", directory);
  const result = spawnSync(process.execPath, args, {
    cwd, encoding: "utf8",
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
  const landing = directory => readFile(join(directory, "dist/client/docs/index.html"), "utf8");
  await assembleReleasedSite(baseline, { ...options, build: async stage => {
    // Exercise the assembled publisher's npm command, including its config
    // argument and the check script copied into the staged checkout.
    const result = spawnSync("npm", ["run", "build:check", "--", "--config", "preview-config.mjs"], {
      cwd: stage, encoding: "utf8", env: { ...process.env, CI: "true", ASTRO_TELEMETRY_DISABLED: "1" },
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /^> astro build --config preview-config\.mjs$/m);
    assert.match(result.stdout, /^> node scripts\/check-search-index\.mjs$/m);
    const initialGate = gate(stage);
    assert.equal(initialGate.status, 0, initialGate.stderr);
    assert.match(initialGate.stdout, new RegExp(`^Checked ${extensionCatalogRoutes.length} extension Sources routes$`, "m"));
    assert.ok((await landing(stage)).includes(`/tree/${first.commit}`));
  } });

  const next = publish("v2.4.2", 2, { packageName: "updex-example-2.4.2-amd64.deb" });
  const updated = await discover();
  assert.equal(updated.status, "advanced", updated.reason);
  const assembled = await assembleReleasedSite(updated, options);
  const latestGate = gate(assembled);
  assert.equal(latestGate.status, 0, latestGate.stderr);
  assert.match(latestGate.stdout, /^Checked 31 verified Updex pins and 3 current Updex label locations\.$/m);
  t.diagnostic(`B6: ${latestGate.stdout.trim()}`);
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
      const selected = process.argv.includes("--assembled-dir");
      if ((selected && url.includes("/frostyard/updex/")) || !url.startsWith("https://api.github.com/repos/")) {
        throw new Error("Unexpected request " + url);
      }
      console.log("legacy release lookup " + url);
      return Response.json({ tag_name: "v99.0.0" });
    };
  `);
  const runDrift = () => command("check-release-drift", assembled, ["--import", preload], root);
  const drift = runDrift();
  assert.equal(drift.status, 1, drift.stderr);
  assert.match(drift.stdout, /legacy release lookup https:\/\/api\.github\.com\/repos\/frostyard\/firn\/releases\/latest/);
  const report = drift.stdout.split("Route  Verified  Selected  Owner  Status\n");
  assert.equal(report.length, 2, drift.stdout);
  const rows = report[1].trim().split("\n").slice(0, -1).sort();
  assert.equal(expectedPins.length, 31);
  assert.deepEqual(rows, expectedPins.map(route => `${route}  v2.4.1  v2.4.2  frostyard/frostyard-org  BEHIND`));
  const ordinaryDrift = command("check-release-drift", null, ["--import", preload]);
  assert.equal(ordinaryDrift.status, 1, ordinaryDrift.stderr);
  assert.match(ordinaryDrift.stdout, /legacy release lookup https:\/\/api\.github\.com\/repos\/frostyard\/updex\/releases\/latest/);
  t.diagnostic("B5: from outside the checkout, drift returned the exact 31 unique assembled pin rows. Ordinary drift used the Updex GitHub lookup.");

  await withChangedFile(join(assembled, "src/content/docs/docs/tools/firn.md"),
    text => text.replace(/(repo: frostyard\/firn\n  tag: )v[0-9.]+/, "$1v88.0.0"), () => {
      const result = runDrift();
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stdout, /^src\/content\/docs\/docs\/tools\/firn\.md +v88\.0\.0 +v99\.0\.0 +BEHIND$/m);
      t.diagnostic("B5: drift read the assembled-only Firn tag v88.0.0.");
    });

  function reject(message, blocker = "baseline") {
    const result = gate(assembled);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, message);
    const diagnostic = result.stderr.match(/^(?:AssertionError \[ERR_ASSERTION\]|Error): .+$/m)?.[0] ?? result.stderr.trim();
    t.diagnostic(`${blocker}: ${diagnostic}`);
  }

  const built = join(assembled, "dist/client");
  const catalog = join(built, "docs/sysexts/index.html");
  const guide = join(built, "updex/index.html");
  const docs = join(built, "docs/index.html");
  const status = join(built, "updex/status/index.html");
  const mutate = (blocker, path, change, message) => withChangedFile(path, change, () => reject(message, blocker));
  const addClaim = claim => html => html.replace('<h2 id="sources"', `<p>${claim}</p><h2 id="sources"`);
  const inInstall = change => html => {
    const section = sectionHtml(html, "install-updex-on-another-system");
    assert.ok(section, "Fixture must render the Updex install section");
    return html.replace(section, () => change(section));
  };

  const oldFirn = "https://github.com/frostyard/snosi/blob/main/docs/installing.md";
  const firnError = /\/updex\/status\/index\.html must use \/docs\/images\/install-update\/ for Firn media steps/;
  await mutate("Firn media links", status, addClaim(`<a href="${oldFirn}">Verify and write the Firn ISO</a>`), firnError);
  await mutate("Firn media citations", status, html => html.replace(/(<h2 id="sources"[^>]*>[\s\S]*?<\/h2>)/,
    `$1<p><a href="${oldFirn}#install-with-firn">Check the Firn checksum</a></p>`), firnError);

  await mutate("B1", join(built, "tools/index.html"), html => html.replace(">v2.4.2</a>", ">v2.4.1</a>"),
    /\/tools current Updex release label must link v2\.4\.2 and immutable commit/);
  await mutate("B1", guide, html => html.replace(`/tree/${next.commit}`, `/tree/${first.commit}`),
    /\/updex current Updex release label must link v2\.4\.2 and immutable commit/);
  await mutate("B1", docs, html => html.replace(/(<span[^>]*>Current Updex release[\s\S]*?<\/span>)/, "$1$1"),
    /\/docs must render exactly one current Updex release label/);
  await mutate("B1", catalog, addClaim("Current Updex release v2.4.2."),
    /\/docs\/sysexts must render no current Updex release label/);

  await mutate("B2", status, html => html.replaceAll('href="/docs/tools/igloo/"', 'href="/docs/tools/igloo"'),
    /\/updex\/status must render the docs navigation link \/docs\/tools\/igloo\//);
  await mutate("B2", status, html => html.replace("<header ", "<div ").replace("</header>", "</div>"),
    /\/updex\/status must render the Starlight header/);
  await mutate("B2", status, html => html.replace("<footer ", "<div ").replace("</footer>", "</div>"),
    /\/updex\/status must render the Starlight footer/);
  await mutate("B2", status, html => addClaim('<a href="/privacy">Privacy in the body</a>')(
    html.replace('href="/privacy"', 'href="/"')),
    /\/updex\/status must link \/privacy beside the Starlight footer/);
  await mutate("Retired redirect", join(built, "_redirects"), text => text.replace("/docs/apps/frostread/ /retired/ 301", "/docs/apps/frostread/ /frostmail/ 301"),
    /\/docs\/apps\/frostread\/ must redirect straight to \/retired\//);
  // Make the retired path resolvable to isolate the editorial link check.
  await mkdir(join(built, "docs/apps/frostread"));
  await mutate("B2", status, addClaim('<a href="/docs/apps/frostread/">Retired guide</a>'),
    /\/updex\/status\/index\.html must not link the removed guide \/docs\/apps\/frostread\//);
  await mutate("B2", status, addClaim("See T9876 for more."),
    /\/updex\/status must not name an internal planning ID/);

  await mutate("B3", guide, inInstall(section => {
    const lines = section.match(/<div class="ec-line"><div class="code">.*?<\/div><\/div>/g) ?? [];
    const checksum = lines.find(line => textOf(line).startsWith("sha256sum"));
    const attestation = lines.find(line => textOf(line).startsWith("gh attestation verify"));
    assert.ok(checksum && attestation && section.includes(checksum + attestation), "Fixture must show checksum then attestation");
    return section.replace(checksum + attestation, () => attestation + checksum);
  }), /\/updex install section must show download, checksum, attestation, install and version commands in order/);
  await mutate("B3", guide, inInstall(section => section.replaceAll('/releases/tag/v2.4.2"', '/releases/tag/v2.4.1"')),
    /\/updex install section must link the v2\.4\.2 release/);
  await mutate("B3", guide, inInstall(section => section + "<p>Package version 2.4.1.</p>"),
    /\/updex install section must show only the selected package version 2\.4\.2/);

  await mutate("B4", catalog, html => html.replace('/releases/tag/v2.4.1"', '/releases/tag/v2.4.2"'),
    /\/docs\/sysexts must link the verified Updex release v2\.4\.1 in Sources/);
  await mutate("B4", catalog, html => html.replace(`/tree/${verifiedCommit}`, `/tree/${next.commit}`),
    /\/docs\/sysexts must cite the verified Updex commit .* in Sources/);
  await mutate("B4", catalog,
    addClaim(`See <a href="https://github.com/frostyard/updex/blob/${next.commit}/docs/specs/cli-reference.md">CLI reference</a>.`),
    /\/docs\/sysexts has an incorrect verified Updex CLI citation/);

  await mutate("B7", docs, html => html.replace(">v2.4.1 CLI reference</a>", ">v2.4.2 CLI reference</a>"),
    /\/docs verified Updex citation text must match v2\.4\.1 for .* in Sources/);

  await mutate("B8", guide, addClaim("Updex has no rollback command."),
    /\/updex must not say that Updex has no rollback command/);
  await mutate("B8", guide, addClaim("The update timer is off by default."),
    /\/updex must not say that the update timer is off by default/);
  const fallback = join(built, "docs/tools/updex/index.html");
  await mutate("B8 fallback", fallback, addClaim("Updex has no rollback command."),
    /\/docs\/tools\/updex must not say that Updex has no rollback command/);
  await mutate("B8 fallback", fallback, addClaim("The update timer is off by default."),
    /\/docs\/tools\/updex must not say that the update timer is off by default/);
  await mutate("Extension Sources", catalog, html => {
    const withoutSync = html.replace(/href="https:\/\/github\.com\/frostyard\/frostyard-org\/blob\/[0-9a-f]{40}\/scripts\/sync-extensions\.mjs"/g, 'href="/docs/sysexts/"');
    assert.notEqual(withoutSync, html, "Fixture must contain the pinned sync citation");
    return withoutSync;
  }, /\/docs\/sysexts Sources must cite the catalog sync script/);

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

  await rename(status, `${status}.removed`);
  try {
    reject(/Imported route \/updex\/status is missing from the built site/);
  } finally {
    await rename(`${status}.removed`, status);
  }
  assert.deepEqual(await Promise.all(sources.map(path => readFile(new URL(path, site), "utf8"))), original);
});
