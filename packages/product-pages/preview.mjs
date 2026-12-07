import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { htmlToHast } from "satteri";
import { diagnostic } from "./rules.mjs";
import { validate } from "./validate.mjs";

const run = promisify(execFile);
const site = fileURLToPath(new URL("../../", import.meta.url));
const siteFiles = [
  "astro.config.mjs", "package.json", "tsconfig.json", "wrangler.jsonc",
  "public", "src", "scripts/lib/release-drift.mjs",
];
const snapshots = ["src/data/extensions.json", "src/data/problem-stats.json"];

async function stageSite(directory, siteRevision) {
  if (siteRevision) {
    const archive = join(directory, "site.tar");
    await run("git", ["archive", `--output=${archive}`, siteRevision, ...siteFiles], { cwd: site });
    try {
      await run("tar", ["-xf", archive], { cwd: directory });
    } finally {
      await rm(archive, { force: true });
    }
  } else {
    await Promise.all(siteFiles.map(path => cp(join(site, path), join(directory, path), { recursive: true })));
    for (const path of snapshots) {
      const { stdout } = await run("git", ["show", `HEAD:${path}`], { cwd: site, encoding: "buffer", maxBuffer: 10 * 1024 * 1024 });
      await writeFile(join(directory, path), stdout);
    }
  }
  await cp(fileURLToPath(new URL("preview-config.mjs", import.meta.url)), join(directory, "preview-config.mjs"));
  // Keep Vite's writable caches local to the stage. Only installed packages
  // point to the trusted checkout.
  const dependencies = join(directory, "node_modules");
  await mkdir(dependencies);
  for (const name of await readdir(join(site, "node_modules"))) {
    if (!name.startsWith(".")) await symlink(join(site, "node_modules", name), join(dependencies, name));
  }
}

async function stagePages(directory, { prefix, pages, assets }, releaseLabel) {
  const section = prefix.slice(1, -1);
  const manifest = {};
  for (const page of pages.values()) {
    const file = `${section}/${page.file}`;
    const target = join(directory, "src/content/docs", file);
    await mkdir(dirname(target), { recursive: true });
    const yaml = JSON.stringify(page.metadata);
    const body = page.route === "" && releaseLabel ? `${releaseLabel}\n\n${page.body}` : page.body;
    await writeFile(target, `---\n${yaml}\n---\n${body}`, { flag: "wx" });
    manifest[file] = [...page.rewrites];
  }
  for (const [file, bytes] of assets) {
    const target = join(directory, "public", section, "_assets", file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes, { flag: "wx" });
  }
  await writeFile(join(directory, "product-page-links.json"), JSON.stringify(manifest));
}

function containsId(node, id) {
  return node.properties?.id === id || (node.children ?? []).some(child => containsId(child, id));
}

async function checkPublicLinks(client, pages, diagnostics) {
  const documents = new Map();
  for (const page of pages.values()) {
    for (const { line, path, fragment } of page.publicLinks) {
      if (!documents.has(path)) {
        const { html, file } = await builtTarget(client, path);
        documents.set(path, { html, file });
      }
      const { html, file } = documents.get(path);
      if (!file || (fragment && (!html || !containsId(html, fragment)))) {
        const target = fragment ? `${path}#${fragment}` : path;
        diagnostics.push(diagnostic(`website/${page.file}`, line, "public-link",
          `Destination "${target}" is missing in the preview. Use an existing public page, file or anchor.`));
      }
    }
  }
}

async function builtTarget(client, path) {
  for (const file of [join(client, path, "index.html"), join(client, path)]) {
    const info = await stat(file).catch(error => {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
    });
    if (info?.isFile()) {
      const html = file.endsWith(".html") ? htmlToHast(await readFile(file, "utf8")) : undefined;
      return { html, file };
    }
  }
  return {};
}

export async function preview(options, { stagingParent = tmpdir(), siteRevision, releaseLabel } = {}) {
  if (siteRevision !== undefined && !/^[0-9a-f]{40}$/.test(siteRevision)) {
    throw new Error("Supply a full site revision SHA.");
  }
  let validated = siteRevision ? undefined : await validate(options);
  if (validated?.diagnostics.length) return validated;

  const outputParent = await realpath(stagingParent);
  if (["src", "public"].some(name => {
    const root = join(site, name);
    return outputParent === root || outputParent.startsWith(root + sep);
  })) {
    throw new Error("Choose a staging parent outside the site's source and public directories.");
  }

  // Keep Astro's build root on the same path hierarchy as its trusted modules.
  // A caller's output directory may live on a different mount or top-level path.
  const dependencies = await realpath(join(site, "node_modules"));
  let directory;
  let log;
  const stage = await mkdtemp(join(dependencies, ".product-pages-"));
  const astro = join(site, "node_modules/astro/bin/astro.mjs");
  try {
    await stageSite(stage, siteRevision);
    validated ??= await validate(options, { siteRoot: pathToFileURL(stage + sep) });
    if (validated.diagnostics.length) return validated;
    directory = await mkdtemp(join(outputParent, "product-pages-"));
    log = join(directory, "build.log");
    await stagePages(stage, validated, releaseLabel);
    try {
      const { stdout, stderr } = await run(process.execPath, [astro, "build", "--config", "preview-config.mjs"], {
        cwd: stage,
        env: { PATH: process.env.PATH, TMPDIR: tmpdir(), ASTRO_TELEMETRY_DISABLED: "1", CI: "true" },
        maxBuffer: 8 * 1024 * 1024,
      });
      await writeFile(log, stdout + stderr);
    } catch (error) {
      await writeFile(log, [error.message, error.stdout, error.stderr].filter(Boolean).join("\n"));
      throw new Error(`Product pages rules ${validated.rulesVersion} could not build the preview. See ${log}.`, { cause: error });
    }
    await cp(stage, directory, { recursive: true, verbatimSymlinks: true });
  } finally {
    await rm(stage, { recursive: true, force: true });
  }

  const { rulesVersion, diagnostics } = validated;
  const client = join(directory, "dist/client");
  await checkPublicLinks(client, validated.pages, diagnostics);
  return { rulesVersion, diagnostics, directory, client, log };
}
