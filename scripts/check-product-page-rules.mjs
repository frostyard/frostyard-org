#!/usr/bin/env node
// Product-page rules pin guard: a pinned digest change needs a new rules
// version. The lockfile is a digest input, so a dependency refresh changes
// rulesDigest; compatibility rejects reusing the same rulesVersion.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PIN = "packages/product-pages/promoted-rules.json";
const usage = "Usage: node scripts/check-product-page-rules.mjs [--root DIR] --base REF";

let root = scriptRoot;
let base;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--root" || arg === "--base") {
    if (i + 1 >= args.length) {
      console.error(usage);
      process.exit(2);
    }
    const value = args[++i];
    if (!value || value.startsWith("--")) {
      console.error(usage);
      process.exit(2);
    }
    if (arg === "--root") root = resolve(value);
    if (arg === "--base") base = value;
  } else {
    console.error(usage);
    process.exit(2);
  }
}
if (!base) {
  console.error(usage);
  process.exit(2);
}

function fail(message) {
  console.error(`FAIL product-page-rules: ${PIN}: ${message}`);
  process.stdout.write("FAIL product-page-rules: 1 problem(s)\n");
  process.exit(1);
}

function parsePin(text, label) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    fail(`${label} is not valid JSON`);
  }
  if (value === null || typeof value !== "object" || Array.isArray(value) ||
      typeof value.rulesVersion !== "string" || typeof value.rulesDigest !== "string") {
    fail(`${label} does not have string rulesVersion and rulesDigest fields`);
  }
  return value;
}

try {
  execFileSync("git", ["-C", root, "rev-parse", "--verify", "--quiet", `${base}^{commit}`], { stdio: "pipe" });
} catch {
  fail(`base ref ${base} does not exist`);
}
let baseText;
try {
  baseText = execFileSync("git", ["-C", root, "show", `${base}:${PIN}`], { encoding: "utf8" });
} catch (error) {
  fail(`cannot read the pin at ${base}: ${String(error.stderr || error.message).trim()}`);
}
const basePin = parsePin(baseText, `the pin at ${base}`);
let currentText;
try {
  currentText = readFileSync(resolve(root, PIN), "utf8");
} catch (error) {
  fail(`cannot read the working pin: ${error.message}`);
}
const currentPin = parsePin(currentText, "the working pin");

if (basePin.rulesDigest !== currentPin.rulesDigest && basePin.rulesVersion === currentPin.rulesVersion) {
  fail(`rulesDigest changed from ${basePin.rulesDigest} to ${currentPin.rulesDigest} while rulesVersion stayed ${currentPin.rulesVersion}; bump the rules version when the digest changes`);
}

console.log(`ok   product-page-rules: checked pinned rules ${currentPin.rulesVersion} against ${base}`);
