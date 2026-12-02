// Helpers for the site checks. HTML discovery takes a directory URL and
// returns plain file system paths. A URL's pathname is percent-encoded, so a checkout path
// with a space or a non-ASCII character must go through fileURLToPath, never
// through URL.pathname or a `file://` template (frostyard-org#92).
import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// The files take names under a directory, in the walk's order: each
// directory's entries as readdir reports them, depth first. descend gives the
// directory an entry leads to, and take the files an entry is.
async function discover(directory, descend, take) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(entry => (
    entry.isDirectory() ? discover(descend(directory, entry.name), descend, take) : take(directory, entry.name)
  )));
  return nested.flat();
}

// Every .html file under the directory URL, as decoded file system paths.
export async function htmlFiles(directory) {
  return discover(
    directory,
    (parent, name) => new URL(`${encodeURIComponent(name)}/`, parent),
    (parent, name) => (name.endsWith(".html") ? [join(fileURLToPath(parent), name)] : []),
  );
}

// Every Markdown or MDX file under the directory path, in path order.
export async function markdownFiles(directory) {
  const files = await discover(
    directory,
    (parent, name) => join(parent, name),
    (parent, name) => {
      // Every entry's path is joined before the filter, as it always was: the
      // join is what rejects a Buffer or a URL directory, whatever the entries.
      const path = join(parent, name);
      return /\.mdx?$/.test(name) ? [path] : [];
    },
  );
  return files.sort();
}

// The page name of a built file, as the site check shows it in a message:
// the path relative to the dist directory URL, with a leading slash.
export function pageName(dist, file) {
  return `/${relative(fileURLToPath(dist), file)}`;
}

// The visible text of a page: scripts, styles and tags removed, white space
// folded to single spaces.
export function textOf(html) {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
