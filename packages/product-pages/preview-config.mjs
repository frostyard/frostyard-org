// Copied into the private preview build by preview.mjs.
import { readFileSync } from "node:fs";
import { relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { satteri } from "@astrojs/markdown-satteri";
import siteConfig from "./astro.config.mjs";

const paths = JSON.parse(readFileSync(new URL("product-page-links.json", import.meta.url)));
const docsRoot = fileURLToPath(new URL("src/content/docs/", import.meta.url));

function candidateLinks({ fileURL }) {
  if (!fileURL) return;
  const file = relative(docsRoot, fileURLToPath(fileURL)).split(sep).join("/");
  if (!Object.hasOwn(paths, file)) return;
  const rewrites = new Map(paths[file]);
  function rewrite(node, ctx) {
    if (rewrites.has(node.url)) ctx.setProperty(node, "url", rewrites.get(node.url));
  }
  return { name: "product-page-links", link: rewrite, image: rewrite, definition: rewrite };
}

export default {
  ...siteConfig,
  markdown: { ...siteConfig.markdown, processor: satteri({ mdastPlugins: [candidateLinks] }) },
};
