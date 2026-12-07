import { digest, digestPattern, json } from "../../packages/product-pages/release-snapshots.mjs";
import { hasFetchedStats } from "./site-publisher-inputs.mjs";
import { verifiedBytes } from "./site-publisher-storage.mjs";

const site = "frostyard.org";
const sha = /^[0-9a-f]{40}$/;
export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const isGeneration = value => Number.isSafeInteger(value) && value > 0;
const isReference = ref => ref && isGeneration(ref.generation) && digestPattern.test(ref.digest);
const isVersion = record => isReference(record) && uuid.test(record.versionId) && digestPattern.test(record.buildDigest);
const isDeployment = record => isVersion(record) && uuid.test(record.deploymentId);
const same = (left, right) => left?.generation === right?.generation && left?.digest === right?.digest;

export async function readPublisherState(storage) {
  const state = await storage.readState(site);
  if (state === undefined) return { desired: null, inactive: null, pending: null, live: null };
  if (!isReference(state?.desired) || !(state.inactive === null || isVersion(state.inactive)) ||
      !(state.live === null || isDeployment(state.live)) ||
      !(state.pending === null || (isVersion(state.pending) && uuid.test(state.pending.baseline) &&
        same(state.pending, state.inactive) && state.pending.versionId === state.inactive.versionId &&
        state.pending.buildDigest === state.inactive.buildDigest)) ||
      [state.inactive, state.pending, state.live].some(record => record?.generation > state.desired.generation)) {
    throw new Error("Invalid publisher state");
  }
  return state;
}

export async function readManifest(storage, reference) {
  const manifest = JSON.parse(await verifiedBytes(storage, reference.digest));
  if (!isReference(reference) || manifest.generation !== reference.generation || !sha.test(manifest.siteRevision) ||
      !digestPattern.test(manifest.rulesDigest) || !Array.isArray(manifest.products) ||
      ![manifest.catalog, manifest.stats].every(input => input && digestPattern.test(input.digest))) {
    throw new Error("Invalid sealed manifest");
  }
  return manifest;
}

function identity(manifest) {
  return json([manifest.siteRevision, manifest.rulesDigest, manifest.products, manifest.catalog.digest, manifest.stats.digest]);
}

// The reusable workflow holds the same non-cancelling writer lock around both
// calls, including R2 writes and the promotion request. Keeping the boundary
// check independent also lets it reject builds delivered out of order.
export async function sealGeneration({ storage, collect, now, durable }) {
  const state = await readPublisherState(storage);
  const prior = state.desired && await readManifest(storage, state.desired);
  const { inputs, observations } = await collect(prior);
  if (prior && identity(prior).equals(identity(inputs))) return { reference: state.desired, manifest: prior, observations };

  const manifest = { ...inputs, generation: (prior?.generation ?? 0) + 1, sealedAt: now.toISOString() };
  if (!isGeneration(manifest.generation)) throw new Error("Publisher generation overflow");
  const bytes = json(manifest);
  const reference = { generation: manifest.generation, digest: digest(bytes) };
  await storage.putSnapshot(reference.digest, bytes);
  await readManifest(storage, reference);
  await storage.writeState(site, { ...state, desired: reference });
  if (durable && !same((await readPublisherState(storage)).desired, reference)) {
    throw new Error("Publisher state write could not be verified");
  }
  return { reference, manifest, observations };
}

const rejectionKey = "frostyard.org/build-rejection";

export async function recordBuildRejection(storage, reference) {
  const state = await readPublisherState(storage);
  if (!same(state.desired, reference)) return;
  const attempted = await readManifest(storage, reference);
  const [choice] = attempted.products;
  if (attempted.products.length !== 1 || !choice.accepted) return;
  const live = state.live && await readManifest(storage, state.live);
  const fallback = live?.products.find(product => product.repo === choice.repo);
  if (fallback?.accepted?.revision === choice.accepted.revision) return;
  await storage.writeState(rejectionKey, {
    siteRevision: attempted.siteRevision,
    rejected: choice.accepted.revision,
    fallback: fallback ?? { repo: choice.repo, route: choice.accepted.provenance.product.fallback, accepted: null },
  });
}

export async function omitRejectedProduct(storage, siteRevision, products) {
  const rejected = await storage.readState(rejectionKey);
  if (!rejected || rejected.siteRevision !== siteRevision) return;
  const index = products.findIndex(choice => choice.accepted?.revision === rejected.rejected);
  if (index < 0) return;
  if (products[index].repo !== rejected.fallback?.repo) throw new Error("Invalid rejected product fallback");
  products[index] = rejected.fallback;
  return products[index].repo;
}

export async function promoteGeneration({ storage, durable, enabled, credential, build, latestSite, deployment }) {
  if (!durable || enabled !== "true" || !credential) return "dormant";
  const state = await readPublisherState(storage);
  if (!same(state.desired, build)) return "superseded";
  const manifest = await readManifest(storage, build);
  if (manifest.siteRevision !== await latestSite()) return "superseded";
  if (!digestPattern.test(build.buildDigest)) throw new Error("Invalid validated build digest");

  const stats = JSON.parse(await verifiedBytes(storage, manifest.stats.digest));
  if (!hasFetchedStats(stats)) return "held: no validated statistics snapshot";

  const api = deployment();
  const write = () => storage.writeState(site, state);
  const record = async (version, deploymentId) => {
    state.live = { generation: version.generation, digest: version.digest, buildDigest: version.buildDigest,
      versionId: version.versionId, deploymentId };
    state.pending = null;
    if (!isDeployment(state.live)) throw new Error("Invalid deployment response");
    await write();
    if ((await readPublisherState(storage)).live?.deploymentId !== deploymentId) {
      throw new Error("Live deployment write could not be verified");
    }
  };

  let active = await api.active();
  if (state.pending) {
    if (active.versionId !== state.pending.versionId || active.id === state.pending.baseline) {
      throw new Error("Promotion outcome is unresolved. Verify the active deployment before clearing the intent.");
    }
    await record(state.pending, active.id);
    await api.verifyMarker(state.live);
  }
  if (state.live && (active.id !== state.live.deploymentId || active.versionId !== state.live.versionId)) {
    throw new Error("Active deployment differs from the publisher's live record");
  }
  if (same(state.live, build)) {
    await api.verifyMarker(state.live);
    return "already live";
  }
  if (!same(state.inactive, build) || state.inactive.buildDigest !== build.buildDigest) {
    state.inactive = { generation: build.generation, digest: build.digest,
      buildDigest: build.buildDigest, versionId: await api.upload(build) };
    if (!isVersion(state.inactive)) throw new Error("Invalid inactive Worker version");
    await write();
  }

  const latest = await readPublisherState(storage);
  if (!same(latest.desired, build) || manifest.siteRevision !== await latestSite()) {
    return "superseded";
  }
  if (latest.pending || latest.live?.deploymentId !== state.live?.deploymentId ||
      !same(latest.inactive, state.inactive) || latest.inactive.versionId !== state.inactive.versionId ||
      latest.inactive.buildDigest !== build.buildDigest) throw new Error("Publisher state changed before the traffic switch");
  const beforeSwitch = await api.active();
  if (beforeSwitch.id !== active.id || beforeSwitch.versionId !== active.versionId) {
    throw new Error("Active deployment changed while preparing to switch traffic");
  }
  state.pending = { ...state.inactive, baseline: active.id };
  await write();
  const intent = (await readPublisherState(storage)).pending;
  if (!same(intent, state.pending) || intent.versionId !== state.pending.versionId || intent.baseline !== active.id) {
    throw new Error("Promotion intent write could not be verified");
  }
  active = await api.promote(intent.versionId, intent.digest);
  if (active.versionId !== state.pending.versionId || active.id === state.pending.baseline) {
    throw new Error("Unexpected deployment response. Intent retained for reconciliation.");
  }
  await record(state.pending, active.id);
  await api.verifyMarker(state.live);
  return "promoted";
}
