import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { readFollows, driftStatus } from "./release-drift.mjs";
import { UPDEX } from "./released-product.mjs";
import { hasAnchorHref, splitReleasePage } from "./release-page-checks.mjs";
import { markdownFiles, textOf } from "./site-files.mjs";

export const updexGuide = "/docs/tools/updex";
const cliReference = "docs/specs/cli-reference.md";
const base = `https://github.com/${UPDEX}`;
const verifiedCommits = new Map([
  ["v2.4.1", "28f1b87e4102cb3654af51e268d60f49205203d6"],
]);
const historicalCommits = new Map([
  ["2b2def7e81b861e4465ef8f5e180693ed6acd1fc", "v2.3.0"],
  ["7aea0816be5745d285945eca03ed872661cc2b88", "v2.3.1"],
]);
const historicalManageReferences = new Set([
  "automatic-updates",
  "the-link-and-an-immediate-refresh-are-checked-against-different-images",
  "what-the-vacuum-keeps",
].map(anchor => `${base}/blob/7aea0816be5745d285945eca03ed872661cc2b88/${cliReference}#${anchor}`));

export async function readUpdexPins(root) {
  const content = join(root, "src/content/docs");
  const extensions = await markdownFiles(join(content, "docs/sysexts"));
  const pins = new Map();
  for (const path of [join(content, "docs/index.mdx"), ...extensions]) {
    const route = `/${relative(content, path).replace(/\.mdx?$/, "").replace(/\/index$/, "")}`;
    const source = await readFile(path, "utf8");
    const landing = route === "/docs";
    const follows = readFollows(source);
    if (!landing && follows?.repo !== UPDEX && !/\b(?:guide follows|verified against) Updex\b/i.test(source)) continue;
    assert(follows?.repo === UPDEX, `${route} must declare Updex follows metadata.`);
    const verified = follows.tag;
    const commit = verifiedCommits.get(verified);
    assert(commit, `${route} has no verified Updex commit for ${verified}.`);
    const sentence = landing ? `was verified against Updex ${verified}` : `This guide follows Updex ${verified}`;
    pins.set(route, { route, owner: "frostyard/frostyard-org", verified, commit, sentence });
  }
  assert.equal(pins.size, 34, "The docs landing page and all 33 Updex extension guides must be tracked.");
  for (const required of ["/docs/sysexts", "/docs/sysexts/manage"]) {
    assert(pins.has(required), `${required} must have a verified Updex pin.`);
  }
  return pins;
}

export function assertVerifiedUpdexPin(html, { route, verified, commit, sentence }) {
  const { bodyHtml, sourcesHtml } = splitReleasePage(route, html);
  const normalized = textOf(bodyHtml).replace(/\s+\./g, ".");
  const labels = normalized.match(/(?:was verified against|This guide follows) Updex [^\s]+/g);
  assert(labels?.length === 1 && [`${sentence}.`, `${sentence}:`].includes(labels[0]),
    `${route} must state its verified Updex tag ${verified} exactly once.`);
  if (route === "/docs") {
    assert(normalized.includes("updex features check"), "/docs must retain its verified Updex lifecycle command.");
  } else {
    assert(hasAnchorHref(sourcesHtml, `${base}/releases/tag/${verified}`),
      `${route} must link the verified Updex release ${verified} in Sources.`);
  }
  assert(hasAnchorHref(sourcesHtml, `${base}/tree/${commit}`),
    `${route} must cite the verified Updex commit ${commit} in Sources.`);
  const cli = `${base}/blob/${commit}/${cliReference}`;
  assert(hasAnchorHref(sourcesHtml, cli), `${route} must cite the verified Updex CLI reference for ${verified} in Sources.`);
  for (const [, href] of html.matchAll(/<a\b[^>]*\shref="(https:\/\/github\.com\/frostyard\/updex\/blob\/[^"]+\/docs\/specs\/cli-reference\.md[^"]*)"/g)) {
    assert(href === cli || (route === "/docs/sysexts/manage" && historicalManageReferences.has(href)),
      `${route} has an incorrect verified Updex CLI citation: ${href}.`);
  }
  // A version in link text must agree with the cited release or source commit.
  // Historical release links carry their own tag. Bare filenames and SHAs have no version text.
  for (const [, href, label] of sourcesHtml.matchAll(/<a\b[^>]*\shref="(https:\/\/github\.com\/frostyard\/updex\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const target = href.slice(base.length + 1);
    const citedTag = /^releases\/tag\/(v[0-9]+\.[0-9]+\.[0-9]+)$/.exec(target)?.[1];
    const citedCommit = /^(?:tree|blob|commit)\/([a-f0-9]{40})(?:[/?#]|$)/.exec(target)?.[1];
    if (!citedTag && !citedCommit) continue;
    const expected = citedTag ?? historicalCommits.get(citedCommit) ?? verified;
    const visibleTags = [...textOf(label).matchAll(/\bv?([0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?)(?![0-9A-Za-z+-]|\.[0-9])/g)].map(([, version]) => `v${version}`);
    assert(visibleTags.every(tag => tag === expected),
      `${route} verified Updex citation text must match ${expected} for ${href} in Sources.`);
  }
}

export function updexLagRows(pins, selected) {
  return [...pins.values()].map(({ route, verified, owner }) => ({
    route, verified, selected, owner, status: driftStatus({ tag: verified }, `v${selected.replace(/^v/, "")}`),
  }));
}
