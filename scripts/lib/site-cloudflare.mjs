import { execFile } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import { uuid } from "./site-promotion.mjs";

export const markerName = "site-generation.json";
export const markerFor = ({ generation, digest }) => ({ generation, manifestDigest: digest });

export function cloudflareDeployment({ account, token, directory, config, wrangler }, {
  request = fetch, run = promisify(execFile), sleep = setTimeout,
} = {}) {
  if (!/^[0-9a-f]{32}$/.test(account) || !token) throw new Error("Invalid Cloudflare deployment configuration");
  const worker = "frostyard-org";
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/${worker}/deployments`;
  async function call(body) {
    const response = await request(endpoint, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: body && JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Cloudflare deployments API returned ${response.status}`);
    const answer = await response.json();
    if (answer.success !== true) throw new Error("Cloudflare deployments API did not confirm success");
    return answer.result;
  }

  function fullDeployment(result) {
    const { id, versions } = result ?? {};
    const versionId = versions?.[0]?.version_id;
    if (!uuid.test(id) || versions?.length !== 1 || versions[0].percentage !== 100 || !uuid.test(versionId)) {
      throw new Error("Expected a single active Cloudflare Worker version at 100 percent");
    }
    return { id, versionId };
  }

  return {
    async active() {
      return fullDeployment((await call()).deployments?.[0]);
    },
    async upload(build) {
      const output = join(directory, "wrangler-upload.jsonl");
      await rm(output, { force: true });
      try {
        await run(wrangler, ["versions", "upload", "--config", config, "--name", worker, "--message", `Manifest ${build.digest}`], {
          env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, HOME: process.env.HOME, CI: "true",
            CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token, WRANGLER_SEND_METRICS: "false",
            WRANGLER_OUTPUT_FILE_PATH: output },
          timeout: 240_000,
        });
      } catch {
        throw new Error("Inactive Worker version upload failed");
      }
      const records = (await readFile(output, "utf8")).trim().split("\n").map(line => JSON.parse(line));
      const versions = records.filter(row => row.type === "version-upload");
      if (versions.length !== 1 || versions[0].worker_name !== worker || !uuid.test(versions[0].version_id)) {
        throw new Error("Wrangler did not report an inactive version for the expected Worker");
      }
      return versions[0].version_id;
    },
    async promote(versionId, manifestDigest) {
      return fullDeployment(await call({
        strategy: "percentage", versions: [{ version_id: versionId, percentage: 100 }],
        annotations: { "workers/message": `Manifest ${manifestDigest}` },
      }));
    },
    async verifyMarker(record) {
      const url = `https://frostyard.org/${markerName}?deployment=${record.deploymentId}`;
      const expected = markerFor(record);
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          const response = await request(url, {
            headers: { "cache-control": "no-cache" }, redirect: "error", signal: AbortSignal.timeout(8000),
          });
          const actual = response.ok && await response.json();
          if (actual.generation === expected.generation && actual.manifestDigest === expected.manifestDigest) return;
        } catch {
          // Allow time for the new version to propagate.
        }
        if (attempt < 4) await sleep(3000);
      }
      throw new Error("Public generation marker does not match the recorded deployment");
    },
  };
}
