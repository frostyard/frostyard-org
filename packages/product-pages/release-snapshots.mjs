import { createHash } from "node:crypto";
import { link, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

export const digest = bytes => createHash("sha256").update(bytes).digest("hex");
export const json = value => Buffer.from(JSON.stringify(value));
export const digestPattern = /^[0-9a-f]{64}$/;
const order = ([left], [right]) => left < right ? -1 : Number(left > right);

export function encodeSnapshot(files) {
  const bytes = json([...files].sort(order).map(([path, data]) => [path, data.toString("base64")]));
  return { bytes, contentDigest: digest(bytes) };
}

export async function readSnapshot(storage, contentDigest) {
  if (!digestPattern.test(contentDigest)) throw new Error("Invalid snapshot digest");
  const bytes = await storage.readSnapshot(contentDigest);
  if (!Buffer.isBuffer(bytes) || digest(bytes) !== contentDigest) {
    throw new Error(`Missing snapshot or snapshot digest mismatch: ${contentDigest}`);
  }
  const entries = JSON.parse(bytes);
  const files = new Map(entries.map(([path, data]) => [path, Buffer.from(data, "base64")]));
  if (!encodeSnapshot(files).bytes.equals(bytes)) throw new Error("Invalid snapshot encoding");
  return files;
}

async function optionalFile(path) {
  try {
    return await readFile(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

// A caller owns a local store for one reconciliation writer. The future
// promotion job supplies its own writer exclusion and durable implementation.
export function localReleaseStorage(directory) {
  const root = resolve(directory);
  const statePath = repo => join(root, `state-${Buffer.from(repo).toString("hex")}.json`);
  const snapshotPath = hash => {
    if (!digestPattern.test(hash)) throw new Error("Invalid snapshot digest");
    return join(root, `snapshot-${hash}.json`);
  };

  async function atomicWrite(path, bytes, install) {
    await mkdir(root, { recursive: true });
    const temporary = await mkdtemp(join(root, ".write-"));
    try {
      const file = join(temporary, "data");
      await writeFile(file, bytes);
      await install(file, path);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }

  return {
    async readState(repo) {
      const bytes = await optionalFile(statePath(repo));
      return bytes && JSON.parse(bytes);
    },
    writeState: (repo, state) => atomicWrite(statePath(repo), json(state), rename),
    readSnapshot: hash => optionalFile(snapshotPath(hash)),
    async putSnapshot(hash, bytes) {
      if (digest(bytes) !== hash) throw new Error("Snapshot write digest mismatch");
      const path = snapshotPath(hash);
      const existing = await optionalFile(path);
      if (existing && digest(existing) === hash) return;
      if (existing) return atomicWrite(path, bytes, rename);
      try {
        await atomicWrite(path, bytes, link);
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
      }
    },
  };
}
