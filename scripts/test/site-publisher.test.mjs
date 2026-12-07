import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { parse } from "yaml";
import { digest, json, localReleaseStorage } from "../../packages/product-pages/release-snapshots.mjs";
import { cloudflareDeployment, markerFor } from "../lib/site-cloudflare.mjs";
import { publisherInputs } from "../lib/site-publisher-inputs.mjs";
import { publisherStorage, r2PublisherStorage, verifiedBytes } from "../lib/site-publisher-storage.mjs";
import { omitRejectedProduct, promoteGeneration, readPublisherState, recordBuildRejection, sealGeneration } from "../lib/site-promotion.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const sha = "1".repeat(40);
const rulesDigest = "2".repeat(64);
const stamp = new Date("2026-12-07T08:00:00Z");
const uuid = value => `00000000-0000-0000-0000-${String(value).padStart(12, "0")}`;
const rawStats = (weeks = []) => ({ schema: "frostyard.problem-stats-index/1", weeks, latest: null });
const workflow = async name => parse(await readFile(join(root, ".github/workflows", name), "utf8"));

function memory() {
  const objects = new Map();
  return {
    objects, storage: publisherStorage({
      get: async key => objects.get(key),
      put: async (key, bytes) => objects.set(key, Buffer.from(bytes)),
    }),
  };
}

function fakeDeployment() {
  const calls = [];
  let active = { id: uuid(1), versionId: uuid(2) };
  let uploadCount = 2;
  let postCount = 20;
  const api = {
    async active() { calls.push("active"); return active; },
    async upload(build) { calls.push(["upload", build.digest, build.buildDigest]); return uuid(++uploadCount); },
    async promote(versionId, manifestDigest) {
      calls.push(["promote", versionId, manifestDigest]);
      active = { id: uuid(++postCount), versionId };
      return active;
    },
    async verifyMarker({ digest }) { calls.push(["marker", digest]); },
  };
  return { calls, api };
}

async function generation(storage, { weeks = [], now = stamp, fail = false, durable = true,
  invalid = false, siteRevision = sha, products = [] } = {}) {
  const request = async url => {
    if (fail) throw new Error("fixture service offline");
    if (url.endsWith("/stats")) return Response.json(invalid ? { ...rawStats(weeks), untrusted: 3 } : rawStats(weeks));
    if (url.endsWith("/index")) return new Response("docker\n");
    if (url.endsWith("/docker/SHA256SUMS")) return new Response(`${"a".repeat(64)}  docker_1.2.3_amd64.raw\n`);
    throw new Error(`Unexpected fixture URL ${url}`);
  };
  const refresh = await publisherInputs(root, { request, now, storage });
  return sealGeneration({
    storage, now, durable,
    async collect(prior) {
      const { inputs, observations } = await refresh(prior);
      return { inputs: { ...inputs, siteRevision, rulesDigest, rulesVersion: "1.0.0", products }, observations };
    },
  });
}

const validated = ({ reference }) => ({ ...reference, buildDigest: digest(json(reference)) });
const promote = (storage, api, build, options = {}) => promoteGeneration({
  storage, deployment: () => api, build, durable: true, enabled: "true", credential: "fake",
  latestSite: async () => sha, ...options,
});

test("main push, hourly and weekly/manual stats all call the locked publisher; legacy hook remains", async () => {
  const [reconcile, weekly, publisher, ci] = await Promise.all(
    ["site-reconcile.yml", "stats-rebuild.yml", "site-publisher.yml", "ci.yml"].map(workflow));
  assert.deepEqual(reconcile.on.push.branches, ["main"]);
  assert.deepEqual(reconcile.on.schedule, [{ cron: "17 * * * *" }]);
  assert.deepEqual(weekly.on.schedule, [{ cron: "41 5 * * 1" }]);
  assert.ok(Object.hasOwn(weekly.on, "workflow_dispatch"));
  assert.equal(reconcile.jobs.reconcile.uses, "./.github/workflows/site-publisher.yml");
  assert.equal(weekly.jobs.reconcile.uses, reconcile.jobs.reconcile.uses);
  assert.ok(weekly.jobs.rebuild.steps[0].run.includes('curl --fail-with-body -sS -X POST "$STATS_DEPLOY_HOOK_URL"'));
  assert.equal(weekly.jobs.rebuild.if, undefined);
  assert.deepEqual(weekly.permissions, {});
  assert.ok(Object.hasOwn(ci.on, "pull_request"));
  assert.deepEqual(ci.permissions, { contents: "read" });
  const job = publisher.jobs.publish;
  assert.deepEqual(job.concurrency, { group: "frostyard-org-site-promotion", "cancel-in-progress": false });
  assert.match(job.if, /refs\/heads\/main/);
  assert.equal(job.steps[0].with.ref, "refs/heads/main");
  assert.deepEqual(job.steps.filter(step => step.env?.SITE_DEPLOY_TOKEN).map(step => step.run),
    ["node scripts/publish-site.mjs promote"]);
  assert.equal(job.steps.find(step => step.name === "Keep the sealed manifest").with.path,
    '${{ steps.seal.outputs.artifact }}');
});

test("all signals remain dormant without each promotion prerequisite", async () => {
  const { storage } = memory();
  const build = validated(await generation(storage));
  const { api, calls } = fakeDeployment();
  for (const source of ["push", "hourly", "weekly", "manual stats"]) {
    for (const missing of [{ enabled: "false" }, { credential: "" }, { durable: false }]) {
      const status = await promote(storage, api, build, missing);
      assert.equal(status, "dormant", source);
    }
  }
  assert.deepEqual(calls, []);
});

test("identical clocks do not advance content; stats alone advance; refresh failures retain exact bytes and age", async () => {
  const { storage } = memory();
  const first = await generation(storage);
  const later = new Date(+stamp + 60_000);
  const repeat = await generation(storage, { now: later });
  assert.deepEqual(repeat.reference, first.reference);
  const changed = await generation(storage, { now: later, weeks: ["2026-W45"] });
  assert.equal(changed.reference.generation, first.reference.generation + 1);
  assert.deepEqual(changed.manifest.catalog, first.manifest.catalog);
  assert.notEqual(changed.manifest.stats.digest, first.manifest.stats.digest);
  const bytes = await verifiedBytes(storage, changed.manifest.stats.digest);
  for (const failure of [{ fail: true }, { invalid: true }]) {
    const next = await generation(storage, { now: new Date(+later + 30_000), ...failure });
    assert.deepEqual(next.reference, changed.reference);
    assert.deepEqual(await verifiedBytes(storage, next.manifest.stats.digest), bytes);
    assert.deepEqual(next.observations.find(item => item.name === "stats"), {
      name: "stats", outcome: "refresh failed, retained validated snapshot", ageMs: 30_000,
    });
  }
});

test("product provenance and exact frozen bytes are bound to the manifest", async () => {
  const { objects, storage } = memory();
  const first = await generation(storage);
  const product = { repo: "example/product", accepted: { provenance: { commit: "3".repeat(40), contentDigest: rulesDigest } } };
  const next = await generation(storage, { products: [product] });
  assert.equal(next.reference.generation, first.reference.generation + 1);
  assert.deepEqual(next.manifest.products, [product]);
  const statsKey = `snapshots/${next.manifest.stats.digest}`;
  objects.set(statsKey, json({ invalid: true }));
  await assert.rejects(verifiedBytes(storage, next.manifest.stats.digest), /corrupt sealed bytes/);
  objects.set(`snapshots/${next.reference.digest}`, json({ ...next.manifest, products: [] }));
  const { api, calls } = fakeDeployment();
  await assert.rejects(promote(storage, api, validated(next)), /corrupt sealed bytes/);
  assert.deepEqual(calls, []);
});

test("older completion after newer is live makes zero deployment calls", async () => {
  const { storage } = memory();
  const older = validated(await generation(storage));
  const newer = validated(await generation(storage, { weeks: ["2026-W45"] }));
  const { calls, api } = fakeDeployment();
  assert.equal(await promote(storage, api, newer), "promoted");
  assert.deepEqual(calls.filter(call => Array.isArray(call)), [
    ["upload", newer.digest, newer.buildDigest], ["promote", uuid(3), newer.digest], ["marker", newer.digest],
  ]);
  assert.equal((await readPublisherState(storage)).live.deploymentId, uuid(21));
  calls.length = 0;
  assert.equal(await promote(storage, api, older), "superseded");
  assert.deepEqual(calls, []);
});

test("combined build rejection restores the preceding product in a new generation", async () => {
  const { storage } = memory();
  const choice = value => ({ repo: "example/product", route: "/product/", accepted: {
    revision: value.repeat(64), provenance: { product: { fallback: "/docs/product/" } },
  } });
  const prior = choice("a");
  const rejected = choice("b");
  const { api, calls } = fakeDeployment();
  const live = await generation(storage, { products: [prior] });
  await promote(storage, api, validated(live));
  const failed = await generation(storage, { products: [rejected] });
  calls.length = 0;
  await recordBuildRejection(storage, failed.reference);
  assert.equal((await readPublisherState(storage)).live.digest, live.reference.digest);
  assert.deepEqual(calls, []);
  const products = [rejected];
  assert.equal(await omitRejectedProduct(storage, sha, products), prior.repo);
  assert.deepEqual(products, [prior]);
  const restored = await generation(storage, { products });
  assert.equal(restored.reference.generation, failed.reference.generation + 1);
  assert.equal(await promote(storage, api, validated(restored)), "promoted");
  assert.equal(await omitRejectedProduct(storage, sha, [choice("c")]), undefined);
});

test("main moving during upload stops the traffic switch", async () => {
  const { storage } = memory();
  const build = validated(await generation(storage));
  const { calls, api } = fakeDeployment();
  let reads = 0;
  assert.equal(await promote(storage, api, build, { latestSite: async () => reads++ ? "a".repeat(40) : sha }), "superseded");
  assert.equal(calls.filter(call => call[0] === "promote").length, 0);
  assert.equal((await readPublisherState(storage)).inactive.digest, build.digest);
});

test("timeout after the switch records the active version on retry without uploading or switching again", async () => {
  const { storage } = memory();
  const build = validated(await generation(storage));
  const { calls, api } = fakeDeployment();
  const post = api.promote;
  api.promote = async (...args) => {
    assert.equal((await readPublisherState(storage)).pending.digest, build.digest);
    await post(...args);
    throw Error("fixture timeout");
  };
  await assert.rejects(promote(storage, api, build), /fixture timeout/);
  assert.equal((await readPublisherState(storage)).live, null);
  calls.length = 0;
  assert.equal(await promote(storage, api, build), "already live");
  assert.equal(calls.filter(call => call[0] === "promote" || call[0] === "upload").length, 0);
  const state = await readPublisherState(storage);
  assert.equal(state.pending, null);
  assert.equal(state.live.digest, build.digest);
  assert.equal(state.live.deploymentId, uuid(21));
});

test("an unresolved switch holds the writer, even after newer desired content is sealed", async () => {
  const { storage } = memory();
  const { calls, api } = fakeDeployment();
  const build = validated(await generation(storage));
  api.promote = async () => { throw Error("fixture timeout before response"); };
  await assert.rejects(promote(storage, api, build), /fixture timeout/);
  const newer = validated(await generation(storage, { weeks: ["2026-W45"] }));
  calls.length = 0;
  await assert.rejects(promote(storage, api, newer), /outcome is unresolved/);
  assert.deepEqual(calls, ["active"]);
});

test("R2 adapter persists across instances, verifies writes, and fails closed on storage errors", async () => {
  const settings = { account: "a".repeat(32), bucket: "fixture-publisher", accessKey: "fake", secretKey: "fake" };
  const objects = new Map();
  let dropState = false;
  let denied = false;
  const etag = data => `"${digest(data).slice(0, 32)}"`;
  const fakeAWS = async (command, args, { env }) => {
    assert.equal(command, "aws");
    assert.equal(args[args.indexOf("--endpoint-url") + 1], `https://${settings.account}.r2.cloudflarestorage.com`);
    assert.equal(args[args.indexOf("--bucket") + 1], settings.bucket);
    assert.equal(env.AWS_ACCESS_KEY_ID, settings.accessKey);
    const key = args[args.indexOf("--key") + 1];
    if (denied) throw Object.assign(Error("forbidden"), { stderr: "(AccessDenied)" });
    if (args[1] === "put-object") {
      const prior = objects.get(key);
      const conditional = prior ? "--if-match" : "--if-none-match";
      const index = args.indexOf(conditional);
      if (index < 0 || args[index + 1] !== (prior ? etag(prior) : "*")) {
        throw Object.assign(Error("changed"), { stderr: "(PreconditionFailed)" });
      }
      const bytes = await readFile(args[args.indexOf("--body") + 1]);
      if (!dropState || !key.startsWith("state/")) objects.set(key, bytes);
      return { stdout: JSON.stringify({ ETag: etag(bytes) }) };
    }
    if (!objects.has(key)) throw Object.assign(Error("absent"), { stderr: "(NoSuchKey)" });
    await writeFile(args.at(-1), objects.get(key));
    return { stdout: JSON.stringify({ ETag: etag(objects.get(key)) }) };
  };
  const first = await generation(r2PublisherStorage(settings, fakeAWS));
  const reopened = r2PublisherStorage(settings, fakeAWS);
  const delayed = r2PublisherStorage(settings, fakeAWS);
  const oldState = await delayed.readState("frostyard.org");
  const second = await generation(reopened, { weeks: ["2026-W45"] });
  await assert.rejects(delayed.writeState("frostyard.org", oldState), /R2 put-object failed/);
  assert.equal((await readPublisherState(reopened)).desired.generation, second.reference.generation);
  assert.equal(second.reference.generation, first.reference.generation + 1);
  dropState = true;
  await assert.rejects(generation(reopened, { weeks: ["2026-W46"] }), /state write could not be verified/);
  denied = true;
  await assert.rejects(generation(reopened), /R2 get-object failed/);
});

test("unconfigured runs use fresh local state and never treat a prior run as authoritative", async t => {
  const directory = await mkdtemp(join(tmpdir(), "site-publisher-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const first = await generation(localReleaseStorage(join(directory, "run-1")), { durable: false });
  const second = await generation(localReleaseStorage(join(directory, "run-2")), { durable: false, weeks: ["2026-W46"] });
  assert.equal(first.reference.generation, 1);
  assert.equal(second.reference.generation, 1);
  assert.notEqual(first.reference.digest, second.reference.digest);
  const script = await readFile(join(root, "scripts/publish-site.mjs"), "utf8");
  assert.match(script, /writeFile\(sealPath, json\(\{ reference, manifest, observations, durable: Boolean\(durable\) \}\)\)/);
  assert.match(script, /Nothing was recorded durably/);
});

test("Cloudflare adapter uploads only an inactive version, switches 100 percent and verifies the public marker", async t => {
  const directory = await mkdtemp(join(tmpdir(), "site-deployment-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const calls = [];
  const ref = { generation: 7, digest: rulesDigest };
  const active = { id: uuid(1), versions: [{ version_id: uuid(2), percentage: 100 }] };
  const api = cloudflareDeployment({ account: "a".repeat(32), token: "fake", directory, config: "config.json", wrangler: "fake" }, {
    async run(command, args, { env }) {
      assert.equal(command, "fake");
      assert.deepEqual(args.slice(0, 2), ["versions", "upload"]);
      assert.equal(args.at(-1), `Manifest ${ref.digest}`);
      assert.equal(dirname(env.WRANGLER_OUTPUT_FILE_PATH), directory);
      await writeFile(env.WRANGLER_OUTPUT_FILE_PATH, json({ type: "version-upload", worker_name: "frostyard-org", version_id: uuid(2) }));
    },
    async request(url, options) {
      calls.push([url, options.method]);
      if (url.startsWith("https://frostyard.org/")) return Response.json(markerFor(ref));
      if (options.method === "GET") return Response.json({ success: true, result: { deployments: [active] } });
      assert.deepEqual(JSON.parse(options.body).versions, active.versions);
      return Response.json({ success: true, result: active });
    },
  });
  assert.equal(await api.upload(ref), uuid(2));
  assert.deepEqual(await api.active(), { id: uuid(1), versionId: uuid(2) });
  assert.deepEqual(await api.promote(uuid(2), ref.digest), { id: uuid(1), versionId: uuid(2) });
  await api.verifyMarker({ ...ref, deploymentId: uuid(1) });
  assert.deepEqual(calls.map(([, method]) => method), ["GET", "POST", undefined]);
  assert.match(calls[2][0], /\/site-generation\.json\?deployment=/);
});
