import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
export const siteRoot = fileURLToPath(new URL("../../", import.meta.url));
const sha = /^[0-9a-f]{40}$/;
const digestPattern = /^[0-9a-f]{64}$/;
const version = /^\d+\.\d+\.\d+$/;
const ruleFiles = [
  "packages/product-pages/frontmatter.schema.json",
  "packages/product-pages/template.md",
  "docs/agents/skills/docs-voice.md",
  "scripts/prose-rules.json",
  ...["content", "index", "markdown", "preview", "preview-config", "prose", "rules", "validate"]
    .map(name => `packages/product-pages/${name}.mjs`),
  "packages/product-pages/package.json",
  "package-lock.json",
];
const runtimePaths = [
  ...ruleFiles, "packages/product-pages", "astro.config.mjs", "package.json",
  "tsconfig.json", "wrangler.jsonc", "mise.toml", "mise.lock", "public", "src",
  "scripts/lib/release-drift.mjs",
];

export const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

export async function git(cwd, args, options) {
  const { stdout } = await run("git", ["--no-replace-objects", "--literal-pathspecs", ...args], {
    cwd, maxBuffer: 8 * 1024 * 1024, ...options,
  });
  return stdout;
}

const readWorkingFile = path => readFile(new URL(`../../${path}`, import.meta.url));
const readCommittedFile = (revision, path) => git(siteRoot, ["show", `${revision}:${path}`], { encoding: "buffer" });

export async function readRulesIdentity({ committed = false } = {}) {
  const siteRevision = (await git(siteRoot, ["rev-parse", "--verify", "HEAD^{commit}"])).trim();
  const bytes = await Promise.all(ruleFiles.map(path =>
    committed ? readCommittedFile(siteRevision, path) : readWorkingFile(path)));
  return {
    siteRevision,
    rulesVersion: JSON.parse(bytes.at(-2)).version,
    rulesDigest: sha256(JSON.stringify(bytes.map(sha256))),
  };
}

export function assertRulesIdentity(identity) {
  if (!identity || !sha.test(identity.siteRevision) || !digestPattern.test(identity.rulesDigest) ||
      !version.test(identity.rulesVersion)) {
    throw new Error("Supply an exact site commit, rules version and SHA-256 digest.");
  }
}

export async function verifyRules(expected, { forAssembly = false } = {}) {
  assertRulesIdentity(expected);
  const actual = await readRulesIdentity({ committed: forAssembly });
  for (const field of ["siteRevision", "rulesVersion", "rulesDigest"]) {
    if (actual[field] !== expected[field]) {
      throw new Error(`Rules ${field} mismatch: expected ${expected[field]}, got ${actual[field]}.`);
    }
  }
  // Assembly renders the committed site archive. Its imported rules still come
  // from the working checkout, so require those files to be clean.
  const checkedPaths = forAssembly ? [...ruleFiles, "packages/product-pages"] : runtimePaths;
  const status = await git(siteRoot, [
    "status", "--porcelain", "--untracked-files=all", "--ignored=matching", "--", ...checkedPaths,
  ]);
  if (status) throw new Error("Restore the pinned site checkout before running the product page rules.");
  return Object.freeze(actual);
}

export async function promotedRules(siteRevision, { forAssembly = false } = {}) {
  if (!sha.test(siteRevision)) throw new Error("Supply an exact site commit, rules version and SHA-256 digest.");
  const path = "packages/product-pages/promoted-rules.json";
  const pin = JSON.parse(await (forAssembly ? readCommittedFile(siteRevision, path) : readWorkingFile(path)));
  return verifyRules({ ...pin, siteRevision }, { forAssembly });
}
