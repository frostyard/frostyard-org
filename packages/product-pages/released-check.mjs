import { preview } from "./index.mjs";
import { readSnapshot } from "./release-snapshots.mjs";

export async function renderReleased(identity, provenance, { storage, stagingParent }) {
  const { product, commit, release, sources, contentDigest } = provenance;
  const files = await readSnapshot(storage, contentDigest);
  const result = await preview({
    repo: product.repo,
    prefix: product.prefix,
    directory: product.directory,
    commit,
    files,
    release,
    sourceIsFile: path => sources.includes(path),
  }, {
    stagingParent,
    siteRevision: identity.siteRevision,
    releaseLabel: `Release [${release.tag}](${release.url}).`,
  });
  return { ...result, ...identity };
}
