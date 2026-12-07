import { readFile } from "node:fs/promises";
import { prefixPattern } from "../../packages/product-pages/content.mjs";
import { commitPattern, repoPattern } from "../../packages/product-pages/github-releases.mjs";

export const UPDEX = "frostyard/updex";

// Read the projection created during assembly from the accepted release and
// validated pages. Selection and snapshot validation belong to discovery.
export async function readReleasedProduct(directory) {
  const file = new URL("src/data/released-product.json", directory);
  const { repo, commit, release, routes, description } = JSON.parse(await readFile(file, "utf8")) ?? {};
  if (typeof repo !== "string" || !repoPattern.test(repo) ||
      typeof commit !== "string" || !commitPattern.test(commit) || typeof release?.tag !== "string" ||
      !/^v?\d+\.\d+(?:\.\d+)?$/.test(release?.tag) ||
      release.url !== `https://github.com/${repo}/releases/tag/${release.tag}` ||
      !Array.isArray(release.assets) || !release.assets.every(name => typeof name === "string") ||
      !Array.isArray(routes) || !routes.length || new Set(routes).size !== routes.length ||
      !routes.every(route => typeof route === "string" && prefixPattern.test(route) && route.startsWith(routes[0])) ||
      typeof description !== "string" || !description.trim() ||
      (repo === UPDEX && !/^v?2\.\d+\.\d+$/.test(release.tag))) {
    throw new Error(`Malformed released product manifest: ${file.pathname}`);
  }
  return { repo, commit, release, routes, description };
}
