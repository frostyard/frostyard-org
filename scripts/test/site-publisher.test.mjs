import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { parse } from "yaml";
import { publish } from "../publish-site.mjs";
import { digest, json } from "../../packages/product-pages/release-snapshots.mjs";
import { cloudflareDeployment, markerFor } from "../lib/site-cloudflare.mjs";
import { inputPaths, publisherInputs } from "../lib/site-publisher-inputs.mjs";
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
  invalid = false, version = "1.2.3", siteRevision = sha, products = [] } = {}) {
  const request = async url => {
    if (fail) throw new Error("fixture service offline");
    if (url.endsWith("/stats")) return Response.json(invalid ? { ...rawStats(weeks), untrusted: 3 } : rawStats(weeks));
    if (url.endsWith("/index")) return new Response("docker\n");
    if (url.endsWith("/docker/SHA256SUMS")) return new Response(`${"a".repeat(64)}  docker_${version}_amd64.raw\n`);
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
  assert.deepEqual(weekly.jobs.reconcile.permissions, { contents: "read" }, "weekly caller grants contents read");
  assert.ok(Object.hasOwn(ci.on, "pull_request"));
  assert.deepEqual(ci.permissions, { contents: "read" });
  const job = publisher.jobs.publish;
  assert.doesNotMatch(JSON.stringify(job.env ?? {}), /\brunner\./, "runner context is unavailable in job env");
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
  const catalog = await generation(storage, { now: later, weeks: ["2026-W45"], version: "1.2.4" });
  assert.equal(catalog.reference.generation, changed.reference.generation + 1);
  assert.deepEqual(catalog.manifest.stats, changed.manifest.stats);
  assert.equal(JSON.parse(await verifiedBytes(storage, catalog.manifest.catalog.digest)).extensions[0].version, "1.2.4");
  const unchanged = await generation(storage, { now: new Date(+later + 10_000), weeks: ["2026-W45"], version: "1.2.4" });
  assert.deepEqual(unchanged.reference, catalog.reference);
  const bytes = await verifiedBytes(storage, changed.manifest.stats.digest);
  for (const failure of [{ fail: true }, { invalid: true }]) {
    const next = await generation(storage, { now: new Date(+later + 30_000), version: "1.2.4", ...failure });
    assert.deepEqual(next.reference, catalog.reference);
    assert.deepEqual(await verifiedBytes(storage, next.manifest.stats.digest), bytes);
    assert.deepEqual(next.observations.find(item => item.name === "stats"), {
      name: "stats", outcome: "refresh failed, retained validated snapshot", ageMs: 30_000,
    });
  }
});

test("publisher drops retired extensions from a fresh index and an offline saved snapshot", async () => {
  const { storage } = memory();
  const retired = ["frostmarks", "lodge", "maild", "pilothouse", "porterd", "readd"];
  const notes = { name: "notesd", label: "Frostnotes notesd", version: "0.4.0" };
  const old = json({
    source: "https://repository.frostyard.org/ext/index", updatedAt: stamp.toISOString(),
    extensions: [notes, ...retired.map(name => ({ name, label: name, version: "1.0.0" }))],
  });
  const prior = { catalog: { digest: digest(old) } };
  await storage.putSnapshot(prior.catalog.digest, old);
  const later = new Date(+stamp + 60_000);
  const requests = [];
  const request = async url => {
    requests.push(url);
    if (url.endsWith("/index")) return new Response(["notesd", ...retired].join("\n"));
    if (url.endsWith("/notesd/SHA256SUMS")) return new Response(`${"a".repeat(64)}  notesd_0.4.0_amd64.raw\n`);
    throw new Error(`Unexpected fixture URL ${url}`);
  };
  for (const fetch of [request, async () => { throw new Error("offline"); }]) {
    const refresh = await publisherInputs(root, { request: fetch, now: later, storage });
    const { inputs: { catalog } } = await refresh(prior);
    assert.notEqual(catalog.digest, prior.catalog.digest);
    assert.equal(catalog.observedAt, stamp.toISOString());
    assert.deepEqual(JSON.parse(await verifiedBytes(storage, catalog.digest)).extensions, [notes]);
  }
  assert.deepEqual(requests.filter(url => url.endsWith("/SHA256SUMS")), ["https://repository.frostyard.org/ext/notesd/SHA256SUMS"]);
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

test("M02 desired generation changing during upload prevents a traffic switch", async () => {
  const { storage } = memory();
  const build = validated(await generation(storage));
  const { calls, api } = fakeDeployment();
  const write = storage.writeState;
  let newer;
  storage.writeState = async (key, state) => {
    await write(key, state);
    if (state.inactive && !newer) {
      storage.writeState = write;
      newer = await generation(storage, { weeks: ["2026-W45"] });
    }
  };
  assert.equal(await promote(storage, api, build), "superseded");
  assert.deepEqual(calls, ["active", ["upload", build.digest, build.buildDigest]]);
  const state = await readPublisherState(storage);
  assert.deepEqual(state.desired, newer.reference);
  assert.equal(state.inactive.digest, build.digest);
  assert.equal(state.pending, null);
  assert.equal(state.live, null);
});

test("M07 and M08 foreign active version and changes between reads block traffic switching", async () => {
  const { storage } = memory();
  const first = validated(await generation(storage));
  const { calls, api } = fakeDeployment();
  await promote(storage, api, first);
  const next = validated(await generation(storage, { weeks: ["2026-W45"] }));
  const live = (await readPublisherState(storage)).live;
  for (const during of [false, true]) {
    calls.length = 0;
    api.active = async () => {
      calls.push("active");
      return { id: live.deploymentId, versionId: during && calls.length === 1 ? live.versionId : uuid(99) };
    };
    await assert.rejects(promote(storage, api, next), during ? /Active deployment changed/ : /differs from the publisher/);
    assert.deepEqual(calls, during ? ["active", ["upload", next.digest, next.buildDigest], "active"] : ["active"]);
    const state = await readPublisherState(storage);
    assert.deepEqual(state.live, live);
    assert.equal(state.pending, null);
    assert.equal(state.inactive.digest, during ? next.digest : first.digest);
  }
});

test("M10 a promotion response at baseline or for another version keeps the intent", async () => {
  for (const atBaseline of [true, false]) {
    const { storage } = memory();
    const build = validated(await generation(storage));
    const { calls, api } = fakeDeployment();
    api.promote = async versionId => {
      calls.push("post");
      return atBaseline ? { id: uuid(1), versionId } : { id: uuid(21), versionId: uuid(99) };
    };
    await assert.rejects(promote(storage, api, build), /Unexpected deployment response/);
    assert.deepEqual(calls, ["active", ["upload", build.digest, build.buildDigest], "active", "post"]);
    const state = await readPublisherState(storage);
    assert.equal(state.pending.versionId, uuid(3));
    assert.equal(state.pending.baseline, uuid(1));
    assert.equal(state.live, null);
  }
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

test("M09 an unresolved switch holds the writer, even after newer desired content is sealed", async () => {
  const { storage } = memory();
  const { calls, api } = fakeDeployment();
  const build = validated(await generation(storage));
  api.promote = async () => { throw Error("fixture timeout before response"); };
  await assert.rejects(promote(storage, api, build), /fixture timeout/);
  const newer = validated(await generation(storage, { weeks: ["2026-W45"] }));
  const pending = (await readPublisherState(storage)).pending;
  for (const versionId of [uuid(2), pending.versionId]) {
    calls.length = 0;
    api.active = async () => { calls.push("active"); return { id: pending.baseline, versionId }; };
    await assert.rejects(promote(storage, api, newer), /outcome is unresolved/);
    assert.deepEqual(calls, ["active"]);
    const state = await readPublisherState(storage);
    assert.deepEqual(state.pending, pending);
    assert.equal(state.live, null);
  }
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

async function publisherFixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "site-publisher-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const schema = "public/schemas/problem-report/v1.json";
  for (const path of [schema, ...Object.values(inputPaths)]) {
    await mkdir(join(directory, dirname(path)), { recursive: true });
    await copyFile(join(root, path), join(directory, path));
  }
  const env = { RUNNER_TEMP: directory, GITHUB_OUTPUT: join(directory, "output"), GITHUB_STEP_SUMMARY: join(directory, "summary") };
  const path = (...parts) => join(directory, "site-publisher", ...parts);
  const { storage } = memory();
  const fixture = { head: sha, main: sha, mutate: null, discoveries: 0, storageReads: 0, commands: [], checkError: null };
  const step = name => publish(name, {
    env, rootPath: directory, gitCommand: async (_, [command]) => command === "ls-remote" ? fixture.main : fixture.head,
    rulesFor: async () => ({ siteRevision: sha, rulesDigest, rulesVersion: "1.0.0" }),
    request: async () => { throw Error("fixture feed unavailable"); },
    discover: async () => { fixture.discoveries++; return []; },
    storageFor: () => ({ ...storage, readSnapshot: async hash => { fixture.storageReads++; return storage.readSnapshot(hash); } }),
    run: async (executable, args) => {
      fixture.commands.push([executable, ...args]);
      if (executable === "node" && args[0] === join(directory, "scripts/check-site.mjs") && fixture.checkError) {
        throw fixture.checkError;
      }
      if (executable === "npm") {
        const client = join(directory, "dist/client");
        await mkdir(client, { recursive: true });
        await copyFile(join(directory, "public/site-generation.json"), join(client, "site-generation.json"));
        if (fixture.mutate) await writeFile(join(directory, fixture.mutate), "{}");
      }
      return { stdout: "", stderr: "" };
    },
  });
  return { directory, env, path, fixture, step };
}

test("M30 and M32 collect emits only the current run's manifest and truthful no-storage notice", async t => {
  const { env, path, fixture, step } = await publisherFixture(t);
  fixture.main = "3".repeat(40);
  await assert.rejects(step("collect"), /Main moved before collection/);
  assert.equal(fixture.discoveries, 0);
  await assert.rejects(readFile(env.GITHUB_OUTPUT), { code: "ENOENT" });
  fixture.main = sha;
  await step("collect");
  const artifact = path("sealed-generation.json");
  await assert.doesNotReject(readFile(artifact), "manifest artifact must exist");
  const seal = JSON.parse(await readFile(artifact));
  assert.equal(seal.manifest.generation, 1);
  assert.equal(seal.manifest.siteRevision, sha);
  assert.equal(seal.durable, false);
  await assert.doesNotReject(readFile(env.GITHUB_OUTPUT), "artifact output must exist");
  assert.equal(await readFile(env.GITHUB_OUTPUT, "utf8"), `artifact=${artifact}\n`);
  assert.match(await readFile(env.GITHUB_STEP_SUMMARY, "utf8"), /Nothing was recorded durably/);
  assert.equal(fixture.storageReads, 0);
});

test("publisher validates the rendered site before writing the build receipt", async t => {
  const { directory, path, fixture, step } = await publisherFixture(t);
  await step("collect");
  await step("build");
  assert.deepEqual(fixture.commands, [
    ["npm", "run", "build:check"],
    ["node", join(directory, "scripts/check-site.mjs")],
  ]);
  assert.ok(JSON.parse(await readFile(path("validated-build.json"))).buildDigest);
});

test("publisher propagates a site check failure and leaves no build receipt", async t => {
  const { path, fixture, step } = await publisherFixture(t);
  await step("collect");
  fixture.checkError = new Error("fixture site check failed");
  await assert.rejects(step("build"), fixture.checkError);
  await assert.rejects(readFile(path("validated-build.json")), { code: "ENOENT" });
});

test("M31, M33 and M34 build and promotion enforce the seal, checkout, bytes and marker", async t => {
  const { env, path, fixture, step } = await publisherFixture(t);
  Object.assign(env, {
    PUBLISHER_R2_ACCOUNT_ID: "fake", PUBLISHER_R2_BUCKET: "fake", PUBLISHER_R2_ACCESS_KEY_ID: "fake",
    PUBLISHER_R2_SECRET_ACCESS_KEY: "fake", SITE_PROMOTION_ENABLED: "true", SITE_DEPLOY_TOKEN: "fake",
  });
  await step("collect");
  for (const [file, error] of [
    [inputPaths.catalog, /Build modified a sealed input/],
    ["dist/client/site-generation.json", /Build did not render the sealed generation marker/],
  ]) {
    fixture.mutate = file;
    await assert.rejects(step("build"), error, file);
    await assert.rejects(readFile(path("validated-build.json")), { code: "ENOENT" });
  }
  fixture.mutate = null;
  await step("build");
  const file = path("validated-build.json");
  const build = JSON.parse(await readFile(file));
  fixture.storageReads = 0;
  for (const changed of [{ digest: rulesDigest }, { generation: 2 }, { buildDigest: rulesDigest }]) {
    await writeFile(file, json({ ...build, ...changed }));
    await assert.rejects(step("promote"), /Validated build does not match the sealed inputs/, JSON.stringify(changed));
  }
  await writeFile(file, json(build));
  fixture.head = "3".repeat(40);
  await assert.rejects(step("promote"), /Validated build does not match the sealed inputs/, "checkout");
  fixture.head = sha;
  await writeFile(path("dist/client/added"), "unexpected bytes");
  await assert.rejects(step("promote"), /Validated build does not match the sealed inputs/, "output tree");
  assert.equal(fixture.storageReads, 0);
});

test("first stats failure seals a truthful placeholder and holds promotion before any deployment call", async () => {
  const { storage } = memory();
  const { api, calls } = fakeDeployment();
  const held = await generation(storage, { fail: true });
  assert.deepEqual(held.observations.find(item => item.name === "stats"), {
    name: "stats", outcome: "refresh failed, using stats placeholder", ageMs: undefined,
  });
  assert.equal(await promote(storage, api, validated(held)), "held: no validated statistics snapshot");
  assert.deepEqual(calls, []);
  const placeholder = JSON.parse(await verifiedBytes(storage, held.manifest.stats.digest));
  for (const partial of [{ stats: rawStats() }, { fetchedAt: stamp.toISOString() }]) {
    const bytes = json({ ...placeholder, ...partial });
    await storage.putSnapshot(digest(bytes), bytes);
    const incomplete = await sealGeneration({ storage, now: stamp, durable: true, collect: async () => ({
      inputs: { ...held.manifest, stats: { ...held.manifest.stats, digest: digest(bytes) } }, observations: [],
    }) });
    assert.equal(await promote(storage, api, validated(incomplete)), "held: no validated statistics snapshot");
    assert.deepEqual(calls, []);
  }
  assert.equal((await readPublisherState(storage)).inactive, null);
  assert.equal(await promote(storage, api, validated(await generation(storage))), "promoted");
});

test("M23 and M25 Cloudflare adapter uploads only an inactive version, switches 100 percent and verifies the public marker", async t => {
  const directory = await mkdtemp(join(tmpdir(), "site-deployment-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const calls = [];
  const ref = { generation: 7, digest: rulesDigest };
  const active = { id: uuid(1), versions: [{ version_id: uuid(2), percentage: 100 }] };
  let marker = markerFor(ref);
  const api = cloudflareDeployment({ account: "a".repeat(32), token: "fake", directory, config: "config.json", wrangler: "fake" }, {
    sleep: async () => {},
    async run(command, args, { env }) {
      assert.equal(command, "fake");
      assert.deepEqual(args.slice(0, 2), ["versions", "upload"]);
      assert.equal(args.at(-1), `Manifest ${ref.digest}`);
      assert.equal(dirname(env.WRANGLER_OUTPUT_FILE_PATH), directory);
      await writeFile(env.WRANGLER_OUTPUT_FILE_PATH, json({ type: "version-upload", worker_name: "frostyard-org", version_id: uuid(2) }));
    },
    async request(url, options) {
      calls.push([url, options.method]);
      if (url.startsWith("https://frostyard.org/")) return Response.json(marker);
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
  calls.length = 0;
  active.versions[0].percentage = 50;
  await assert.rejects(api.active(), /at 100 percent/);
  assert.deepEqual(calls.map(([, method]) => method), ["GET"]);
  calls.length = 0;
  active.versions[0].percentage = 100;
  active.versions.push({ version_id: uuid(3), percentage: 0 });
  await assert.rejects(api.active(), /single active Cloudflare Worker version/);
  assert.deepEqual(calls.map(([, method]) => method), ["GET"]);
  for (const wrong of [{ manifestDigest: sha }, { generation: 8 }]) {
    calls.length = 0;
    marker = { ...markerFor(ref), ...wrong };
    await assert.rejects(api.verifyMarker({ ...ref, deploymentId: uuid(1) }), /marker does not match/);
    assert.equal(calls.length, 5);
    assert.ok(calls.every(([url, method]) => url.startsWith("https://frostyard.org/") && method === undefined));
  }
});
