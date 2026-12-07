import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { digest, digestPattern, json } from "../../packages/product-pages/release-snapshots.mjs";

export function publisherStorage(objects) {
  const keyFor = repo => `state/${Buffer.from(repo).toString("hex")}.json`;
  const snapshotKey = hash => {
    if (!digestPattern.test(hash)) throw new Error("Invalid snapshot digest");
    return `snapshots/${hash}`;
  };
  return {
    async readState(repo) {
      const bytes = await objects.get(keyFor(repo));
      return bytes === undefined ? undefined : JSON.parse(bytes);
    },
    writeState: (repo, state) => objects.put(keyFor(repo), json(state)),
    readSnapshot: hash => objects.get(snapshotKey(hash)),
    async putSnapshot(hash, bytes) {
      const key = snapshotKey(hash);
      if (digest(bytes) !== hash) throw new Error("Snapshot write digest mismatch");
      const prior = await objects.get(key);
      if (prior !== undefined && !bytes.equals(prior)) throw new Error("Stored snapshot is corrupt");
      if (prior === undefined) await objects.put(key, bytes);
    },
  };
}

// GitHub serializes writers. A conditional PUT also prevents a late R2 write
// from an interrupted runner from replacing state already advanced by its successor.
export function r2PublisherStorage({ account, bucket, accessKey, secretKey }, run = promisify(execFile)) {
  if (!/^[0-9a-f]{32}$/.test(account) || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) ||
      !accessKey || !secretKey) throw new Error("Incomplete or invalid publisher R2 configuration");
  const endpoint = `https://${account}.r2.cloudflarestorage.com`;
  const env = {
    PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, AWS_CONFIG_FILE: "/dev/null",
    AWS_SHARED_CREDENTIALS_FILE: "/dev/null", AWS_DEFAULT_REGION: "auto", AWS_EC2_METADATA_DISABLED: "true",
    AWS_ACCESS_KEY_ID: accessKey, AWS_SECRET_ACCESS_KEY: secretKey, AWS_REQUEST_CHECKSUM_CALCULATION: "when_required",
    AWS_RESPONSE_CHECKSUM_VALIDATION: "when_required", AWS_MAX_ATTEMPTS: "3",
  };
  const revisions = new Map();
  async function transfer(operation, key, bytes) {
    const directory = await mkdtemp(join(tmpdir(), "publisher-r2-"));
    const path = join(directory, "object");
    try {
      if (bytes !== undefined) await writeFile(path, bytes);
      const prior = revisions.get(key);
      const condition = prior ? ["--if-match", prior] : ["--if-none-match", "*"];
      const { stdout } = await run("aws", ["s3api", operation, "--endpoint-url", endpoint, "--bucket", bucket,
        "--key", key, "--output", "json",
        ...(bytes === undefined ? [path] : ["--body", path, ...condition])], { env, timeout: 90_000 });
      const { ETag } = JSON.parse(stdout);
      if (!/^"[a-f0-9]{32}(?:-\d+)?"$/.test(ETag)) throw new Error("R2 response omitted its object revision");
      revisions.set(key, ETag);
      if (operation === "get-object") return await readFile(path);
    } catch (error) {
      if (operation === "get-object" && /\(NoSuchKey\)/.test(error.stderr ?? "")) {
        revisions.set(key, null);
        return undefined;
      }
      throw new Error(`Publisher R2 ${operation} failed for ${key}`);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
  return publisherStorage({
    get: key => transfer("get-object", key),
    async put(key, bytes) {
      if (!revisions.has(key)) await transfer("get-object", key);
      await transfer("put-object", key, bytes);
    },
  });
}

export async function verifiedBytes(storage, hash) {
  if (!digestPattern.test(hash)) throw new Error("Invalid sealed digest");
  const bytes = await storage.readSnapshot(hash);
  if (!Buffer.isBuffer(bytes) || digest(bytes) !== hash) throw new Error("Missing or corrupt sealed bytes");
  return bytes;
}
