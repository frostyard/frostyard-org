// Compare the release each app, tool and sysext guide follows with the latest release.
//
// A page names the release it follows in its `follows` frontmatter
// ({ repo, tag }). This script asks the GitHub API for each repository's
// latest published release for products without a manifest selection.
// Pass --assembled-dir to compare Updex using the accepted build's manifest.
// Prints 1 line per page: the page, its tag, the
// latest tag, and OK, BEHIND or AHEAD. It needs the network, so CI does not run
// it; `npm test` checks without the network that `follows` matches the page.
// Exit codes: 0 all OK, 1 a page is behind or ahead, 2 an error or no
// tracked page.
import { readFile } from "node:fs/promises";
import { resolve, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readFollows, driftStatus, formatReport, parseLatestRelease, releaseFetchError, releaseHttpError } from "./lib/release-drift.mjs";
import { markdownFiles } from "./lib/site-files.mjs";
import { readReleasedProduct, UPDEX } from "./lib/released-product.mjs";
import { readUpdexPins, updexLagRows } from "./lib/updex-pins.mjs";

const TIMEOUT_SECONDS = 15;

async function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--assembled-dir")) {
    throw new Error("Usage: check-release-drift.mjs [--assembled-dir PATH]");
  }
  const build = args.length ? pathToFileURL(resolve(args[1]) + sep) : null;
  const root = build ? fileURLToPath(build) : process.cwd();
  const manifest = build && await readReleasedProduct(build);
  const selected = manifest?.repo === UPDEX ? manifest.release.tag : null;
  const pinRows = selected ? updexLagRows(await readUpdexPins(root), selected) : [];

  const tracked = [];
  for (const section of ["apps", "tools", "sysexts"]) {
    for (const path of await markdownFiles(resolve(root, "src/content/docs/docs", section))) {
      const page = relative(root, path);
      try {
        const follows = readFollows(await readFile(path, "utf8"));
        if (follows && !(selected && follows.repo === UPDEX)) tracked.push({ page, follows });
      } catch (error) {
        throw new Error(`${page}: ${error.message}`);
      }
    }
  }
  if (!tracked.length && !pinRows.length) throw new Error("No app, tool or sysext page carries follows frontmatter: nothing to check");
  const releases = new Map();
  for (const { follows: { repo } } of tracked) {
    if (releases.has(repo)) continue;
    const headers = { accept: "application/vnd.github+json", "user-agent": "frostyard-release-drift" };
    if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    try {
      const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers, signal: AbortSignal.timeout(TIMEOUT_SECONDS * 1000),
      });
      if (!response.ok) throw new Error(releaseHttpError(repo, response.status, response.headers.get("x-ratelimit-remaining")));
      releases.set(repo, parseLatestRelease(await response.json()));
    } catch (error) {
      throw new Error(releaseFetchError(repo, error, TIMEOUT_SECONDS));
    }
  }
  const rows = tracked.map(({ page, follows }) => {
    const latest = releases.get(follows.repo);
    return { page, follows: follows.tag, latest, status: driftStatus(follows, latest) };
  });
  const failing = [...rows, ...pinRows].filter(row => row.status !== "OK").length;
  if (rows.length) console.log(formatReport(rows));
  if (pinRows.length) {
    console.log("Route  Verified  Selected  Owner  Status");
    for (const { route, verified, selected, owner, status } of pinRows) {
      console.log(`${route}  ${verified}  ${selected}  ${owner}  ${status}`);
    }
  }
  console.log(`Checked ${rows.length + pinRows.length} pages against ${releases.size + Number(Boolean(selected))} repositories: ${failing} not OK.`);
  process.exitCode = failing ? 1 : 0;
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 2;
});
