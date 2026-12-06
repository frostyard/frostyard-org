import { execFile } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { prefixPattern, segment } from "./content.mjs";
import { commitPattern, repoPattern } from "./github-releases.mjs";
import { formatDiagnostic, preview, proseRules, rulesVersion, schema, template, validate, voiceGuide } from "./index.mjs";
import { digest, digestPattern, encodeSnapshot, json, readSnapshot } from "./release-snapshots.mjs";

const run = promisify(execFile);
const site = new URL("../../", import.meta.url);
const tagPattern = /^v?(0|[1-9]\d{0,15})\.(0|[1-9]\d{0,15})(?:\.(0|[1-9]\d{0,15}))?$/;
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const ruleFiles = [
  schema, template, voiceGuide, proseRules,
  ...["content", "index", "markdown", "preview", "preview-config", "prose", "rules", "validate"]
    .map(name => new URL(`./${name}.mjs`, import.meta.url)),
  new URL("./package.json", import.meta.url),
  new URL("package-lock.json", site),
];

async function siteInputs() {
  const { stdout } = await run("git", ["rev-parse", "HEAD"], { cwd: fileURLToPath(site) });
  const fileDigests = await Promise.all(ruleFiles.map(async file => digest(await readFile(file))));
  return { siteRevision: stdout.trim(), rulesVersion, rulesDigest: digest(json(fileDigests)) };
}

function registrations(allowlist) {
  const repos = new Set();
  const routes = [];
  return allowlist.map(({ repo, directory, prefix, aliases, role, releaseLine, fallback }) => {
    if (typeof repo !== "string" || !repoPattern.test(repo) || repos.has(repo.toLowerCase()) ||
      typeof directory !== "string" || !directory.split("/").every(part => segment.test(part)) ||
      !["guide", "overview"].includes(role) || !Number.isSafeInteger(releaseLine?.major) ||
      releaseLine.major < 0 || typeof releaseLine.optionalPatch !== "boolean" ||
      !prefixPattern.test(prefix) || !Array.isArray(aliases) ||
      !aliases.every(route => prefixPattern.test(route)) || !(fallback === "/" || prefixPattern.test(fallback))) {
      throw new Error("Invalid or duplicate product registration");
    }
    repos.add(repo.toLowerCase());
    for (const route of [prefix, ...aliases]) {
      if (routes.some(existing => existing.startsWith(route) || route.startsWith(existing))) {
        throw new Error(`Overlapping product route: ${route}`);
      }
      routes.push(route);
    }
    return {
      repo, directory, prefix, aliases: [...aliases].sort(), role, fallback,
      releaseLine: { major: releaseLine.major, optionalPatch: releaseLine.optionalPatch },
    };
  });
}

function numericParts(match) {
  return match.slice(1).map(part => BigInt(part ?? 0));
}

function version(tag, { major, optionalPatch }) {
  const match = tagPattern.exec(tag);
  if (!match || match[1] !== String(major) || (!optionalPatch && match[3] === undefined)) return;
  return numericParts(match);
}

function compareVersion(left, right) {
  for (const [index, part] of left.entries()) {
    if (part !== right[index]) return part > right[index] ? 1 : -1;
  }
  return 0;
}

function releaseList(rows, line) {
  const tags = new Set();
  const ids = new Set();
  const eligible = [];
  for (const row of rows) {
    const { id, tag_name: tag, draft, prerelease, published_at: published } = row ?? {};
    if (!Number.isSafeInteger(id) || id <= 0 || ids.has(id) || typeof tag !== "string" || !tag ||
      tag.length > 255 || tags.has(tag) || typeof draft !== "boolean" || typeof prerelease !== "boolean" ||
      !(published === null || (typeof published === "string" && timestamp.test(published) && Number.isFinite(Date.parse(published))))) {
      throw new Error("Malformed or duplicate GitHub release");
    }
    tags.add(tag);
    ids.add(id);
    const parts = version(tag, line);
    if (parts && !draft && !prerelease && published) eligible.push({ id, tag, parts });
  }
  eligible.sort((left, right) => compareVersion(right.parts, left.parts));
  for (let index = 1; index < eligible.length; index++) {
    if (compareVersion(eligible[index - 1].parts, eligible[index].parts) === 0) {
      throw new Error("Ambiguous stable release versions");
    }
  }
  return { tags, selected: eligible[0] };
}

async function releaseAssets(client, selected) {
  const assets = [];
  const names = new Set();
  for (const row of await client.listAssets(selected.id)) {
    if (typeof row?.name !== "string" || !row.name || /[/\\\x00-\x1f]/.test(row.name) ||
      !["open", "uploaded"].includes(row.state) || names.has(row.name)) {
      throw new Error("Malformed or duplicate GitHub release asset");
    }
    names.add(row.name);
    if (row.state === "uploaded") assets.push(row.name);
  }
  return assets.sort();
}

async function installedChannels(verifyChannels, product, release, previous) {
  if (!verifyChannels) return previous;
  const records = new Map(previous.map(record => [record.channel, record]));
  const incoming = await verifyChannels({ product, release, previous: structuredClone(previous) });
  const seen = new Set();
  for (const { channel, version, evidenceDigest } of incoming) {
    if (typeof channel !== "string" || !segment.test(channel) || seen.has(channel) ||
      typeof version !== "string" || !tagPattern.test(version) || !digestPattern.test(evidenceDigest)) {
      throw new Error("Invalid verified installation channel evidence");
    }
    seen.add(channel);
    const parts = numericParts(tagPattern.exec(version));
    const prior = records.get(channel);
    if (prior && compareVersion(parts, numericParts(tagPattern.exec(prior.version))) < 0) {
      continue;
    }
    records.set(channel, { channel, version, evidenceDigest });
  }
  return [...records.keys()].sort().map(channel => records.get(channel));
}

function checkedManifest(accepted, product) {
  const { provenance, revision } = accepted;
  if (revision !== digest(json(provenance)) || provenance.product.repo !== product.repo ||
    !version(provenance.release.tag, provenance.product.releaseLine) || !commitPattern.test(provenance.commit) ||
    !prefixPattern.test(provenance.route) || provenance.route !== provenance.product.prefix) {
    throw new Error("Invalid saved release provenance");
  }
  return provenance;
}

function validationInput(provenance, files, sourceIsFile) {
  const { product, commit, release } = provenance;
  return { repo: product.repo, prefix: product.prefix, directory: product.directory, commit, files, release, sourceIsFile };
}

function checkResult(result) {
  if (result.diagnostics.length) {
    throw new Error(result.diagnostics.map(formatDiagnostic).join("\n"));
  }
}

async function renderAccepted(accepted, storage, stagingParent) {
  const { product, siteRevision, release, sources, contentDigest } = accepted.provenance;
  const files = await readSnapshot(storage, contentDigest);
  const result = await preview(validationInput(accepted.provenance, files, path => sources.includes(path)), {
    stagingParent, siteRevision, releaseLabel: `Release [${release.tag}](${release.url}).`,
  });
  try {
    checkResult(result);
    return result;
  } catch (error) {
    if (result.directory) await rm(result.directory, { recursive: true, force: true });
    throw error;
  }
}

export async function previewAccepted({ product, accepted, storage, stagingParent }) {
  const provenance = checkedManifest(accepted, registrations([product])[0]);
  const inputs = await siteInputs();
  if (provenance.rulesDigest !== inputs.rulesDigest || provenance.rulesVersion !== inputs.rulesVersion) {
    throw new Error("Load the recorded product page rules to replay this preview.");
  }
  return renderAccepted(accepted, storage, stagingParent);
}

async function reconcileProduct(product, { openProduct, storage, verifyChannels, stagingParent }, inputs) {
  let accepted;
  let selectedTag;
  let built;
  const retained = reason => ({
    repo: product.repo, discoveryTag: selectedTag, status: accepted ? "retained" : "fallback",
    accepted, route: accepted?.provenance.route ?? product.fallback, reason,
  });
  try {
    const state = await storage.readState(product.repo) ?? { observed: [], accepted: null };
    if (state.accepted) {
      checkedManifest(state.accepted, product);
      accepted = state.accepted;
    }
    const previous = accepted?.provenance;
    const client = openProduct(product);
    const { tags, selected } = releaseList(await client.listReleases(), product.releaseLine);
    selectedTag = selected?.tag;
    const observed = new Map(state.observed);
    const verified = new Map();
    for (const [tag, known] of [...observed].sort()) {
      if (!tags.has(tag)) continue;
      const actual = await client.resolveTag(tag);
      if (actual !== known) throw new Error(`Moved tag ${tag}: expected ${known}, received ${actual}`);
      verified.set(tag, actual);
    }
    if (!selected) return retained("No eligible published release");
    if (previous) {
      const priorVersion = version(previous.release.tag, product.releaseLine);
      if (priorVersion) {
        const order = compareVersion(selected.parts, priorVersion);
        if (order < 0) return retained(`Older release ${selected.tag} cannot replace ${previous.release.tag}`);
        if (order === 0 && selected.tag !== previous.release.tag) {
          return retained(`Equivalent release ${selected.tag} cannot replace ${previous.release.tag}`);
        }
      }
    }
    const commit = verified.get(selected.tag) ?? await client.resolveTag(selected.tag);
    if (!commitPattern.test(commit)) throw new Error("Invalid peeled commit");
    if (!observed.has(selected.tag)) {
      observed.set(selected.tag, commit);
      // Record the first resolved identity even if its candidate subsequently fails.
      await storage.writeState(product.repo, { observed: [...observed], accepted: state.accepted });
    }

    const release = {
      id: selected.id, tag: selected.tag, url: `https://github.com/${product.repo}/releases/tag/${selected.tag}`,
      assets: await releaseAssets(client, selected),
    };
    const channels = await installedChannels(verifyChannels, product, release, previous?.channels ?? []);
    const tree = await client.openCommit(commit);
    const files = await tree.readFiles();
    const { bytes, contentDigest } = encodeSnapshot(files);
    const sources = new Set();
    const sourceIsFile = async path => {
      if (sources.has(path)) return true;
      if (!(await tree.sourceIsFile(path))) return false;
      sources.add(path);
      return true;
    };
    const provenance = { ...inputs, product, release, commit, contentDigest, route: product.prefix, channels };
    checkResult(await validate(validationInput(provenance, files, sourceIsFile)));
    provenance.sources = [...sources].sort();
    const revision = digest(json(provenance));
    await storage.putSnapshot(contentDigest, bytes);
    if (revision === accepted?.revision) {
      await readSnapshot(storage, contentDigest);
      return { ...retained(undefined), status: "unchanged" };
    }

    const next = { revision, provenance };
    built = await renderAccepted(next, storage, stagingParent);
    await storage.writeState(product.repo, { observed: [...observed], accepted: next });
    return { repo: product.repo, discoveryTag: selectedTag, status: "advanced", accepted: next, route: product.prefix, preview: built };
  } catch (error) {
    if (built?.directory) await rm(built.directory, { recursive: true, force: true });
    return retained(error.message);
  }
}

export async function reconcileReleases(options) {
  const products = registrations(options.allowlist);
  const inputs = await siteInputs();
  const results = [];
  for (const product of products) results.push(await reconcileProduct(product, options, inputs));
  return results;
}
