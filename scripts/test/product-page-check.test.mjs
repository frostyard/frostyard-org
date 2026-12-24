import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { appendFile, cp, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { promisify } from "node:util";
import { parse } from "yaml";
import { producerCheck, producerInputs } from "../../packages/product-pages/producer-check.mjs";
import { renderReleased } from "../../packages/product-pages/released-check.mjs";
import { localReleaseStorage } from "../../packages/product-pages/release-snapshots.mjs";
import { git, readRulesIdentity, siteRoot } from "../../packages/product-pages/rules-identity.mjs";

const run = promisify(execFile);
const cli = "packages/product-pages/cli.mjs";
const fixtureDirectory = "scripts/test/fixtures/product-page-check";
const releaseDirectory = join(siteRoot, fixtureDirectory, "releases");
const pins = JSON.parse(await readFile(join(releaseDirectory, "pins.json"), "utf8"));
const storage = localReleaseStorage(releaseDirectory);
const identity = await readRulesIdentity({ committed: true });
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

async function siteCheckout(t) {
  const checkout = join(await temporary(t), "site");
  await git(siteRoot, ["clone", "--quiet", "--shared", siteRoot, checkout]);
  await symlink(join(siteRoot, "node_modules"), join(checkout, "node_modules"), "dir");
  return checkout;
}

const siteModule = (checkout, name) => import(pathToFileURL(join(checkout, "packages/product-pages", `${name}.mjs`)));
const fixture = name => ({ fixture: name, candidateRoot: siteRoot, repo: "frostyard/frostyard-org",
  commit: identity.siteRevision, prefix });

async function record(cwd, subject) {
  await git(cwd, ["add", "."]);
  await git(cwd, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.com", "commit", "-qm", subject]);
  return head(cwd);
}

function node(args, cwd = siteRoot, env = process.env) {
  return run(process.execPath, args, { cwd, env });
}

const outcome = promise => promise.then(result => ({ ...result, code: 0 }), error => error);
const workflowPath = "packages/product-pages/producer-workflow.mjs";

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

test("workflow uploads valid previews with the expected artifact contract", async () => {
  const yaml = parse(await readFile(join(siteRoot, ".github/workflows/product-page-check.yml"), "utf8"));
  const upload = yaml.jobs.check.steps.find(step => step.uses?.startsWith("actions/upload-artifact@"));
  assert.equal(upload.if, "steps.page.outputs.preview != ''", "Upload is enabled when a preview exists");
  assert.equal(upload.with.name, "product-page-preview");
  assert.equal(upload.with.path, "${{ steps.page.outputs.preview }}");
  assert.equal(upload.with["if-no-files-found"], "error");
  assert.equal(upload.with["retention-days"], 7, "Keep preview artifacts for seven days");
});

test("site PR workflow calls both producer fixtures with read-only access", async () => {
  const yaml = parse(await readFile(join(siteRoot, ".github/workflows/product-page-fixtures.yml"), "utf8"));
  assert.deepEqual(yaml.on, { pull_request: null });
  assert.deepEqual(yaml.permissions, { contents: "read" });
  const call = fixture => ({
    uses: "./.github/workflows/product-page-check.yml", with: { prefix, fixture },
  });
  assert.deepEqual(yaml.jobs, { valid: call("good"), banned: call("banned") }, "Run both distinct site PR fixture cases");
});

test("workflow inputs subprocess rejects pull_request_target without writing outputs", async t => {
  const output = join(await temporary(t), "github-output");
  await writeFile(output, "");
  const result = await outcome(node([workflowPath, "inputs"], siteRoot, {
    ...process.env, GITHUB_OUTPUT: output, GITHUB_EVENT_NAME: "pull_request_target",
    GITHUB_REPOSITORY: "frostyard/example", GITHUB_SHA: "a".repeat(40), PRODUCT_PREFIX: prefix,
  }));
  assert.equal(result.code, 1, "The workflow subprocess must fail for disallowed events");
  assert.match(result.stderr, /Call the product page workflow from pull_request or merge_group/);
  assert.equal(await readFile(output, "utf8"), "");
});

test("workflow completion handles valid, banned and mismatched results", async t => {
  const { producerCheck } = await siteModule(await siteCheckout(t), "producer-check");
  const staged = await temporary(t);
  const goodInputs = await candidate(t, "good");
  await cp(join(siteRoot, "scripts/test/fixtures/product-pages/website/status.png"),
    join(goodInputs.candidateRoot, "website/status.png"));
  goodInputs.commit = await record(goodInputs.candidateRoot, "test: add a tracked fixture image");
  const good = await producerCheck(identity, goodInputs, { render: true, stagingParent: staged });
  const banned = await producerCheck(identity, await candidate(t, "banned"));

  const program = `
    import { completeProducerCheck } from "./${workflowPath}";
    const [result, fixture, output] = process.argv.slice(1);
    await completeProducerCheck(JSON.parse(result), { fixture, output });
  `;
  async function finish(result, fixture = "") {
    const output = join(await temporary(t), "github-output");
    await writeFile(output, "");
    const command = await outcome(node(["--input-type=module", "--eval", program, JSON.stringify(result), fixture, output]));
    return { ...command, output: await readFile(output, "utf8") };
  }

  const valid = await finish(good);
  assert.equal(valid.code, 0);
  assert.equal(valid.output, `preview=${join(good.client, "**")}\n`);
  assert.match(valid.stdout, /^Product page files: 2$/m, "Report the validated file count");
  const linked = await finish({ ...good, diagnostics: [{ ...banned.diagnostics[0], rule: "public-link",
    fix: "Use an existing public destination." }] });
  assert.equal(linked.code, 1, "Public-link diagnostics must fail even when a preview exists");
  assert.equal(linked.output, "", "A failed public-link check must not expose preview output");
  const rejected = await finish(banned);
  assert.equal(rejected.code, 1, "Ordinary banned content must fail the workflow");
  assert.match(rejected.stderr, /^website\/index\.md:6: \[prose\] "robust"/m);
  assert.equal(rejected.output, "");
  const expected = await finish(banned, "banned");
  assert.equal(expected.code, 0);
  assert.match(expected.stdout, /rejected the banned fixture/);
  assert.equal(expected.output, "");
  const [diagnostic] = banned.diagnostics;
  const mismatches = {
    count: [diagnostic, diagnostic],
    path: [{ ...diagnostic, path: "website/other.md" }],
    location: [{ ...diagnostic, location: 7 }],
    rule: [{ ...diagnostic, rule: "public-link" }],
    message: [{ ...diagnostic, fix: "Use another word." }],
  };
  for (const [field, diagnostics] of Object.entries(mismatches)) {
    const mismatch = await finish({ ...banned, diagnostics }, "banned");
    assert.equal(mismatch.code, 1, `The banned fixture must reject an unexpected ${field}`);
    assert.match(mismatch.stderr, /must fail at website\/index\.md:6 with the expected prose diagnostic/);
    assert.equal(mismatch.output, "");
  }
});

test("rejects a tampered rules digest and an unpinned revision", async t => {
  const { promotedRules, verifyRules } = await siteModule(await siteCheckout(t), "rules-identity");
  await promotedRules(identity.siteRevision);
  await assert.rejects(verifyRules({ ...identity, rulesDigest: "0".repeat(64) }), /Rules rulesDigest mismatch/);
  await assert.rejects(promotedRules("1".repeat(40)), /Rules siteRevision mismatch/);
});

test("local preview renders only tracked website bytes and cites the same commit", async t => {
  const checkout = await siteCheckout(t);
  const inputs = await candidate(t, "good");
  await writeFile(join(inputs.candidateRoot, "website/index.md"), "Uncommitted robust changes.");
  await writeFile(join(inputs.candidateRoot, "UNTRACKED.md"), "Untracked.");
  const staged = await temporary(t);
  const { stdout, stderr } = await node([...cliArgs("preview", identity, inputs), "--output", staged], checkout);
  assert.equal(stderr, "");
  assert.match(stdout, /^Product page files: 1$/m);
  const [, client] = /^Static preview: (.+)$/m.exec(stdout);
  const html = await readFile(join(client, "fixture-tool", "index.html"), "utf8");
  assert.match(html, /prints your machine name/);
  assert.ok(html.includes(`https://github.com/${inputs.repo}/blob/${inputs.commit}/README.md`));
  assert.match(html, /href="\/privacy"/);
  assert.doesNotMatch(html, /Uncommitted robust changes/);
  await assert.rejects(node(cliArgs("check", identity, { ...inputs, commit: "0".repeat(40) }), checkout),
    error => error.code === 2 && /HEAD does not match/.test(error.stderr));

  await symlink("../README.md", join(inputs.candidateRoot, "website/alias.md"));
  const wrongType = await record(inputs.candidateRoot, "test: add forbidden product symlink");
  await assert.rejects(node(cliArgs("check", identity, { ...inputs, commit: wrongType }), checkout),
    error => error.code === 1 && /website\/alias\.md:file: \[content-type\]/.test(error.stderr));
});

async function retainedCheckout(t) {
  const old = await siteCheckout(t);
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
  const checkout = await siteCheckout(t);
  const { compatibility } = await siteModule(checkout, "compatibility");
  const local = await candidate(t, "banned");
  const staged = await temporary(t);
  const workflow = await producerCheck(identity, fixture("banned"), { render: true, stagingParent: staged });
  assert.equal(workflow.rulesDigest, identity.rulesDigest);
  assert.equal(workflow.diagnostics.length, 1);
  const [diagnostic] = workflow.diagnostics;
  assert.deepEqual({ path: diagnostic.path, location: diagnostic.location, rule: diagnostic.rule }, expectedDiagnostic);

  const { formatDiagnostic } = await import("../../packages/product-pages/rules.mjs");
  await assert.rejects(node(cliArgs("check", identity, local), checkout), error => error.code === 1 &&
    error.stdout.includes(identity.rulesDigest) && error.stderr.trim() === formatDiagnostic(diagnostic));

  const product = pins.registrations[0];
  const provenance = { ...pins.latest[product.repo], product };
  const released = await renderReleased(identity, provenance, { storage, stagingParent: staged });
  assert.equal(released.rulesDigest, workflow.rulesDigest);
  assert.deepEqual(released.diagnostics, workflow.diagnostics);

  const { old, retained } = await retainedCheckout(t);
  const { promotedRules } = await siteModule(old, "rules-identity");
  const { renderReleased: renderRetained } = await siteModule(old, "released-check");
  const replay = await renderRetained(await promotedRules(retained.siteRevision), provenance, { storage, stagingParent: staged });
  assert.match(await readFile(join(replay.client, "fixture-tool/index.html"), "utf8"), /the robust tool prints/);

  const fixtures = [{ inputs: fixture("good") }, { inputs: fixture("banned"), expectedDiagnostic }];
  const data = { retained, candidate: identity, registrations: pins.registrations, latest: pins.latest, fixtures };
  const requestFile = join(staged, "request.json");
  await writeFile(requestFile, JSON.stringify(data));
  const args = [cli, "compatibility", "--request", requestFile, "--snapshots", releaseDirectory, "--output", staged];
  const result = await outcome(node(args, checkout));
  assert.equal(result.stderr, "");
  const held = JSON.parse(result.stdout);
  assert.equal(held.compatible, false, "breaking prose must hold promotion");
  assert.equal(result.code, 1);
  assert.equal(held.productCount, 2);
  assert.equal(held.fixtureCount, 2);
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

  const cleanStage = await temporary(t);
  const permitted = await compatibility({ ...request, stagingParent: cleanStage,
    latest: { ...pins.latest, [product.repo]: pins.updated } });
  assert.equal(permitted.compatible, true);
  assert.deepEqual(permitted.selected, identity);
  assert.ok(permitted.products.every(report => report.ok && !("cleanupError" in report)));
  assert.deepEqual(await readdir(cleanStage), [], "Successful cleanup removes both preview directories");
});

test("a preview cleanup failure keeps the complete compatibility JSON but holds promotion", async t => {
  const checkout = await siteCheckout(t);
  const staged = await temporary(t);
  const [first, second] = pins.registrations;
  const retained = { ...identity, rulesVersion: "0.9.0" };
  const data = {
    retained, candidate: identity, registrations: pins.registrations,
    latest: { ...pins.latest, [first.repo]: pins.updated },
    fixtures: [{ inputs: fixture("good") }, { inputs: fixture("banned"), expectedDiagnostic }],
  };
  const request = join(await temporary(t), "request.json");
  await writeFile(request, JSON.stringify(data));

  // Fail only the first removal of a completed preview, not the renderer's own cleanup.
  const denied = "EACCES: fixture denied preview removal";
  const preload = `
    import { syncBuiltinESMExports } from "node:module";
    import fs from "node:fs/promises";
    import { basename, dirname } from "node:path";
    const rm = fs.rm;
    let failed = false;
    fs.rm = async (path, options) => {
      if (!failed && dirname(path) === ${JSON.stringify(staged)} && basename(path).startsWith("product-pages-")) {
        failed = true;
        throw Object.assign(new Error(${JSON.stringify(denied)}), { code: "EACCES" });
      }
      return rm(path, options);
    };
    syncBuiltinESMExports();
  `;
  const result = await outcome(node([`--import=data:text/javascript,${encodeURIComponent(preload)}`,
    cli, "compatibility", "--request", request, "--snapshots", releaseDirectory, "--output", staged], checkout));
  assert.equal(result.code, 1, result.stderr || "Failed cleanup alone must hold promotion");
  assert.equal(result.stderr, "");
  const report = JSON.parse(result.stdout);
  assert.equal(report.compatible, false);
  assert.deepEqual(report.selected, retained);
  assert.equal(report.productCount, 2);
  assert.equal(report.fixtureCount, 2);
  assert.deepEqual(report.products, [
    { repo: first.repo, commit: pins.updated.commit, contentDigest: pins.updated.contentDigest,
      diagnostics: [], ok: false, cleanupError: denied },
    { repo: second.repo, commit: pins.latest[second.repo].commit, contentDigest: pins.latest[second.repo].contentDigest,
      diagnostics: [], ok: true },
  ]);
  assert.deepEqual(report.fixtures.map(({ fixture, ok }) => [fixture, ok]), [["good", true], ["banned", true]]);
  assert.equal((await readdir(staged)).length, 1, "Only the failed cleanup leaves a preview directory");
});

test("assembly accepts dirty site sources but requires a clean pinned rules checkout", async t => {
  const checkout = await siteCheckout(t);
  const { promotedRules } = await siteModule(checkout, "rules-identity");
  const assemble = () => promotedRules(identity.siteRevision, { forAssembly: true });
  await appendFile(join(checkout, "astro.config.mjs"), "\n");
  assert.deepEqual(await assemble(), identity, "Use the committed site source during assembly");

  const rulesPath = join(checkout, "scripts/prose-rules.json");
  const rules = await readFile(rulesPath);
  await appendFile(rulesPath, "\n");
  await assert.rejects(assemble(), /Restore the pinned site checkout/, "Reject changes to the rules");
  await writeFile(rulesPath, rules);

  const ignored = "packages/product-pages/.env.fixture";
  await writeFile(join(checkout, ignored), "example runtime bytes");
  const { stdout } = await run("git", ["check-ignore", "--", ignored], { cwd: checkout });
  assert.equal(stdout.trim(), ignored);
  await assert.rejects(assemble(), /Restore the pinned site checkout/, "Reject ignored files in the rules directory");
});

test("the CLI refuses modified rules and ignored runtime files", async t => {
  const checkout = await siteCheckout(t);
  const args = cliArgs("check", identity, await candidate(t, "good"));
  const rulesPath = join(checkout, "scripts/prose-rules.json");
  const rules = await readFile(rulesPath);
  await appendFile(rulesPath, "\n");
  await assert.rejects(node(args, checkout), error => error.code === 2 &&
    /Rules rulesDigest mismatch/.test(error.stderr), "Reject modified canonical rules in the CLI");
  await writeFile(rulesPath, rules);

  const ignored = "public/.env.fixture";
  await writeFile(join(checkout, ignored), "example runtime bytes");
  const { stdout } = await run("git", ["check-ignore", "--", ignored], { cwd: checkout });
  assert.equal(stdout.trim(), ignored);
  await assert.rejects(node(args, checkout), error => error.code === 2 &&
    /Restore the pinned site checkout/.test(error.stderr), "Reject ignored runtime files in the CLI");
});

test("fixture failures hold promotion even when every product passes", async t => {
  const { compatibility } = await siteModule(await siteCheckout(t), "compatibility");
  const retained = { ...identity, rulesVersion: "0.9.0" };
  const data = {
    retained, candidate: identity, registrations: pins.registrations,
    latest: { ...pins.latest, [pins.registrations[0].repo]: pins.updated },
    fixtures: [
      { inputs: fixture("banned"), expectedDiagnostic: { ...expectedDiagnostic, location: 7 } },
      { inputs: fixture("banned") },
    ],
    storage, stagingParent: await temporary(t),
  };
  const held = await compatibility(data);
  assert.deepEqual(held.products.map(row => row.ok), [true, true]);
  assert.deepEqual(held.fixtures.map(row => row.ok), [false, false], "Both mismatched fixture verdicts must fail");
  assert.equal(held.compatible, false, "Fixture failures alone must hold promotion");
  assert.deepEqual(held.selected, retained);

  const empty = await compatibility({ ...data, registrations: [], latest: {}, fixtures: [
    { inputs: fixture("good") }, { inputs: fixture("banned"), expectedDiagnostic },
  ] });
  assert.equal(empty.compatible, true);
  assert.equal(empty.productCount, 0, "Report zero enrolled products");
  assert.equal(empty.fixtureCount, 2, "Report the number of evaluated fixtures");
});
