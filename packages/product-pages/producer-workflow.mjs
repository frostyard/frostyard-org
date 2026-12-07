import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFile } from "node:fs/promises";
import { join } from "node:path";
import { fixtureRoot } from "./check-inputs.mjs";
import { printCheck, producerCheck, producerInputs } from "./producer-check.mjs";
import { promotedRules, siteRoot } from "./rules-identity.mjs";

try {
  const inputs = producerInputs(process.env);
  if (process.argv[2] === "inputs") {
    await appendFile(process.env.GITHUB_OUTPUT,
      `commit=${inputs.commit}\ncontent=/${fixtureRoot(inputs.fixture)}website\n`);
  } else {
    const identity = await promotedRules(process.env.SITE_REVISION);
    execFileSync("npm", ["ci", "--ignore-scripts"], { cwd: siteRoot, stdio: "inherit" });
    const result = await producerCheck(identity, { ...inputs, candidateRoot: process.env.CANDIDATE_ROOT },
      { render: true, stagingParent: process.env.RUNNER_TEMP });
    // Candidate diagnostics are plain text, even if a filename contains workflow command syntax.
    const marker = randomUUID();
    console.log(`::stop-commands::${marker}`);
    try {
      await printCheck(result);
    } finally {
      console.log(`::${marker}::`);
    }

    if (inputs.fixture === "banned") {
      const [entry] = result.diagnostics;
      if (result.diagnostics.length !== 1 || entry.path !== "website/index.md" ||
          entry.location !== 6 || entry.rule !== "prose" || !entry.fix.startsWith('"robust"')) {
        throw new Error("The banned fixture must fail at website/index.md:6 with the expected prose diagnostic.");
      }
      console.log("The producer check rejected the banned fixture.");
    } else if (result.diagnostics.length) {
      throw new Error("Fix the product page diagnostics above and rerun the check.");
    } else if (result.client) {
      await appendFile(process.env.GITHUB_OUTPUT, `preview=${join(result.client, "**")}\n`);
    } else {
      throw new Error("The product page check did not produce a static preview.");
    }
  }
} catch (error) {
  console.error(`Product page check: ${JSON.stringify(error.message)}`);
  process.exitCode = 1;
}
