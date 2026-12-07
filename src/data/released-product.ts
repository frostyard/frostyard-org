// This input exists only in an assembled release preview.
interface ReleasedProduct {
  repo: string;
  release: { tag: string; url: string };
  commit: string;
  description: string;
}

const files = import.meta.glob<ReleasedProduct>("./released-product.json", { eager: true, import: "default" });
const product = files["./released-product.json"];
export const selectedUpdex = product?.repo === "frostyard/updex" ? product : undefined;
