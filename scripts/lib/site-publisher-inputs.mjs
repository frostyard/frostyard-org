import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { digest, json } from "../../packages/product-pages/release-snapshots.mjs";
import { validateStats } from "../../src/lib/problem-stats.mjs";
import { indexUrl, publishedExtensions, withoutRetiredExtensions } from "./extension-catalog.mjs";
import { source, publishedStats } from "../sync-problem-stats.mjs";
import { verifiedBytes } from "./site-publisher-storage.mjs";

export const inputPaths = {
  catalog: "src/data/extensions.json",
  stats: "src/data/problem-stats.json",
};

export const hasFetchedStats = snapshot => Boolean(snapshot.fetchedAt && snapshot.stats != null);

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

function catalogContent(value) {
  const { source: url, updatedAt, extensions } = value;
  if (url !== indexUrl || !Number.isFinite(Date.parse(updatedAt)) || !Array.isArray(extensions) || !extensions.length ||
      new Set(extensions.map(row => row.name)).size !== extensions.length ||
      extensions.some(row => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.name) || typeof row.label !== "string" ||
        (row.version !== null && !/^[0-9][0-9A-Za-z.+:~_-]*$/.test(row.version)))) {
    throw new Error("Invalid catalog snapshot");
  }
  return { url, extensions };
}

export async function publisherInputs(root, { request = fetch, now, storage }) {
  const schema = JSON.parse(await readFile(join(root, "public/schemas/problem-report/v1.json")));
  const collectors = {
    catalog: {
      timestamp: "updatedAt", content: catalogContent, fetch: () => publishedExtensions({ request, now, strict: true }),
    },
    stats: {
      timestamp: "fetchedAt",
      content(value) {
        if (value.source !== source || !Object.hasOwn(value, "stats")) throw new Error("Invalid stats snapshot source");
        return { source, stats: validateStats(value, schema).stats };
      },
      fetch: () => publishedStats(schema, { request, now }),
    },
  };

  async function refresh(name, prior) {
    const collector = collectors[name];
    const fallback = prior ? await verifiedBytes(storage, prior.digest) : await readFile(join(root, inputPaths[name]));
    const saved = JSON.parse(fallback);
    // A saved catalog may predate the retirement. Project it to the current
    // public list before using it, without changing its observation time.
    const previous = name === "catalog" ? withoutRetiredExtensions(saved) : saved;
    const filtered = previous !== saved;
    let previousContent;
    try {
      previousContent = json(canonical(collector.content(previous)));
    } catch {
      // A site/schema change may invalidate the old bytes. Only a fresh valid
      // refresh can proceed in that case.
    }
    let bytes = filtered ? json(previous) : fallback;
    let snapshot = previous;
    let outcome = filtered ? "removed retired extensions from saved snapshot" : "unchanged";
    try {
      const incoming = await collector.fetch();
      const content = json(canonical(collector.content(incoming)));
      if ((name === "stats" && !hasFetchedStats(previous)) || !previousContent?.equals(content)) {
        snapshot = incoming;
        bytes = json(snapshot);
        outcome = "refreshed";
      }
    } catch {
      if (!previousContent) throw new Error(`${name} refresh failed and no validated snapshot is available`);
      outcome = "refresh failed, retained validated snapshot";
    }
    const hash = digest(bytes);
    await storage.putSnapshot(hash, bytes);
    const observedAt = snapshot[collector.timestamp];
    const placeholder = name === "stats" && !hasFetchedStats(snapshot);
    if (placeholder) outcome = "refresh failed, using stats placeholder";
    return {
      input: { source: snapshot.source, observedAt, digest: hash },
      observation: { name, outcome, ageMs: placeholder ? undefined : Math.max(0, now - Date.parse(observedAt)) },
    };
  }

  return async prior => {
    const [catalog, stats] = await Promise.all(Object.keys(collectors).map(name => refresh(name, prior?.[name])));
    return {
      inputs: { catalog: catalog.input, stats: stats.input },
      observations: [catalog.observation, stats.observation],
    };
  };
}
