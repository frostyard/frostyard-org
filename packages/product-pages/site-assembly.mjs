import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { routeFor } from "./content.mjs";

const run = promisify(execFile);

// The release reconciler has already selected and validated this snapshot.
// Reuse the staged page sources, assets and resolved links for the full site.
export async function assembleReleasedSite({ accepted, preview }, { stagingParent, build }) {
  if (!accepted || !preview?.directory || preview.diagnostics.length) {
    throw new Error("Assembly requires an accepted release and its successful preview.");
  }
  const { product, release, commit } = accepted.provenance;
  const { repo, prefix } = product;
  const directory = await mkdtemp(join(stagingParent, "released-site-"));
  // Astro expects its build root and its resolved packages in the same tree.
  const dependencies = fileURLToPath(new URL("../../node_modules/", import.meta.url));
  let stage;
  try {
    stage = await mkdtemp(join(dependencies, ".released-site-"));
    await cp(preview.directory, stage, {
      recursive: true, verbatimSymlinks: true,
      filter(path) {
        const [top, dependency] = relative(preview.directory, path).split(sep);
        return ![".astro", ".wrangler", "dist"].includes(top) &&
          !(top === "node_modules" && dependency?.startsWith("."));
      },
    });
    const section = prefix.slice(1);
    const links = JSON.parse(await readFile(join(stage, "product-page-links.json"), "utf8"));
    const files = Object.keys(links);
    const entry = `${section}index.md`;
    if (!files.includes(entry) || files.some(file => !file.startsWith(section))) {
      throw new Error("The preview routes do not belong to the accepted product.");
    }
    const routes = [entry, ...files.filter(file => file !== entry)].map(file => {
      const route = routeFor(file.slice(section.length));
      return route ? `${prefix}${route}/` : prefix;
    });
    const indexPath = join(stage, "src/content/docs", entry);
    const source = await readFile(indexPath, "utf8");
    const [, frontmatter, body] = /^---\n([^\n]+)\n---\n([\s\S]*)$/.exec(source) ?? [];
    const label = `Release [${release.tag}](${release.url}).`;
    if (!frontmatter || !body.startsWith(`${label}\n\n`)) {
      throw new Error("The preview index is missing the accepted release label.");
    }
    if (repo === "frostyard/updex") {
      const current = `Current Updex release [${release.tag}](${release.url}) (source commit [${commit}](https://github.com/${repo}/tree/${commit})).`;
      await writeFile(indexPath, `---\n${frontmatter}\n---\n${current}${body.slice(label.length)}`);
      const fallback = join(stage, "src/content/docs/docs/tools/updex.md");
      const localGuide = await readFile(fallback, "utf8");
      await writeFile(fallback, localGuide.replace(/^---\r?\n/, "---\npagefind: false\n"));
    }

    const { description } = JSON.parse(frontmatter);
    const manifest = "src/data/released-product.json";
    await writeFile(join(stage, manifest), JSON.stringify({
      repo, commit, release, description, routes,
    }), { flag: "wx" });
    if (build) {
      // The publisher runs npm in this stage, unlike the direct Astro preview.
      await cp(fileURLToPath(new URL("../../scripts/check-search-index.mjs", import.meta.url)),
        join(stage, "scripts/check-search-index.mjs"));
      await build(stage);
      return directory;
    }
    const astro = join(dependencies, "astro/bin/astro.mjs");
    const log = join(directory, "full-build.log");
    try {
      const { stdout, stderr } = await run(process.execPath, [astro, "build", "--config", "preview-config.mjs"], {
        cwd: stage, env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, ASTRO_TELEMETRY_DISABLED: "1", CI: "true" },
        maxBuffer: 8 * 1024 * 1024,
      });
      await writeFile(log, stdout + stderr);
    } catch (error) {
      throw new Error([error.message, error.stdout, error.stderr].filter(Boolean).join("\n"), { cause: error });
    }
    await Promise.all([
      cp(join(stage, "src"), join(directory, "src"), { recursive: true }),
      cp(join(stage, "public"), join(directory, "public"), { recursive: true }),
      cp(join(stage, "dist/client"), join(directory, "dist/client"), { recursive: true }),
    ]);
    return directory;
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  } finally {
    if (stage) await rm(stage, { recursive: true, force: true });
  }
}
