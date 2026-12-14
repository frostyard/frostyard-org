import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, appendFile, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { githubReleases } from "../../packages/product-pages/github-releases.mjs";
import { previewAccepted, reconcileReleases } from "../../packages/product-pages/release-discovery.mjs";
import { encodeSnapshot, localReleaseStorage } from "../../packages/product-pages/release-snapshots.mjs";
import { rulesVersion } from "../../packages/product-pages/rules.mjs";
import { allowlist, fixtureGitHub, image } from "./fixtures/product-releases.mjs";

const site = new URL("../../", import.meta.url);
const snapshots = ["src/data/extensions.json", "src/data/problem-stats.json"];
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), "product-releases-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const storagePath = join(root, "storage");
  const git = fixtureGitHub();
  const storage = localReleaseStorage(storagePath);
  const options = { allowlist, openProduct: githubReleases({ fetch: git.fetch }), storage, stagingParent: root };
  return { ...git, root, options, storage, storagePath, poll: overrides => reconcileReleases({ ...options, ...overrides }) };
}

async function acceptBaseline(primary, poll, marker, options) {
  primary.publish("v2.1.0", marker);
  const [first] = await poll(options);
  assert.equal(first.status, "advanced", first.reason);
  return first;
}

const pageAt = result => readFile(join(result.preview.client, result.route, "index.html"), "utf8");
const gitAtSite = (...args) => execFileSync("git", args, { cwd: site, encoding: "utf8" }).trim();

test("release discovery serves the highest eligible version from the verified stored bytes", async t => {
  const { primary, secondary, poll, calls, storage, storagePath, options } = await setup(t);
  const before = await Promise.all(snapshots.map(path => readFile(new URL(path, site))));
  const older = primary.publish("v2.9.11", "older-release-only");
  const chosen = primary.publish("v2.10.2", "released-frozencompass", { annotated: true });
  const draft = primary.publish("v2.12.0", "draft-only", { draft: true });
  const pre = primary.publish("v2.13.0", "prerelease-only", { prerelease: true });
  const unpublished = primary.publish("v2.14.0", "unpublished-only", { published: null });
  const dev = primary.publish("dev", "moving-dev");
  const major = primary.publish("v3.0.0", "unsupported-major");
  const short = primary.publish("v2.99", "missing-required-patch");
  primary.pages([older, draft, dev, short], [chosen, pre, unpublished, major]);
  secondary.publish("v1.4", "second-product-released");
  const [first, second] = await poll();
  assert.equal(first.status, "advanced", first.reason);
  assert.equal(second.status, "advanced", second.reason);
  const { provenance } = first.accepted;
  assert.equal(provenance.release.tag, "v2.10.2", "Select the highest eligible numeric release across all pages");
  assert.equal(provenance.commit, chosen.commit, "Peel annotated tags to the immutable commit");
  assert.equal(provenance.siteRevision, gitAtSite("rev-parse", "HEAD"));
  assert.match(provenance.rulesDigest, /^[0-9a-f]{64}$/);
  assert.equal(provenance.rulesVersion, rulesVersion);
  assert.deepEqual(provenance.sources, ["README.md"]);
  assert.deepEqual(provenance.release.assets, [chosen.packageName]);
  assert.deepEqual(provenance.channels, []);
  assert.equal(provenance.route, "/release-update-tool/");
  const stored = await storage.readSnapshot(provenance.contentDigest);
  assert.equal(sha256(stored), provenance.contentDigest, "The recorded digest identifies the stored bytes");
  const files = new Map(JSON.parse(stored));
  assert.deepEqual([...files.keys()], ["index.md", "status.md", "status.png"]);
  assert.equal(Buffer.from(files.get("index.md"), "base64").toString(), chosen.markdown);
  const html = await pageAt(first);
  assert.match(html, /released-frozencompass/);
  assert.match(html, /releases\/tag\/v2\.10\.2/);
  assert.match(html, new RegExp(`/blob/${chosen.commit}/README\\.md#L3`));
  assert.match(html, /site-privacy/);
  assert.doesNotMatch(html, /fixture-redirect|prerelease-only|older-release-only/);
  assert.deepEqual(await readFile(join(first.preview.client, first.route, "_assets/status.png")), image);
  assert.match(await pageAt(second), /second-product-released/);
  assert.equal(second.accepted.provenance.release.tag, "v1.4", "Allow a two-part release only where configured");
  assert.match(await pageAt(second), /\/README\.md#L3/);
  assert.ok(!calls.some(url => url.includes("default_branch") || url.includes("/main") ||
    url.endsWith(chosen.citationEntry.sha) || url.endsWith(chosen.unrelated.sha)), "Only read registered content and cited metadata");
  assert.ok(calls.every(url => url.startsWith("https://api.github.com/repos/example/")));
  await assert.rejects(access(join(first.preview.client, "old-update-tool/index.html")), { code: "ENOENT" });
  await assert.rejects(access(new URL("src/content/docs/release-update-tool/", site)), { code: "ENOENT" });
  assert.deepEqual(await Promise.all(snapshots.map(path => readFile(new URL(path, site)))), before);
  const beforeReplay = calls.length;
  const replayed = await previewAccepted({ ...options, product: allowlist[0], accepted: first.accepted });
  assert.equal(await readFile(join(replayed.client, first.route, "index.html"), "utf8"), html);
  assert.equal(calls.length, beforeReplay, "Replay the exact accepted snapshot with GitHub offline");
  primary.pages([major, pre, chosen], [unpublished, older, draft, short, dev]);
  chosen.release.published_at = "2026-12-05T12:00:00Z";
  const [repeat] = await poll({ storage: localReleaseStorage(storagePath) });
  assert.equal(repeat.status, "unchanged", "Suppress an advance on repeat delivery, reordered polls or timestamp changes");
  assert.deepEqual(repeat.accepted, first.accepted);
  primary.pages([draft, pre, unpublished]);
  const [noPublished] = await poll();
  assert.equal(noPublished.status, "retained");
  assert.deepEqual(noPublished.accepted, first.accepted, "Retain the accepted release when only unpublished releases remain");
});

test("first run falls back without eligible releases and rejects incomplete discovery", async t => {
  const { primary, secondary, poll, calls } = await setup(t);
  primary.publish("v2.1.0", "draft", { draft: true });
  primary.publish("v2.2.0", "pre", { prerelease: true });
  primary.publish("v2.3.0", "unpublished", { published: null });
  primary.publish("dev", "moving dev");
  const [first, second] = await poll();
  assert.equal(first.status, "fallback", "Use the editorial fallback before any stable publication");
  assert.equal(second.status, "fallback");
  assert.equal(first.route, "/docs/");
  assert.match(first.reason, /No eligible published release/);
  assert.ok(!calls.some(url => url.includes("/git/")), "Avoid opening source when there is no eligible release");
  primary.state.override.set("/releases", () => Response.json([], {
    headers: { Link: '<https://elsewhere.invalid/repos/example/update-tool/releases?page=2>; rel="next"' },
  }));
  assert.match((await poll())[0].reason, /pagination leaves the registered endpoint/);
  primary.state.override.set("/releases", () => Response.json([], {
    headers: { Link: '<https://api.github.com/repos/example/update-tool/releases?page=3>; rel="last"' },
  }));
  assert.match((await poll())[0].reason, /incomplete or out-of-order pagination/, "Reject an incomplete release listing");
  primary.state.override.delete("/releases");
  const malformed = secondary.publish("v1.2", "malformed");
  delete malformed.release.draft;
  assert.match((await poll())[1].reason, /Malformed or duplicate GitHub release/);
});

test("moved and older tags retain a persisted revision while the other product advances", async t => {
  const { primary, secondary, poll, storagePath } = await setup(t);
  const initial = primary.publish("v2.1.10", "original-good");
  const [first] = await poll();
  assert.equal(first.status, "advanced", first.reason);
  const older = primary.publish("v2.1.9", "older-patch");
  primary.pages([older]);
  primary.state.refs.delete(initial.release.tag_name);
  const [maintenance] = await poll();
  assert.match(maintenance.reason ?? "", /Older release v2\.1\.9/, "Diagnose an older numeric patch");
  assert.deepEqual(maintenance.accepted, first.accepted, "Do not regress to an older numeric patch");
  const followup = primary.publish("v2.2.0", "newer-but-held");
  primary.pages([followup, older]);
  primary.move(initial.release.tag_name, followup.commit);
  secondary.publish("v1.2", "healthy-sibling");
  const [held, sibling] = await poll({ storage: localReleaseStorage(storagePath) });
  assert.equal(held.status, "retained", "Detect a moved tag after its release row disappears");
  assert.match(held.reason, /Moved tag v2\.1\.10/);
  assert.deepEqual(held.accepted, first.accepted);
  assert.equal(sibling.status, "advanced", "A healthy sibling advances while another product fails");
  assert.match(await pageAt(sibling), /healthy-sibling/);
  primary.move(initial.release.tag_name, initial.commit);
  const [retried] = await poll();
  assert.equal(retried.status, "advanced", retried.reason);
  assert.notEqual(retried.accepted.provenance.contentDigest, first.accepted.provenance.contentDigest);
  assert.equal(retried.accepted.provenance.commit, followup.commit);
  assert.match(await pageAt(retried), /newer-but-held/);
});

test("fetch, validation, and storage failures preserve accepted state and allow recovery", async t => {
  const { primary, poll, storage, storagePath, options } = await setup(t);
  const first = await acceptBaseline(primary, poll, "stored-baseline");
  const assertRetained = async (reason, overrides) => {
    const [result] = await poll(overrides);
    assert.equal(result.status, "retained", result.reason);
    assert.match(result.reason, reason);
    assert.deepEqual(result.accepted, first.accepted);
    assert.deepEqual((await storage.readState(allowlist[0].repo)).accepted, first.accepted);
    return result;
  };
  primary.state.override.set("/releases", () => new Response("Try again", { status: 503 }));
  await assertRetained(/HTTP 503/);
  primary.state.override.delete("/releases");

  const wrong = primary.publish("v2.2.0", "invalid-markdown", { invalid: "<script>alert(1)</script>" });
  const treePath = `/git/trees/${wrong.contentTree}`;
  primary.state.override.set(treePath, () => Response.json({ ...primary.state.objects.get(treePath), truncated: true }));
  await assertRetained(/truncated tree/);
  primary.state.override.delete(treePath);
  const [invalid] = await poll();
  assert.match(invalid.reason ?? "", /without raw HTML/, "Apply the shared Markdown validator to released bytes");
  assert.deepEqual(invalid.accepted, first.accepted);
  const attempted = primary.publish("v2.3.0", "wrong-asset", { assets: ["another-package.deb"] });
  await assertRetained(/Use a download published on release v2\.3\.0/);
  primary.move(wrong.release.tag_name, attempted.commit);
  await assertRetained(/Moved tag v2\.2\.0/);
  primary.move(wrong.release.tag_name, wrong.commit);

  primary.publish("v2.4.0", "symlink", { symlink: true });
  await assertRetained(/Disallowed entry.*link\.md/);
  const good = primary.publish("v2.5.0", "recovered-release");
  const blobSha = primary.state.objects.get(`/git/trees/${good.contentTree}`).tree.find(row => row.path === "index.md").sha;
  const blobPath = `/git/blobs/${blobSha}`;
  primary.state.override.set(blobPath, () => Response.json({ ...primary.state.objects.get(blobPath), content: "" }));
  await assertRetained(/blob size or digest mismatch/);
  primary.state.override.delete(blobPath);
  await assertRetained(/storage unavailable/, {
    storage: { ...storage, putSnapshot: async () => { throw new Error("storage unavailable"); } },
  });
  const corruptRead = { ...storage, readSnapshot: async hash => hash === first.accepted.provenance.contentDigest
    ? storage.readSnapshot(hash) : Buffer.from("wrong stored bytes") };
  const [corrupt] = await poll({ storage: corruptRead });
  assert.match(corrupt.reason ?? "", /snapshot digest mismatch/, "Quarantine unexpected stored bytes before serving a preview");
  assert.equal(corrupt.preview, undefined);
  assert.deepEqual(corrupt.accepted, first.accepted);
  await assertRetained(/state unavailable/, {
    storage: { ...storage, async writeState(repo, state) {
      if (state.accepted?.revision !== first.accepted.revision) throw new Error("state unavailable");
      await storage.writeState(repo, state);
    } },
  });
  const [recovered] = await poll({ storage: localReleaseStorage(storagePath) });
  assert.equal(recovered.status, "advanced", recovered.reason);
  assert.equal(recovered.accepted.provenance.release.tag, good.release.tag_name);
  assert.equal(recovered.accepted.provenance.commit, good.commit);
  assert.match(await pageAt(recovered), /recovered-release/);
  assert.notEqual(recovered.accepted.provenance.contentDigest, first.accepted.provenance.contentDigest);
  const baseline = await previewAccepted({ ...options, product: allowlist[0], accepted: first.accepted });
  assert.match(await readFile(join(baseline.client, first.route, "index.html"), "utf8"), /stored-baseline/);
  await writeFile(join(storagePath, `snapshot-${first.accepted.provenance.contentDigest}.json`), "tampered");
  await assert.rejects(previewAccepted({ ...options, product: allowlist[0], accepted: first.accepted }), /snapshot digest mismatch/);
});

test("installation channel evidence can advance separately from the released source", async t => {
  const { primary, poll } = await setup(t);
  const aptRecord = version => {
    const index = `Package: update-tool\nVersion: ${version}\nFilename: pool/update-tool_${version}_amd64.deb\n`;
    const match = /^Package: update-tool\nVersion: ([^\n]+)\nFilename: pool\/update-tool_\1_amd64.deb$/m.exec(index);
    assert.ok(match, "The fixture APT index contains the named package artifact");
    return { channel: "apt", version: `v${match[1]}`, evidenceDigest: sha256(index) };
  };
  const shippedImage = { digest: `sha256:${sha256("fixture image")}`, packages: { "update-tool": "2.1.0" } };
  assert.match(shippedImage.digest, /^sha256:[0-9a-f]{64}$/);
  const imageEvidence = {
    channel: "image", version: `v${shippedImage.packages["update-tool"]}`,
    evidenceDigest: sha256(JSON.stringify(shippedImage)),
  };
  const apt = aptRecord("2.0.0");
  const first = await acceptBaseline(primary, poll, "release-page", { verifyChannels: async () => [imageEvidence, apt] });
  assert.deepEqual(first.accepted.provenance.channels, [apt, imageEvidence]);
  const [repeat] = await poll({ verifyChannels: async () => [apt, imageEvidence] });
  assert.equal(repeat.status, "unchanged");
  assert.deepEqual(repeat.accepted, first.accepted);
  const newApt = aptRecord("2.1.0");
  const [promoted] = await poll({ verifyChannels: async () => [newApt] });
  assert.equal(promoted.status, "advanced", promoted.reason);
  assert.deepEqual(promoted.accepted.provenance.channels, [newApt, imageEvidence], "Keep the last verified version of an absent channel");
  assert.deepEqual(promoted.accepted.provenance.release, first.accepted.provenance.release);
  assert.equal(promoted.accepted.provenance.contentDigest, first.accepted.provenance.contentDigest);
  assert.notEqual(promoted.accepted.revision, first.accepted.revision);
  const [older] = await poll({ verifyChannels: async () => [apt] });
  assert.equal(older.accepted.revision, promoted.accepted.revision, "Keep newer channel evidence when older evidence arrives");
});

test("repairs accepted bytes and holds when refresh cannot repair them", async t => {
  const { primary, poll, storage, storagePath } = await setup(t);
  const first = await acceptBaseline(primary, poll, "snapshot-repair");
  const { contentDigest } = first.accepted.provenance;
  const snapshot = join(storagePath, `snapshot-${contentDigest}.json`);
  const original = await readFile(snapshot);
  const state = await storage.readState(first.repo);
  await writeFile(snapshot, "corrupt snapshot");
  await assert.rejects(storage.putSnapshot(contentDigest, Buffer.from("bad write")),
    { message: "Snapshot write digest mismatch" }, "Reject bytes whose digest differs from the write key");
  primary.state.override.set("/releases", () => new Response(null, { status: 503 }));
  const [held] = await poll();
  assert.equal(held.status, "hold", "Hold the route when the accepted snapshot is unavailable");
  assert.equal(held.route, undefined);
  assert.match(held.reason, /HTTP 503.*Accepted snapshot unavailable/);
  assert.deepEqual(await storage.readState(first.repo), state);
  primary.state.override.delete("/releases");
  const [repaired] = await poll();
  assert.equal(repaired.status, "unchanged", "Repair corrupt snapshot bytes on an identical verified poll");
  assert.deepEqual(repaired.accepted, first.accepted);
  assert.deepEqual(await readFile(snapshot), original);
});

test("checks a paginated annotated tag history without re-peeling it", async t => {
  const { primary, poll, storage, calls } = await setup(t);
  const observed = Array.from({ length: 110 }, (_, n) => {
    const tag = `v2.0.${n}`;
    return [tag, primary.publish(tag, "old tag", { annotated: true }).commit];
  });
  await storage.writeState(allowlist[0].repo, { observed, accepted: null });
  const target = primary.publish("v2.1.0", "after annotated history", { annotated: true });
  primary.pages([target]);
  const [result] = await poll();
  const refs = calls.filter(url => url.includes("/git/ref/tags/") || url.includes("/git/tags/"));
  assert.equal(refs.length, 3, "Peel only the selected tag in a long annotated history");
  assert.equal(result.status, "advanced", result.reason);
  assert.equal(result.accepted.provenance.commit, target.commit);
  assert.equal(calls.filter(url => url.includes("/tags?per_page")).length, 2);
  assert.equal((await storage.readState(result.repo)).observed.length, 111);
  const lateTag = observed.at(-1)[0];
  primary.move(lateTag, target.commit);
  assert.match((await poll())[0].reason ?? "", /Moved tag v2\.0\.109/, "Check historical tags on later pages");
  primary.move(lateTag, observed.at(-1)[1]);
  primary.state.override.set("/git/ref/tags/v2.1.0", () =>
    Response.json({ ref: "refs/tags/v2.1.0", object: { type: "commit", sha: observed[0][1] } }));
  assert.match((await poll())[0].reason ?? "", /Inconsistent tag listing and peeled commit/, "Reject a selected ref inconsistent with the tag listing");
});

const rejectedFiles = [
  ["notes.txt", Buffer.from("release notes"), /regular lowercase Markdown/],
  ["image.svg", Buffer.from("ffd8ff", "hex"), /regular lowercase Markdown/],
  ["Start.md", Buffer.from("# Start"), /regular lowercase Markdown/],
  ["bad.png", Buffer.from("not PNG"), /match the file extension/],
];

function withProvenance(accepted, fields) {
  const provenance = { ...accepted.provenance, ...fields };
  return { provenance, revision: sha256(JSON.stringify(provenance)) };
}

test("guards release registration, provenance, and file types", async t => {
  const { primary, storage, poll, options } = await setup(t);
  const [product] = allowlist;
  for (const [registrations, message] of [
    [[{ ...product, repo: "example/../tool" }], "Invalid registered repository"],
    [[product, { ...product, repo: "EXAMPLE/update-tool" }], "Duplicate registered repository: EXAMPLE/update-tool"],
    [[{ ...product, directory: "website/../unregistered" }], "Invalid registered content directory for example/update-tool"],
    [[product, { ...allowlist[1], aliases: [product.prefix + "old/"] }], "Overlapping product route: /release-update-tool/old/"],
  ]) await assert.rejects(poll({ allowlist: registrations }), { message }, message);

  const open = githubReleases();
  assert.throws(() => open({ ...product, repo: "example/../tool" }),
    { message: "Invalid registered repository" }, "Reject invalid repository at the transport boundary");
  assert.throws(() => open({ ...product, directory: "website/../unregistered" }),
    { message: "Invalid registered content directory for example/update-tool" }, "Reject traversal at the transport boundary");

  const first = await acceptBaseline(primary, poll, "verified provenance");
  const { accepted } = first;
  const replay = (record, override = {}) => previewAccepted({ ...options, product, accepted: record, ...override });
  await assert.rejects(replay({ ...accepted, revision: "0".repeat(64) }),
    { message: "Invalid saved release provenance" }, "Reject a tampered accepted revision");
  await assert.rejects(replay(withProvenance(accepted, { rulesDigest: "0".repeat(64) })),
    { message: "Load the recorded product page rules to replay this preview." }, "Reject a replay under different rules");

  const stored = new Map(JSON.parse(await storage.readSnapshot(accepted.provenance.contentDigest))
    .map(([name, bytes]) => [name, Buffer.from(bytes, "base64")]));
  for (const [i, [path, data, fix]] of rejectedFiles.entries()) {
    primary.publish(`v2.2.${i}`, "invalid released entry", { extra: [path, data] });
    const [rejected] = await poll();
    const problem = new RegExp(`website/${path.replace(".", "\\.")}.*(?:${fix.source})`);
    assert.match(rejected.reason ?? "", problem, `Reject released ${path} with its path and remedy`);
    assert.deepEqual(rejected.accepted, accepted);
    const { bytes, contentDigest } = encodeSnapshot(new Map(stored).set(path, data));
    await assert.rejects(replay(withProvenance(accepted, { contentDigest }), { storage: { readSnapshot: async () => bytes } }),
      new RegExp(`website/${path.replace(".", "\\.")}.*(?:only Markdown|match the file extension)`),
      `Reject replayed ${path} with its path and remedy`);
  }
});

async function disposableCaller(root) {
  const checkout = join(root, "caller");
  gitAtSite("clone", "--shared", "-q", fileURLToPath(site), checkout);
  await symlink(fileURLToPath(new URL("node_modules", site)), join(checkout, "node_modules"));
  return checkout;
}

const releaseCaller = checkout => import(pathToFileURL(join(checkout, "packages/product-pages/release-discovery.mjs")));

test("reconciliation rejects a mismatched committed promoted rules digest", async t => {
  const { options, root } = await setup(t);
  const checkout = await disposableCaller(root);
  const path = join(checkout, "packages/product-pages/promoted-rules.json");
  const pin = JSON.parse(await readFile(path, "utf8"));
  await writeFile(path, JSON.stringify({ ...pin, rulesDigest: "0".repeat(64) }));
  execFileSync("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.com", "commit", "-qam",
    "test: pin a mismatched rules digest"], { cwd: checkout });
  const caller = await releaseCaller(checkout);
  await assert.rejects(caller.reconcileReleases(options), /Rules rulesDigest mismatch/,
    "Reconciliation must reject a mismatched promoted pin");
});

test("reconciliation renders the committed site with dirty source and public trees", async t => {
  const { primary, options, root } = await setup(t);
  const checkout = await disposableCaller(root);
  const dirtyDocs = join(checkout, "src/content/docs/release-update-tool");
  await mkdir(dirtyDocs);
  await writeFile(join(dirtyDocs, "index.md"), "Uncommitted route collision");
  await writeFile(join(checkout, "public/release-update-tool.txt"), "Uncommitted public collision");
  primary.publish("v2.1.0", "dirty-caller-release");
  const caller = await releaseCaller(checkout);
  let first;
  await assert.doesNotReject(async () => {
    [first] = await caller.reconcileReleases(options);
  }, "Reconciliation must tolerate dirty site source and public trees");
  assert.equal(first.status, "advanced", first.reason);
  assert.match(await pageAt(first), /dirty-caller-release/);
  await assert.rejects(access(join(first.preview.client, "release-update-tool.txt")), { code: "ENOENT" });
  await appendFile(join(checkout, "scripts/prose-rules.json"), "\n");
  await assert.rejects(caller.reconcileReleases(options), /Restore the pinned site checkout/,
    "Reconciliation must reject modified canonical rules");
});

test("saved preview uses its committed routes and files with a dirty caller", async t => {
  const { primary, poll, options, root } = await setup(t);
  const first = await acceptBaseline(primary, poll, "saved preview");
  const checkout = await disposableCaller(root);
  // Preserve a targeted revert of either module in the disposable caller.
  for (const name of ["preview.mjs", "validate.mjs"]) {
    await cp(new URL(`packages/product-pages/${name}`, site), join(checkout, "packages/product-pages", name));
  }
  await writeFile(join(checkout, "public/release-update-tool.txt"), "uncommitted collision");
  await writeFile(join(checkout, "public/dirty-marker.txt"), "uncommitted public bytes");
  const config = join(checkout, "astro.config.mjs");
  await writeFile(config, (await readFile(config, "utf8")).replace('"/cayo":', '"/release-update-tool":'));
  const caller = await releaseCaller(checkout);
  const redirects = join(checkout, "public/_redirects");
  await appendFile(redirects, "\n/release-update-tool/ /elsewhere/ 301\n");
  for (const deleted of [false, true]) {
    if (deleted) await rm(redirects);
    let result;
    await assert.doesNotReject(async () => {
      result = await caller.previewAccepted({ ...options, product: allowlist[0], accepted: first.accepted });
    }, `Validate routes against the saved site revision with ${deleted ? "missing" : "colliding"} caller redirects`);
    await assert.rejects(access(join(result.client, "dirty-marker.txt")), { code: "ENOENT" },
      "Render only committed site files from the saved revision");
    for (const path of [`${first.route}index.html`, "_redirects"]) {
      assert.deepEqual(await readFile(join(result.client, path)), await readFile(join(first.preview.client, path)));
    }
  }
});

test("holds unknown state and isolates render, write and cleanup failures", async t => {
  const { primary, secondary, poll, storage } = await setup(t);
  const first = await acceptBaseline(primary, poll, "render baseline");
  const state = await storage.readState(first.repo);
  const unknownState = readState => ({ ...storage, readState: repo => repo === first.repo ? readState() : storage.readState(repo) });
  secondary.publish("v1.1", "state sibling");
  for (const [readState, message, label] of [
    [() => { throw new Error("state read failed"); }, "state read failed", "Hold on a state read failure"],
    [() => ({ observed: ["malformed"], accepted: null }), "Invalid saved release state", "Hold on malformed state"],
  ]) {
    const [held, sibling] = await poll({ storage: unknownState(readState) });
    assert.equal(held.status, "hold", label);
    assert.equal(held.route, undefined);
    assert.equal(held.reason, message);
    assert.equal(sibling.status, message === "state read failed" ? "advanced" : "unchanged",
      "Reconcile the sibling when state is unknown");
    assert.deepEqual(await storage.readState(first.repo), state);
  }

  let cleanupCalls = 0;
  const removePreview = () => { cleanupCalls++; throw new Error("fixture cleanup failure"); };
  primary.publish("v2.2.0", "broken public anchor", { invalid: "[Missing anchor](/privacy#missing-public-heading)" });
  secondary.publish("v1.2", "render sibling");
  let result;
  await assert.doesNotReject(async () => { result = await poll({ removePreview }); }, "Contain render cleanup failure");
  const [broken, good] = result;
  assert.equal(broken.status, "retained", "Reject a candidate whose rendered public heading is missing");
  assert.match(broken.reason, /public-link.*missing-public-heading/, "Keep the render diagnostic when its cleanup fails");
  assert.deepEqual(broken.accepted, first.accepted);
  assert.equal(good.status, "advanced", "Keep reconciling after preview cleanup fails");
  primary.publish("v2.3.0", "write failure");
  secondary.publish("v1.3", "write sibling");
  const failedWrite = { ...storage, async writeState(repo, next) {
    if (repo === first.repo && next.accepted.revision !== first.accepted.revision) throw new Error("fixture state write failure");
    await storage.writeState(repo, next);
  } };
  await assert.doesNotReject(async () => { result = await poll({ storage: failedWrite, removePreview }); }, "Contain write cleanup failure");
  const [failed, sibling] = result;
  assert.equal(failed.reason, "fixture state write failure", "Keep the original outcome when write cleanup fails");
  assert.deepEqual(failed.accepted, first.accepted);
  assert.equal(sibling.status, "advanced");
  assert.equal(cleanupCalls, 2);
  assert.deepEqual((await storage.readState(first.repo)).accepted, first.accepted);
});
