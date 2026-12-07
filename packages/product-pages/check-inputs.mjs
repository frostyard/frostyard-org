import { pageFile, prefixPattern, segment } from "./content.mjs";
import { commitPattern, repoPattern } from "./github-releases.mjs";
import { git } from "./rules-identity.mjs";

const fixtures = new Set(["good", "banned"]);

export function checkInputs({ repo, commit, prefix, fixture }) {
  if (!repoPattern.test(repo)) throw new Error("Supply the GitHub owner and repository name.");
  if (!commitPattern.test(commit)) throw new Error("Supply the candidate's full lowercase commit SHA.");
  if (!prefixPattern.test(prefix)) throw new Error("Supply an absolute URL prefix with lowercase slugs and a trailing slash.");
  if (fixture && !fixtures.has(fixture)) throw new Error("Unknown product page fixture.");
}

export function fixtureRoot(fixture) {
  return fixture ? `scripts/test/fixtures/product-page-check/${fixture}/` : "";
}

function treeEntries(output) {
  return output.split("\0").filter(Boolean).map(row => {
    const tab = row.indexOf("\t");
    const [mode, type, object] = row.slice(0, tab).split(" ");
    return { mode, type, object, path: row.slice(tab + 1) };
  });
}

const regular = entry => entry?.type === "blob" && ["100644", "100755"].includes(entry.mode);

export async function readCandidate({ candidateRoot, repo, commit, prefix, fixture }) {
  checkInputs({ repo, commit, prefix, fixture });
  if (!candidateRoot) throw new Error("Supply the local candidate repository directory.");
  const head = await git(candidateRoot, ["rev-parse", "--verify", "HEAD^{commit}"]);
  if (head.trim() !== commit) throw new Error("Checkout HEAD does not match the exact candidate commit.");
  const root = fixtureRoot(fixture);
  const directory = `${root}website`;
  const files = new Map();
  const issues = [];
  const rows = await git(candidateRoot, ["ls-tree", "--full-tree", "-rtz", commit, "--", directory]);
  for (const entry of treeEntries(rows)) {
    if (entry.path !== directory && !entry.path.startsWith(directory + "/")) continue;
    const path = entry.path.slice(root.length);
    const parts = path.split("/");
    const name = parts.pop();
    const valid = parts.every(part => segment.test(part)) &&
      (entry.type === "tree" ? segment.test(name) : regular(entry) && pageFile.test(name));
    if (!valid || (path === "website" && entry.type !== "tree")) {
      issues.push({ path, location: "file", rule: "content-type",
        fix: "Use regular lowercase Markdown, PNG, JPEG or WebP files under website/." });
    } else if (regular(entry)) {
      const bytes = await git(candidateRoot, ["cat-file", "blob", entry.object], { encoding: "buffer" });
      files.set(path.slice("website/".length), bytes);
    }
  }
  return {
    issues,
    input: { repo, commit, prefix, files, sourceIsFile: async path => {
      const source = `${root}${path}`;
      const row = await git(candidateRoot, ["ls-tree", "--full-tree", "-z", commit, "--", source]);
      return treeEntries(row).some(entry => entry.path === source && regular(entry));
    } },
  };
}
