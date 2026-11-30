// Helpers for the site checks. HTML discovery takes a directory URL and
// returns plain file system paths. A URL's pathname is percent-encoded, so a checkout path
// with a space or a non-ASCII character must go through fileURLToPath, never
// through URL.pathname or a `file://` template (frostyard-org#92).
import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Every .html file under the directory URL, as decoded file system paths.
export async function htmlFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(entry => {
    if (entry.isDirectory()) return htmlFiles(new URL(`${encodeURIComponent(entry.name)}/`, directory));
    return entry.name.endsWith(".html") ? [join(fileURLToPath(directory), entry.name)] : [];
  }));
  return nested.flat();
}

// Every Markdown or MDX file under the directory path, in path order.
export async function markdownFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return markdownFiles(path);
    return /\.mdx?$/.test(entry.name) ? [path] : [];
  }));
  return nested.flat().sort();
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
