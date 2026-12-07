import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { printCheck, producerCheck } from "./producer-check.mjs";
import { promotedRules, readRulesIdentity } from "./rules-identity.mjs";

function argumentsFor(names) {
  const options = Object.fromEntries(names.map(name => [name, { type: "string" }]));
  return parseArgs({ args: process.argv.slice(3), options }).values;
}

async function main() {
  const command = process.argv[2];
  if (command === "identity") {
    argumentsFor([]);
    console.log(JSON.stringify(await readRulesIdentity()));
    return 0;
  }
  if (command === "compatibility") {
    const { request, snapshots, output } = argumentsFor(["request", "snapshots", "output"]);
    const [{ compatibility }, { localReleaseStorage }] = await Promise.all([
      import("./compatibility.mjs"), import("./release-snapshots.mjs"),
    ]);
    const data = JSON.parse(await readFile(request, "utf8"));
    const report = await compatibility({ ...data, storage: localReleaseStorage(snapshots), stagingParent: output });
    console.log(JSON.stringify(report, null, 2));
    return report.compatible ? 0 : 1;
  }
  if (!["check", "preview"].includes(command)) {
    throw new Error("Use identity, check, preview, or compatibility. See docs/product-page-checks.md.");
  }
  const { site, candidate, repo, commit, prefix, output } =
    argumentsFor(["site", "candidate", "repo", "commit", "prefix", "output"]);
  const identity = await promotedRules(site);
  const result = await producerCheck(identity, { candidateRoot: candidate, repo, commit, prefix },
    { render: command === "preview", stagingParent: output });
  await printCheck(result);
  return result.diagnostics.length ? 1 : 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
