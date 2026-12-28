import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { parse } from "yaml";

const workflows = new URL("../../.github/workflows/", import.meta.url);
const retired = ["site-publisher.yml", "site-reconcile.yml"];
const hook = "${{ secrets.STATS_DEPLOY_HOOK_URL }}";

test("the stats workflow only requests the existing Workers Builds build", async () => {
  const weekly = parse(await readFile(new URL("stats-rebuild.yml", workflows), "utf8"));
  assert.deepEqual(weekly.on, { schedule: [{ cron: "41 5 * * 1" }], workflow_dispatch: null });
  assert.deepEqual(weekly.permissions, {});
  assert.deepEqual(Object.keys(weekly.jobs), ["rebuild"]);
  assert.equal(weekly.jobs.rebuild.if, undefined);
  const [step] = weekly.jobs.rebuild.steps;
  assert.equal(weekly.jobs.rebuild.steps.length, 1);
  assert.deepEqual(step.env, { STATS_DEPLOY_HOOK_URL: hook });
  assert.ok(step.run.includes('curl --fail-with-body -sS -X POST "$STATS_DEPLOY_HOOK_URL" -o "$answer"'));
});

test("no workflow defines or calls the retired publisher", async () => {
  const names = (await readdir(workflows)).filter(name => /\.ya?ml$/.test(name));
  for (const name of retired) {
    assert.ok(!names.includes(name), `${name} still exists`);
  }
  for (const name of names) {
    const source = await readFile(new URL(name, workflows), "utf8");
    assert.doesNotMatch(source, /site-(publisher|reconcile)\.ya?ml|scripts\/publish-site\.mjs/, name);
  }
});
