import { execFile } from "node:child_process";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { githubReleases } from "../packages/product-pages/github-releases.mjs";
import { previewAccepted, reconcileReleases } from "../packages/product-pages/release-discovery.mjs";
import { digest, json, localReleaseStorage } from "../packages/product-pages/release-snapshots.mjs";
import { git, promotedRules, siteRoot } from "../packages/product-pages/rules-identity.mjs";
import { assembleReleasedSite } from "../packages/product-pages/site-assembly.mjs";
import { cloudflareDeployment, markerFor, markerName } from "./lib/site-cloudflare.mjs";
import { inputPaths, publisherInputs } from "./lib/site-publisher-inputs.mjs";
import { r2PublisherStorage, verifiedBytes } from "./lib/site-publisher-storage.mjs";
import { omitRejectedProduct, promoteGeneration, readManifest, recordBuildRejection, sealGeneration } from "./lib/site-promotion.mjs";

export async function publish(step, {
  env = process.env, rootPath = siteRoot, gitCommand = git, rulesFor = promotedRules,
  run = promisify(execFile), request = fetch, storageFor = r2PublisherStorage, discover = reconcileReleases,
} = {}) {
  const directory = resolve(env.PUBLISHER_RUN_DIR ?? join(env.RUNNER_TEMP, "site-publisher"));
  const local = localReleaseStorage(join(directory, "inputs"));
  const allowlist = []; // P2-S3 registers the first product and its routes.
  const wrangler = join(rootPath, "node_modules/.bin/wrangler");
  const buildDirectory = join(directory, "dist");
  const config = join(buildDirectory, "client/wrangler.json");
  const sealPath = join(directory, "sealed-generation.json");

  async function latestSite() {
    const answer = await gitCommand(rootPath, ["ls-remote", "--exit-code", "origin", "refs/heads/main"], { timeout: 30_000 });
    return answer.split("\t")[0];
  }

  function configuredStorage() {
    const settings = {
      account: env.PUBLISHER_R2_ACCOUNT_ID, bucket: env.PUBLISHER_R2_BUCKET,
      accessKey: env.PUBLISHER_R2_ACCESS_KEY_ID, secretKey: env.PUBLISHER_R2_SECRET_ACCESS_KEY,
    };
    if (!Object.values(settings).every(Boolean)) return null;
    return storageFor(settings);
  }

  async function note(message) {
    console.log(message);
    if (env.GITHUB_STEP_SUMMARY) {
      await writeFile(env.GITHUB_STEP_SUMMARY, `${message}\n\n`, { flag: "a" });
    }
  }

  async function collect() {
    await mkdir(directory, { recursive: true });
    const siteRevision = (await gitCommand(rootPath, ["rev-parse", "HEAD"])).trim();
    if (siteRevision !== await latestSite()) throw new Error("Main moved before collection. Reconcile the current main.");
    const rules = await rulesFor(siteRevision, { forAssembly: true });
    const durable = configuredStorage();
    const storage = durable ?? local;
    const now = new Date();
    const refresh = await publisherInputs(rootPath, { now, storage, request });
    const result = await sealGeneration({
      storage, now, durable: Boolean(durable),
      async collect(prior) {
        const { inputs, observations } = await refresh(prior);
        const products = [];
        const releases = await discover({ allowlist, storage, stagingParent: directory, openProduct: githubReleases() });
        for (const release of releases) {
          if (release.preview?.directory) await rm(release.preview.directory, { recursive: true, force: true });
          if (release.status === "hold") throw new Error(`Unable to verify accepted snapshot for ${release.repo}`);
          products.push({ repo: release.repo, route: release.route, accepted: release.accepted ?? null });
          if (release.reason) observations.push({ name: release.repo, outcome: release.status });
        }
        const rejected = await omitRejectedProduct(storage, siteRevision, products);
        if (rejected) observations.push({ name: rejected, outcome: "retained preceding content after combined build failure" });
        return { inputs: { ...rules, ...inputs, products }, observations };
      },
    });
    const { reference, manifest, observations } = result;
    // The build step receives verified local copies and has no bucket credentials.
    const hashes = [reference.digest, manifest.catalog.digest, manifest.stats.digest,
      ...manifest.products.flatMap(({ accepted }) => accepted ? [accepted.provenance.contentDigest] : [])];
    for (const hash of hashes) await local.putSnapshot(hash, await verifiedBytes(storage, hash));
    await writeFile(sealPath, json({ reference, manifest, observations, durable: Boolean(durable) }));
    if (env.GITHUB_OUTPUT) await writeFile(env.GITHUB_OUTPUT, `artifact=${sealPath}\n`, { flag: "a" });
    await note(durable
      ? `Publisher storage verified for generation ${reference.generation} (${reference.digest}).`
      : `Sealed run-local generation ${reference.generation} (${reference.digest}). Nothing was recorded durably.`);
    for (const { name, outcome, ageMs } of observations) {
      await note(`${name}: ${outcome}${ageMs === undefined ? "" : ` (validated snapshot age: ${ageMs === null ? "unknown" : `${Math.floor(ageMs / 1000)} seconds`})`}`);
    }
  }

  async function filesDigest(root) {
    const files = await readdir(root, { recursive: true, withFileTypes: true });
    const entries = [];
    for (const file of files) {
      if (file.isDirectory()) continue;
      if (!file.isFile()) throw new Error("Unexpected file type in validated build");
      const path = join(file.parentPath, file.name);
      entries.push([path.slice(root.length + 1), digest(await readFile(path))]);
    }
    return digest(json(entries.sort(([a], [b]) => a < b ? -1 : Number(a > b))));
  }

  async function sealed() {
    const { reference, durable } = JSON.parse(await readFile(sealPath));
    return { reference, durable, manifest: await readManifest(local, reference) };
  }

  async function build() {
    const { reference, manifest } = await sealed();
    const identity = await rulesFor(manifest.siteRevision, { forAssembly: true });
    if (manifest.rulesDigest !== identity.rulesDigest || manifest.rulesVersion !== identity.rulesVersion) {
      throw new Error("Sealed site rules do not match the build checkout");
    }
    const products = manifest.products.flatMap(({ accepted }) => accepted ? [accepted] : []);
    async function render(root, assembled = false) {
      for (const [key, path] of Object.entries(inputPaths)) {
        await writeFile(join(root, path), await verifiedBytes(local, manifest[key].digest));
      }
      await writeFile(join(root, "public", markerName), json(markerFor(reference)));
      const args = assembled ? ["--", "--config", "preview-config.mjs"] : [];
      const options = { cwd: root, env: { PATH: env.PATH, HOME: env.HOME, TMPDIR: env.TMPDIR,
        CI: "true", ASTRO_TELEMETRY_DISABLED: "1" }, maxBuffer: 8 * 1024 * 1024 };
      for (const command of [["npm", "run", "build:check", ...args],
        ["node", join(rootPath, "scripts/check-site.mjs"), ...(assembled ? ["--assembled-dir", root] : [])]]) {
        const [executable, ...parameters] = command;
        const { stdout, stderr } = await run(executable, parameters, options);
        console.log(stdout + stderr);
      }
      for (const [key, path] of Object.entries(inputPaths)) {
        if (digest(await readFile(join(root, path))) !== manifest[key].digest) throw new Error("Build modified a sealed input");
      }
      await cp(join(root, "dist"), buildDirectory, { recursive: true });
    }

    if (products.length > 1) throw new Error("Site assembly supports one published product in the pilot");
    if (products.length === 1) {
      const [accepted] = products;
      const { product } = accepted.provenance;
      let preview;
      try {
        preview = await previewAccepted({ product, accepted, storage: local, stagingParent: directory, useCurrentSite: true });
        const output = await assembleReleasedSite({ accepted, preview }, { stagingParent: directory, build: stage => render(stage, true) });
        await rm(output, { recursive: true, force: true });
      } catch (error) {
        await writeFile(join(directory, "failed-product-build.json"), json(reference));
        throw error;
      } finally {
        if (preview?.directory) await rm(preview.directory, { recursive: true, force: true });
      }
    } else {
      await render(rootPath);
    }
    const marker = await readFile(join(buildDirectory, "client", markerName));
    if (!marker.equals(json(markerFor(reference)))) throw new Error("Build did not render the sealed generation marker");
    await writeFile(join(directory, "validated-build.json"), json({ ...reference, buildDigest: await filesDigest(buildDirectory) }));
  }

  async function promote() {
    const { reference, durable, manifest } = await sealed();
    const storage = durable && configuredStorage();
    const enabled = env.SITE_PROMOTION_ENABLED;
    const credential = env.SITE_DEPLOY_TOKEN;
    if (!storage || enabled !== "true" || !credential) return note("Promotion dormant. No deployment API calls.");
    const build = JSON.parse(await readFile(join(directory, "validated-build.json")));
    if (reference.digest !== build.digest || reference.generation !== build.generation ||
        manifest.siteRevision !== (await gitCommand(rootPath, ["rev-parse", "HEAD"])).trim() ||
        build.buildDigest !== await filesDigest(buildDirectory)) throw new Error("Validated build does not match the sealed inputs");
    await readManifest(storage, reference);
    const status = await promoteGeneration({
      storage, durable, enabled, credential, build, latestSite,
      deployment: () => cloudflareDeployment({ account: env.SITE_DEPLOY_ACCOUNT_ID, token: credential, directory, config, wrangler }),
    });
    await note(`Publisher generation ${reference.generation}: ${status}.`);
  }

  async function reject() {
    const failed = await readFile(join(directory, "failed-product-build.json")).catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
    if (!failed) return;
    const { durable } = await sealed();
    const storage = durable && configuredStorage();
    if (storage) await recordBuildRejection(storage, JSON.parse(failed));
  }

  const steps = { collect, build, promote, reject };
  if (!Object.hasOwn(steps, step)) throw new Error("Expected collect, build, promote or reject");
  await steps[step]();
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    await publish(process.argv[2]);
  } catch (error) {
    console.error(error.stderr || error.message);
    process.exitCode = 1;
  }
}
