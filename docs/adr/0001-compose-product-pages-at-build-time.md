# Compose product pages from released repository content

**Status** Proposed

## Context

Today the Updex CLI and its public guide change in different repositories. The site already has a Starlight theme, Pagefind search, tested routes and a Workers Builds deployment. Org baseline B9 identifies some documentation homes by a source path in the website repository. ADR-0080 also assigns the image and extension pages to that repository.

## Decision

Keep one website build. Source enrolled product pages and their listing summaries from immutable shipped revisions of their owning repositories. Keep presentation, authoring conventions and conformance checks in the website, with the same versioned checks available to product PRs. A website-owned collector discovers eligible releases. The product grants no deploy permission and sends no cross-repository event.

## Consequences

Code and public instructions share a review, and a release carries the matching guide. The website needs an allowlist, a release selector per publishing convention and durable last-known-good content. Publication can lag the release by a discovery interval plus build time. A correction to product prose normally ships in the next product release. B9 needs to recognize the new source location. An image rollout also needs an amendment to the image decision before moving its pages.

## Alternatives

- A pinned submodule or vendored copy requires a website pointer or content update for every product change.
- A Worker or self-hosted proxy can route a separate site per product. Each product then owns a renderer and deployment. Cross-product navigation and search need a separate integration.
- The same single build could run on a self-hosted runner and serve through a reverse proxy. That adds host operations to a project whose immediate need is content ownership.

## References

- [Current tool documentation decision](https://github.com/frostyard/core/blob/main/docs/adr/0084-accept-a-tools-own-site-or-a-frostyard-org-guide-as-its-docs-home.md)
- [Image documentation decision](https://github.com/frostyard/core/blob/main/docs/adr/0080-document-the-snosi-images-on-frostyard-org.md)
- [Publishing design](../design/product-owned-pages.md), [product page contract](../specs/product-pages.md), [rollout and matrix](../plans/0001-product-owned-pages.md)
