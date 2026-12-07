import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { routeFor } from "./content.mjs";

const run = promisify(execFile);

// The release reconciler has already selected and validated this snapshot.
// Reuse the staged page sources, assets and resolved links for the full site.
export async function assembleReleasedSite({ accepted, preview }, { stagingParent }) {
  if (!accepted || !preview?.directory || preview.diagnostics.length) {
    throw new Error("Assembly requires an accepted release and its successful preview.");
  }
  const { product, release, commit } = accepted.provenance;
  const { repo, prefix } = product;
  const directory = await mkdtemp(join(stagingParent, "released-site-"));
  try {
    await cp(preview.directory, directory, { recursive: true, verbatimSymlinks: true });
    const section = prefix.slice(1);
    const links = JSON.parse(await readFile(join(directory, "product-page-links.json"), "utf8"));
    const files = Object.keys(links);
    const entry = `${section}index.md`;
    if (!files.includes(entry) || files.some(file => !file.startsWith(section))) {
      throw new Error("The preview routes do not belong to the accepted product.");
    }
    const routes = [entry, ...files.filter(file => file !== entry)].map(file => {
      const route = routeFor(file.slice(section.length));
      return route ? `${prefix}${route}/` : prefix;
    });
    const indexPath = join(directory, "src/content/docs", entry);
    const source = await readFile(indexPath, "utf8");
    const [, frontmatter, body] = /^---\n([^\n]+)\n---\n([\s\S]*)$/.exec(source) ?? [];
    const label = `Release [${release.tag}](${release.url}).`;
    if (!frontmatter || !body.startsWith(`${label}\n\n`)) {
      throw new Error("The preview index is missing the accepted release label.");
    }
    if (repo === "frostyard/updex") {
      const current = `Current Updex release [${release.tag}](${release.url}) (source commit [${commit}](https://github.com/${repo}/tree/${commit})).`;
      await writeFile(indexPath, `---\n${frontmatter}\n---\n${current}${body.slice(label.length)}`);
      const fallback = join(directory, "src/content/docs/docs/tools/updex.md");
      const localGuide = await readFile(fallback, "utf8");
      await writeFile(fallback, localGuide.replace(/^---\r?\n/, "---\npagefind: false\n"));
    }

    const { description } = JSON.parse(frontmatter);
    await writeFile(join(directory, "src/data/released-product.json"), JSON.stringify({
      repo, commit, release, description, routes,
    }), { flag: "wx" });
    const astro = join(directory, "node_modules/astro/bin/astro.mjs");
    const log = join(directory, "full-build.log");
    try {
      const { stdout, stderr } = await run(process.execPath, [astro, "build", "--config", "preview-config.mjs"], {
        cwd: directory, env: { ...process.env, ASTRO_TELEMETRY_DISABLED: "1", CI: "true" }, maxBuffer: 8 * 1024 * 1024,
      });
      await writeFile(log, stdout + stderr);
    } catch (error) {
      throw new Error([error.message, error.stdout, error.stderr].filter(Boolean).join("\n"), { cause: error });
    }
    return directory;
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
