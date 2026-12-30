import { newestVersion } from "../extension-versions.mjs";

export const indexUrl = "https://repository.frostyard.org/ext/index";
export const featureCopyCommit = "f553ecac9880638d5ca8b6beb584bff3b65ee892"; // snosi #1573, ADR-0061
const snosiRaw = `https://raw.githubusercontent.com/frostyard/snosi/${featureCopyCommit}/`;
const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// The published repository can keep serving old, signed extension artifacts.
// Do not list these components, even if the index still names them.
const retired = new Set(["frostmarks", "lodge", "maild", "notesd", "pilothouse", "porterd", "readd"]);
export const isRetiredExtension = name => retired.has(name);

async function readSource(request, base, path, timeout = 8000) {
  const response = await request(`${base}${path}`, { signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`);
  return response.text();
}

async function readFeatureCopy(request, parse, name) {
  const path = `mkosi.images/${name}/feature.toml`;
  const raw = await readSource(request, snosiRaw, path);
  try {
    const { name: label, summary, description } = parse(raw);
    for (const [field, value] of Object.entries({ name: label, summary, description })) {
      if (typeof value !== "string" || !value.trim() || /\p{C}|\p{Zl}|\p{Zp}/u.test(value)) {
        throw new Error(`${field} must be nonblank single-line text`);
      }
    }
    return { label, summary, description };
  } catch (error) {
    throw new Error(`${path}: ${error.message}`, { cause: error });
  }
}

async function readForkyExclusions(request) {
  // snosi's base finalizer reads .feature files after mkosi applies these
  // removals. Read the same list, rather than assuming every published
  // artifact can be enabled on both suites.
  const path = "mkosi.images/base/mkosi.conf.d/forky.conf";
  const conf = (await readSource(request, snosiRaw, path)).replace(/\r\n/g, "\n");
  const removals = [...conf.matchAll(/^RemoveFiles=([^\n]*(?:\n[ \t]+[^\n]*)*)/gm)];
  const paths = removals.flatMap(([, value]) => value.trim().split(/\s+/));
  const names = paths.map(path => /^\/usr\/lib\/sysupdate\.([a-z0-9]+(?:-[a-z0-9]+)*)\.d$/.exec(path)?.[1]);
  if (!names.length || names.some(name => !name)) {
    throw new Error(`${path}: expected an explicit RemoveFiles list of sysupdate feature directories`);
  }
  return new Set(names);
}

export async function publishedExtensions({ request = fetch, now = new Date() } = {}) {
  // The offline site checker also imports the pin and retirement predicate.
  // Only the network sync needs a TOML parser.
  const { parse } = await import("smol-toml");
  const published = new URL(".", indexUrl).href;
  const [index, forkyExclusions] = await Promise.all([
    readSource(request, published, "index"),
    readForkyExclusions(request),
  ]);
  const names = [...new Set(index.split(/\r?\n/).map(name => name.trim()).filter(name => name && !isRetiredExtension(name)))];
  if (!names.length || names.some(name => !idPattern.test(name))) throw new Error("Invalid published extension index");

  return {
    source: indexUrl,
    featureCopyCommit,
    updatedAt: now.toISOString(),
    extensions: await Promise.all(names.map(async name => {
      const copy = await readFeatureCopy(request, parse, name);
      const suites = forkyExclusions.has(name) ? ["trixie"] : ["trixie", "forky"];
      let version = null;
      try {
        version = newestVersion(name, await readSource(request, published, `${name}/SHA256SUMS`, 5000));
      } catch {
        // Keep the entry even if the checksum lookup fails.
      }
      return { name, ...copy, suites, version };
    })),
  };
}
