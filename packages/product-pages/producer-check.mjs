import { checkInputs, readCandidate } from "./check-inputs.mjs";

// The caller verifies the site identity before loading the validator or renderer.
export async function producerCheck(identity, inputs, { render = false, stagingParent } = {}) {
  const { preview, validate } = await import("./index.mjs");
  const { issues, input } = await readCandidate(inputs);
  const report = { ...identity, fileCount: input.files.size };
  if (issues.length) {
    const diagnostics = issues.map(issue => ({ ...issue, rulesVersion: identity.rulesVersion }));
    return { ...report, diagnostics };
  }
  const result = render ? await preview(input, { stagingParent }) : await validate(input);
  return { ...report, diagnostics: result.diagnostics, client: result.client };
}

export async function printCheck(result) {
  const { formatDiagnostic } = await import("./rules.mjs");
  console.log(`Product pages rules ${result.rulesVersion} sha256:${result.rulesDigest} at ${result.siteRevision}`);
  console.log(`Product page files: ${result.fileCount}`);
  for (const entry of result.diagnostics) console.error(formatDiagnostic(entry));
  if (!result.diagnostics.length && result.client) console.log(`Static preview: ${result.client}`);
}

export function producerInputs(env) {
  const { GITHUB_EVENT_NAME, GITHUB_REPOSITORY, GITHUB_SHA, PRODUCT_PREFIX, PRODUCT_FIXTURE } = env;
  if (!["pull_request", "merge_group"].includes(GITHUB_EVENT_NAME)) {
    throw new Error("Call the product page workflow from pull_request or merge_group.");
  }
  const fixture = PRODUCT_FIXTURE || undefined;
  if (fixture && (GITHUB_REPOSITORY !== "frostyard/frostyard-org" || GITHUB_EVENT_NAME !== "pull_request")) {
    throw new Error("Product page fixtures are restricted to the website's pull requests.");
  }
  const inputs = { repo: GITHUB_REPOSITORY, commit: GITHUB_SHA, prefix: PRODUCT_PREFIX, fixture };
  checkInputs(inputs);
  return inputs;
}
