import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";

const slug = "[a-z0-9]+(?:-[a-z0-9]+)*";
export const segment = new RegExp(`^${slug}$`);
export const prefixPattern = new RegExp(`^(?:/${slug})+/$`);
export const imageType = /\.(?:png|jpe?g|webp)$/;
export const pageFile = new RegExp(`^${slug}\\.(?:md|png|jpe?g|webp)$`);
const contentName = new RegExp(`^${slug}(?:\\.(?:md|png|jpe?g|webp))?$`);

export function routeFor(file) {
  return file.replace(/(?:^|\/)index\.md$/, "/").replace(/\.md$/, "/").replace(/\/$/, "");
}

export function resolveSegments(base, path) {
  const parts = base ? base.split("/") : [];
  for (const raw of path.split("/")) {
    const part = decodeURIComponent(raw);
    if (/[\\/%\u0000-\u001f\u007f]/.test(part)) throw new Error("Use literal path separators and safe file names.");
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (!parts.length) throw new Error("Keep the target inside its allowed root.");
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return parts.join("/");
}

export function validImage(name, bytes) {
  if (name.endsWith(".png")) return bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  if (name.endsWith(".webp")) return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  return bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"));
}

export async function candidateEntry(root, path) {
  let parent = root;
  const parts = path ? path.split("/") : [];
  for (const [index, part] of ["", ...parts].entries()) {
    parent = join(parent, part);
    const stat = await lstat(parent);
    if (stat.isSymbolicLink()) throw new Error("Replace the symlink with a regular file or directory.");
    if (index === parts.length) return stat;
    if (!stat.isDirectory()) throw new Error("Use a directory for each parent path.");
  }
}

async function readRegular(path) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!(await file.stat()).isFile()) throw new Error("Replace the entry with a regular file.");
    return await file.readFile();
  } finally {
    await file.close();
  }
}

export async function readContent(root, report) {
  const files = new Map();
  async function scan(path) {
    const names = await readdir(join(root, path));
    for (const name of names.sort()) {
      const file = `${path}/${name}`;
      if (!contentName.test(name)) {
        report(file, "file", "content-type", "Use lowercase slug names and only Markdown, PNG, JPEG or WebP.");
        continue;
      }
      try {
        const stat = await candidateEntry(root, file);
        if (stat.isDirectory() && segment.test(name)) {
          await scan(file);
        } else if (stat.isFile() && (name.endsWith(".md") || imageType.test(name))) {
          const bytes = await readRegular(join(root, file));
          if (name.endsWith(".md") || validImage(name, bytes)) {
            files.set(file.slice("website/".length), bytes);
          } else {
            report(file, "file", "asset-type", "Use image bytes that match the file extension.");
          }
        } else {
          report(file, "file", "content-type", "Use a regular Markdown or approved image file, or a slug directory.");
        }
      } catch (error) {
        report(file, "file", "content-path", error.code ? "Read a regular file inside website/." : error.message);
      }
    }
  }
  try {
    if (!(await candidateEntry(root, "website")).isDirectory()) throw new Error("Add the website/ directory.");
    await scan("website");
  } catch (error) {
    report("website", "directory", "content-path", error.code ? "Add a readable website/ directory." : error.message);
  }
  return files;
}
