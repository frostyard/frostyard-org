import { rm } from "node:fs/promises";
import { checkInputs } from "./check-inputs.mjs";
import { assertRulesIdentity, verifyRules } from "./rules-identity.mjs";

async function checkRelease(candidate, { product, latest }, options) {
  let result, report;
  try {
    if (!latest) throw new Error("Pin the latest published snapshot for this enrolled product.");
    checkInputs({ ...product, commit: latest.commit });
    if (product.directory !== "website" || !Array.isArray(latest.sources) ||
        !Array.isArray(latest.release?.assets) || !/^v?\d+(\.\d+){1,2}$/.test(latest.release.tag) ||
        latest.release.url !== `https://github.com/${product.repo}/releases/tag/${latest.release.tag}`) {
      throw new Error("Pin valid release and same-commit citation metadata for the snapshot.");
    }
    const { renderReleased } = await import("./released-check.mjs");
    result = await renderReleased(candidate, { ...latest, product }, options);
    report = { repo: product.repo, commit: latest.commit, contentDigest: latest.contentDigest,
      diagnostics: result.diagnostics, ok: !result.diagnostics.length };
  } catch (error) {
    report = { repo: product.repo, ok: false, error: error.message };
  }
  if (result?.directory) {
    try {
      await rm(result.directory, { recursive: true, force: true });
    } catch (error) {
      return { ...report, ok: false, cleanupError: error.message };
    }
  }
  return report;
}

export async function compatibility({ retained, candidate: expected, registrations, latest, fixtures, ...options }) {
  assertRulesIdentity(retained);
  const candidate = await verifyRules(expected);
  if (retained.rulesVersion === candidate.rulesVersion && retained.rulesDigest !== candidate.rulesDigest) {
    throw new Error("Use a new rules version when the package digest changes.");
  }
  if (!fixtures.some(fixture => fixture.expectedDiagnostic) || !fixtures.some(fixture => !fixture.expectedDiagnostic)) {
    throw new Error("Supply both passing and failing compatibility fixtures.");
  }
  const names = new Set();
  for (const { repo } of registrations) {
    const name = repo.toLowerCase();
    if (names.has(name)) throw new Error(`Duplicate product registration for ${repo}.`);
    names.add(name);
  }
  const reports = [];
  for (const product of registrations) {
    reports.push(await checkRelease(candidate, { product, latest: Object.hasOwn(latest, product.repo) ? latest[product.repo] : undefined }, options));
  }
  const { producerCheck } = await import("./producer-check.mjs");
  const fixtureReports = [];
  for (const { inputs, expectedDiagnostic } of fixtures) {
    if (expectedDiagnostic && (!expectedDiagnostic.path || !expectedDiagnostic.location || !expectedDiagnostic.rule)) {
      throw new Error("Pin the path, location and rule for each failing fixture.");
    }
    const name = inputs.fixture ?? inputs.repo;
    try {
      const { diagnostics } = await producerCheck(candidate, inputs);
      const ok = expectedDiagnostic
        ? diagnostics.length === 1 && Object.entries(expectedDiagnostic).every(([key, value]) => diagnostics[0][key] === value)
        : diagnostics.length === 0;
      fixtureReports.push({ fixture: name, ok, diagnostics });
    } catch (error) {
      fixtureReports.push({ fixture: name, ok: false, error: error.message });
    }
  }
  const compatible = reports.every(report => report.ok) && fixtureReports.every(report => report.ok);
  return {
    candidate, selected: compatible ? candidate : retained, compatible,
    productCount: reports.length, fixtureCount: fixtureReports.length,
    products: reports, fixtures: fixtureReports,
  };
}
