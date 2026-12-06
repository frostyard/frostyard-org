import Ajv from "ajv";
import { parseDocument } from "yaml";
import { markdownToMdast, markdownToHtml } from "satteri";
import { satteriHeadingIdsPlugin } from "@astrojs/markdown-satteri";
import schema from "./frontmatter.schema.json" with { type: "json" };
import { findings } from "./prose.mjs";

const frontmatter = new Ajv({ allErrors: true }).compile(schema);
const features = { gfm: true, smartPunctuation: true, directive: true };
const siteMarkup = new Set(["html", "containerDirective", "leafDirective", "textDirective"]);

function* descendants(node) {
  yield node;
  for (const child of node.children ?? []) yield* descendants(child);
}

function sectionText(node) {
  if (node.value != null) return node.value;
  return (node.children ?? []).map(sectionText).join("");
}

function frontmatterData(node, issue) {
  if (node?.type !== "yaml" || node.position.start.offset !== 0) {
    issue("frontmatter", "frontmatter", "Start the page with YAML frontmatter containing title and description.");
    return;
  }
  const yaml = parseDocument(node.value);
  let value;
  try {
    if (yaml.errors.length || yaml.warnings.length) throw new Error("invalid YAML");
    value = yaml.toJS({ maxAliasCount: 0 });
  } catch {
    issue("frontmatter", "frontmatter", "Use plain YAML with unique keys, without tags or aliases.");
    return;
  }
  if (!frontmatter(value)) {
    for (const error of frontmatter.errors) {
      const key = error.params.additionalProperty ?? error.params.missingProperty ?? error.instancePath.slice(1);
      const field = key ? `frontmatter.${key}` : "frontmatter";
      const fix = error.keyword === "additionalProperties"
        ? "Remove this field. Only title and description are allowed."
        : `Set a nonblank single-line ${key || "title and description"} (title up to 80 characters, description up to 160).`;
      issue(field, "frontmatter", fix);
    }
    return;
  }
  for (const key of ["title", "description"]) {
    for (const item of findings(value[key])) issue(`frontmatter.${key}`, "prose", `"${item.phrase}" (${item.kind}). ${item.use}`);
  }
  return value;
}

export async function parsePage(bytes, issue) {
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    issue("file", "markdown", "Save the page as UTF-8.");
    return;
  }
  const tree = markdownToMdast(text, { features });
  const [first] = tree.children;
  const metadata = frontmatterData(first, issue);
  if (!metadata) return;

  const firstBodyLine = first.position.end.line + 1;
  const body = text.split("\n").slice(firstBodyLine - 1).join("\n");
  const links = [];
  const definitions = new Map();
  const sources = tree.children.filter(node => node.type === "heading" && /^sources$/i.test(sectionText(node)));
  const sourcesHeading = sources[0];
  const sourcesLine = sourcesHeading?.position.start.line;
  const headingAfterSources = tree.children.some(node =>
    node.type === "heading" && node.depth <= 2 && node.position.start.line > sourcesLine);
  if (sources.length !== 1 || sourcesHeading.depth !== 2 || headingAfterSources) {
    issue(sourcesLine ?? "body", "sources", "End the page with one level-two Sources section.");
  }

  for (const node of descendants(tree)) {
    const line = node.position?.start.line;
    if (siteMarkup.has(node.type)) issue(line, "markdown", "Use plain Markdown without raw HTML or component directives.");
    if (node.type === "heading" && node.depth === 1) {
      issue(line, "markdown", "Start body headings at level two. The title supplies the page heading.");
    }
    if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node);
    if (["link", "image", "linkReference", "imageReference"].includes(node.type)) {
      links.push({
        node,
        line,
        image: node.type.startsWith("image"),
        citation: node.type.startsWith("link") && sourcesLine != null && line > sourcesLine,
      });
    }
  }
  if (sourcesLine != null && !links.some(link => link.citation)) {
    issue(sourcesLine, "sources", "Cite at least one immutable source in this section.");
  }

  // The legacy scanner skips the literal Sources heading. Use the parsed
  // boundary here so setext headings and heading markup have the same meaning.
  const prose = text.split("\n").slice(firstBodyLine - 1, sourcesLine ? sourcesLine - 1 : undefined).join("\n");
  for (const item of findings(prose)) {
    issue(firstBodyLine + item.line - 1, "prose", `"${item.phrase}" (${item.kind}). ${item.use}`);
  }

  const rendered = await markdownToHtml(body, {
    features,
    hastPlugins: [satteriHeadingIdsPlugin()],
    data: { astro: { headings: [] } },
  });
  const anchors = new Set(rendered.data.astro.headings.map(heading => heading.slug));
  return { metadata, body, anchors, links, definitions };
}
