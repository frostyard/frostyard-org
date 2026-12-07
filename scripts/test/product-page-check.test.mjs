import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { parse } from "yaml";
import { compatibility } from "../../packages/product-pages/compatibility.mjs";
import { producerCheck, producerInputs } from "../../packages/product-pages/producer-check.mjs";
import { renderReleased } from "../../packages/product-pages/released-check.mjs";
import { localReleaseStorage } from "../../packages/product-pages/release-snapshots.mjs";
import { git, promotedRules, siteRoot, verifyRules } from "../../packages/product-pages/rules-identity.mjs";

const run = promisify(execFile);
const cli = "packages/product-pages/cli.mjs";
const fixtureDirectory = "scripts/test/fixtures/product-page-check";
const releaseDirectory = join(siteRoot, fixtureDirectory, "releases");
const pins = JSON.parse(await readFile(join(releaseDirectory, "pins.json"), "utf8"));
const storage = localReleaseStorage(releaseDirectory);
const expectedDiagnostic = { path: "website/index.md", location: 6, rule: "prose" };
const prefix = "/fixture-tool/";

async function head(cwd) {
  return (await git(cwd, ["rev-parse", "HEAD"])).trim();
}

async function temporary(t) {
  const path = await mkdtemp(join(tmpdir(), "product-page-test-"));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

async function record(cwd, subject) {
  await git(cwd, ["add", "."]);
  await git(cwd, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.com", "commit", "-qm", subject]);
  return head(cwd);
}

function node(args, cwd = siteRoot) {
  return run(process.execPath, args, { cwd });
}

async function candidate(t, fixture) {
  const root = await temporary(t);
  await git(root, ["init", "-q"]);
  await cp(join(siteRoot, fixtureDirectory, fixture), root, { recursive: true });
  await writeFile(join(root, "astro.config.mjs"), 'throw new Error("executed product configuration");\n');
  await writeFile(join(root, "package.json"), '{"scripts":{"prepare":"exit 89"}}\n');
  const commit = await record(root, "test: record product fixture");
  return { candidateRoot: root, commit, repo: "example/fixture-tool", prefix };
}

function cliArgs(command, identity, input) {
  return [cli, command, "--site", identity.siteRevision, "--candidate", input.candidateRoot,
    "--repo", input.repo, "--commit", input.commit, "--prefix", input.prefix];
}

test("workflow reads only the exact event commit and runs only trusted code", async () => {
  const yaml = parse(await readFile(join(siteRoot, ".github/workflows/product-page-check.yml"), "utf8"));
  assert.deepEqual(yaml.on, { workflow_call: { inputs: yaml.on.workflow_call.inputs } });
  assert.deepEqual(yaml.permissions, { contents: "read" });
  const { check } = yaml.jobs;
  assert.equal(check.defaults.run["working-directory"], "trusted-site");
  assert.equal(check.permissions, undefined);
  assert.deepEqual(Object.keys(yaml.on.workflow_call.inputs), ["prefix", "fixture"]);
  const checkouts = check.steps.filter(step => step.uses?.startsWith("actions/checkout@"));
  assert.equal(checkouts.length, 2);
  assert.deepEqual(checkouts.map(step => step.with["persist-credentials"]), [false, false]);
  assert.equal(checkouts[0].with.repository, "frostyard/frostyard-org");
  assert.equal(checkouts[0].with.ref, "${{ job.workflow_sha }}");
  assert.equal(checkouts[1].with.repository, "${{ github.repository }}");
  assert.equal(checkouts[1].with.ref, "${{ steps.candidate.outputs.commit }}");
  assert.equal(checkouts[1].with.path, "product-candidate");
  assert.equal(checkouts[1].with["sparse-checkout"], "${{ steps.candidate.outputs.content }}");
  for (const step of check.steps) {
    if (step.uses) assert.match(step.uses, /^[^@]+@[0-9a-f]{40}$/);
    if (step.run) assert.match(step.run, /^node packages\/product-pages\/producer-workflow\.mjs(?: inputs)?$/);
  }
  const upload = check.steps.find(step => step.uses?.startsWith("actions/upload-artifact@"));
  assert.equal(upload.with.path, "${{ steps.page.outputs.preview }}");
  assert.equal(upload.with["if-no-files-found"], "error");

  const product = { GITHUB_REPOSITORY: "frostyard/example", GITHUB_SHA: "a".repeat(40), PRODUCT_PREFIX: prefix };
  for (const event of ["pull_request", "merge_group"]) {
    assert.deepEqual(producerInputs({ ...product, GITHUB_EVENT_NAME: event }),
      { repo: product.GITHUB_REPOSITORY, commit: product.GITHUB_SHA, prefix, fixture: undefined });
  }
  assert.throws(() => producerInputs({ ...product, GITHUB_EVENT_NAME: "pull_request_target" }), /pull_request or merge_group/);
  assert.throws(() => producerInputs({ ...product, GITHUB_EVENT_NAME: "pull_request", PRODUCT_FIXTURE: "banned" }), /restricted/);
  assert.throws(() => producerInputs({ ...product, GITHUB_EVENT_NAME: "pull_request", GITHUB_SHA: "main" }), /full lowercase commit SHA/);
  assert.throws(() => producerInputs({ ...product, GITHUB_EVENT_NAME: "pull_request", PRODUCT_PREFIX: "/../" }), /URL prefix/);
});

test("rejects a tampered rules digest and an unpinned revision", async () => {
  const identity = await promotedRules(await head(siteRoot));
  await assert.rejects(verifyRules({ ...identity, rulesDigest: "0".repeat(64) }), /Rules rulesDigest mismatch/);
  await assert.rejects(promotedRules("1".repeat(40)), /Rules siteRevision mismatch/);
});

test("local preview renders only tracked website bytes and cites the same commit", async t => {
  const identity = await promotedRules(await head(siteRoot));
  const inputs = await candidate(t, "good");
  await writeFile(join(inputs.candidateRoot, "website/index.md"), "Uncommitted robust changes.");
  await writeFile(join(inputs.candidateRoot, "UNTRACKED.md"), "Untracked.");
  const staged = await temporary(t);
  const { stdout, stderr } = await node([...cliArgs("preview", identity, inputs), "--output", staged]);
  assert.equal(stderr, "");
  const [, client] = /^Static preview: (.+)$/m.exec(stdout);
  const html = await readFile(join(client, "fixture-tool", "index.html"), "utf8");
  assert.match(html, /prints your machine name/);
  assert.ok(html.includes(`https://github.com/${inputs.repo}/blob/${inputs.commit}/README.md`));
  assert.match(html, /href="\/privacy"/);
  assert.doesNotMatch(html, /Uncommitted robust changes/);
  await assert.rejects(node(cliArgs("check", identity, { ...inputs, commit: "0".repeat(40) })),
    error => error.code === 2 && /HEAD does not match/.test(error.stderr));

  await symlink("../README.md", join(inputs.candidateRoot, "website/alias.md"));
  const wrongType = await record(inputs.candidateRoot, "test: add forbidden product symlink");
  await assert.rejects(node(cliArgs("check", identity, { ...inputs, commit: wrongType })),
    error => error.code === 1 && /website\/alias\.md:file: \[content-type\]/.test(error.stderr));
});

async function retainedCheckout(t) {
  const scratch = await temporary(t);
  const old = join(scratch, "retained");
  await git(siteRoot, ["clone", "--quiet", "--shared", siteRoot, old]);
  await symlink(join(siteRoot, "node_modules"), join(old, "node_modules"), "dir");
  const prosePath = join(old, "scripts/prose-rules.json");
  const prose = JSON.parse(await readFile(prosePath, "utf8"));
  const count = prose.rules.length;
  prose.rules = prose.rules.filter(rule => !new RegExp(rule.pattern, "iu").test("robust"));
  assert.equal(prose.rules.length, count - 1);
  await writeFile(prosePath, JSON.stringify(prose));
  const packagePath = join(old, "packages/product-pages/package.json");
  const metadata = JSON.parse(await readFile(packagePath, "utf8"));
  await writeFile(packagePath, JSON.stringify({ ...metadata, version: "0.9.0" }));
  const { stdout } = await node([cli, "identity"], old);
  const { rulesDigest, rulesVersion } = JSON.parse(stdout);
  await writeFile(join(old, "packages/product-pages/promoted-rules.json"), JSON.stringify({ rulesDigest, rulesVersion }));
  return { old, retained: { siteRevision: await record(old, "test: retain fixture rules before new phrase"),
    rulesDigest, rulesVersion } };
}

test("producer and released content agree while compatibility holds and then promotes", async t => {
  const site = await head(siteRoot);
  const identity = await promotedRules(site);
  const local = await candidate(t, "banned");
  const staged = await temporary(t);
  const fixture = name => ({ fixture: name, candidateRoot: siteRoot, repo: "frostyard/frostyard-org", commit: site, prefix });
  const workflow = await producerCheck(identity, fixture("banned"), { render: true, stagingParent: staged });
  assert.equal(workflow.rulesDigest, identity.rulesDigest);
  assert.equal(workflow.diagnostics.length, 1);
  const [diagnostic] = workflow.diagnostics;
  assert.deepEqual({ path: diagnostic.path, location: diagnostic.location, rule: diagnostic.rule }, expectedDiagnostic);

  const { formatDiagnostic } = await import("../../packages/product-pages/rules.mjs");
  await assert.rejects(node(cliArgs("check", identity, local)), error => error.code === 1 &&
    error.stdout.includes(identity.rulesDigest) && error.stderr.trim() === formatDiagnostic(diagnostic));

  const product = pins.registrations[0];
  const provenance = { ...pins.latest[product.repo], product };
  const released = await renderReleased(identity, provenance, { storage, stagingParent: staged });
  assert.equal(released.rulesDigest, workflow.rulesDigest);
  assert.deepEqual(released.diagnostics, workflow.diagnostics);

  const { old, retained } = await retainedCheckout(t);
  const replay = `
    import { readFile } from "node:fs/promises";
    import { join } from "node:path";
    import { renderReleased } from "./packages/product-pages/released-check.mjs";
    import { promotedRules } from "./packages/product-pages/rules-identity.mjs";
    import { localReleaseStorage } from "./packages/product-pages/release-snapshots.mjs";
    const [site, metadata, directory, stagingParent] = process.argv.slice(1);
    const identity = await promotedRules(site);
    const result = await renderReleased(identity, JSON.parse(metadata),
      { storage: localReleaseStorage(directory), stagingParent });
    console.log(await readFile(join(result.client, "fixture-tool/index.html"), "utf8"));
  `;
  const { stdout } = await node(["--input-type=module", "--eval", replay, retained.siteRevision,
    JSON.stringify(provenance), releaseDirectory, staged], old);
  assert.match(stdout, /the robust tool prints/);

  const fixtures = [{ inputs: fixture("good") }, { inputs: fixture("banned"), expectedDiagnostic }];
  const data = { retained, candidate: identity, registrations: pins.registrations, latest: pins.latest, fixtures };
  const requestFile = join(staged, "request.json");
  await writeFile(requestFile, JSON.stringify(data));
  const args = [cli, "compatibility", "--request", requestFile, "--snapshots", releaseDirectory, "--output", staged];
  const outcome = await node(args).then(result => ({ ...result, code: 0 }), error => error);
  assert.equal(outcome.stderr, "");
  const held = JSON.parse(outcome.stdout);
  assert.equal(held.compatible, false, "breaking prose must hold promotion");
  assert.equal(outcome.code, 1);
  const request = { ...data, storage, stagingParent: staged };
  assert.deepEqual(held.selected, retained);
  assert.deepEqual(held.products.map(report => [report.repo, report.ok]), [
    ["example/fixture-tool", false], ["example/second-tool", true],
  ]);
  assert.deepEqual(held.products[0].diagnostics, workflow.diagnostics);
  assert.ok(held.fixtures.every(report => report.ok));

  const second = pins.registrations[1].repo;
  const missing = await compatibility({ ...request, latest: { [second]: {
    ...pins.latest[second], contentDigest: "0".repeat(64),
  } } });
  assert.equal(missing.compatible, false);
  assert.match(missing.products[0].error, /Pin the latest published snapshot/);
  assert.match(missing.products[1].error, /Missing snapshot or snapshot digest mismatch/);
  await assert.rejects(compatibility({ ...request, fixtures: [] }), /passing and failing compatibility fixtures/);

  const permitted = await compatibility({ ...request, latest: { ...pins.latest, [product.repo]: pins.updated } });
  assert.equal(permitted.compatible, true);
  assert.deepEqual(permitted.selected, identity);
  assert.ok(permitted.products.every(report => report.ok));
});
