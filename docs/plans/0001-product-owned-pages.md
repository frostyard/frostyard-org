# Publish product-owned pages on frostyard.org

**Proposed for scope review.** Start with Updex. A change to a public command and its instructions should take one product PR. Readers see the instructions when that version ships. The website owns presentation, quality rules, and delivery. This serves the priority that frostyard.org documents everything that ships.

## Which repositories contribute?

A contributor owns public copy about something a reader installs, runs, or directly uses. A repository can supply facts, packages, or links without contributing a product section. The matrix is the proposed enrollment list. Only the pilot is enabled initially. An existing full manual can keep its home. Its product supplies a short, useful landing page and deep links, without maintaining a second manual.

| Source in frostyard | Proposed decision | Content on frostyard.org | Starting point or boundary |
| --- | --- | --- | --- |
| [updex](https://github.com/frostyard/updex) | Pilot | Full guide at `/updex/`, summary for the tools page | Move the existing [Updex guide](../../src/content/docs/docs/tools/updex.md). Preserve old URLs and section links. |
| [chairlift](https://github.com/frostyard/chairlift) | Include next | Full guide at `/chairlift/`, tools summary | Existing tools guide. First desktop app to use the contract. |
| [nsl](https://github.com/frostyard/nsl) | Include next | Overview at `/nsl/` and links to its manual | Existing tools guide and [dedicated manual](https://frostyard.github.io/nsl/). Keep useful host checks reachable. |
| [igloo](https://github.com/frostyard/igloo) | Include | Full guide at `/igloo/` | Existing tools guide. Its release format includes `v51.1`. |
| [intuneme](https://github.com/frostyard/intuneme) | Include | Overview at `/intuneme/` | Link to its [dedicated manual](https://frostyard.github.io/intuneme/). |
| [firn](https://github.com/frostyard/firn) | Include | Overview at `/firn/`, tools summary | Link to its [manual](https://frostyard.github.io/firn/). The cross-product install walkthrough stays editorial. |
| [frostmail](https://github.com/frostyard/frostmail) | Include | Public landing page and guide under `/frostmail/` | Preserve the Google OAuth home URL, its slashless form, the privacy link and current guide anchors. |
| [frostnotes](https://github.com/frostyard/frostnotes) | Include | Product page at `/frostnotes/` | Migrate the current apps guide and retain its useful deep links. |
| [frostmarks](https://github.com/frostyard/frostmarks) | Include | Overview at `/frostmarks/` | Link to its [manual](https://frostyard.github.io/frostmarks/). |
| [lodge](https://github.com/frostyard/lodge) | Include | Overview at `/lodge/` | People install and use its web shell. Link to its [manual](https://frostyard.github.io/lodge/). |
| [porter](https://github.com/frostyard/porter) | Include | Full guide at `/porter/` | The assistant is a user-facing product even though it runs inside Lodge. |
| [snosi](https://github.com/frostyard/snosi) | Include shipped images, separate rollout | Snow, Snowfield, Sundog, Floe and their shared base at existing routes | One repo owns multiple products. Keep the existing pages live until image publication proves which source revision shipped. Decide ownership of extension guides separately. |
| [hearth](https://github.com/frostyard/hearth) | Decision requested, default exclude | Toolkit for developers building apps, with its own manual | Include if external app authors are a product audience. Activate only with a qualifying release. |
| frostui, snowkit, clix, std | Exclude by default | Shared UI and Go libraries | Existing clix/std guides can remain readable. Exclusion changes enrollment only. |
| repogen, apt-publisher | Exclude | Package generation and publishing | Explicit plumbing exclusions. Existing public information about consuming packages stays accessible. |
| bootc-debian, homebrew-tap, flatpak-index, omarchy-apps | Exclude | Packaging, catalogs and distribution | A product page may link to the distribution service. |
| problem-intake, lab, testsuite | Exclude | Reporting and QA infrastructure | The shared statistics and reporting-privacy pages stay with the site. |
| frostyard-org, core | Central responsibilities | Site shell, homepage, cross-product navigation, search, policies and shared rules | Product-specific summaries on shared pages come from the product once enrolled. |
| Logomenu, hotedge, incus | Exclude | Maintained upstream forks | Keep upstream conventions. Existing catalog entries may link upstream. |
| Archived, retired, private operations and out-of-remit repositories | Exclude | No enrollment | Includes archived Pilothouse and Frostread. Revisit a product if it resumes shipping. |

The [site inventory](../site.md), [organization repository list](https://github.com/orgs/frostyard/repositories), and linked product READMEs establish the starting point. Eligibility follows the product's audience. A release tag, an existing website page, or a repository's lifecycle label alone does not qualify it.

## Phase 1. Establish the common standard (three changes)

**Done when** a maintainer can preview a product page in the actual site theme, get the same actionable failure locally and on a PR, and see which rules version ran.

| Step | Repository | Work | Stop condition | Size | Depends on |
| --- | --- | --- | --- | --- | --- |
| P1-S1 | frostyard/core | Amend ADR-0084 and the B9 baseline to recognize a released product-owned page. Cross-link this plan, update the conformance check and authoring guidance, retain existing documentation homes. | A released full guide meets B9, a landing page plus linked qualifying manual meets its own-site case, and a landing page alone fails the full-guide case. | S | — |
| P1-S2 | frostyard/frostyard-org | Provide one versioned authoring package with the template, voice guide, schema, actual prose checks and isolated site renderer. Use the existing Starlight layout and Pagefind. | A good fixture renders at its product URL. A broken source, asset, heading anchor or phrase produces a path and explanation. The preview shows shared navigation and privacy footer. | M | — |
| P1-S3 | frostyard/frostyard-org | Expose a read-only PR check and local command for that package. Add compatibility tests across enrolled content before promoting a rules version. | A new banned phrase fails the same fixture locally, on a product test PR and in site assembly. A breaking rule is held back until released content remains publishable. | M | P1-S2 |

## Phase 2. Publish one real Updex release (five changes and a release observation)

**Done when** an ordinary Updex release updates the public guide and tools card without a website PR. Capture the release, source commit, live URLs, search result and rollback proof before enrolling another product.

| Step | Repository | Work | Stop condition | Size | Depends on |
| --- | --- | --- | --- | --- | --- |
| P2-S1 | frostyard/updex | Import the current guide into `website/index.md`. Wire the shared checker into required CI and AGENTS.md. Move product facts, the tools-card summary and Updex-specific command checks with it. Cross-link the site contract. | An intentionally invalid edit fails on a product PR. The corrected page previews. A code-only public behavior change requires a docs impact decision. The current released guide still serves. | M | P1-S1, P1-S3 |
| P2-S2 | frostyard/frostyard-org | Implement allowlisted release discovery, immutable snapshots, isolated validation, build provenance and last-known-good recovery. Exercise the publisher in preview with fixture releases. | Unreleased, draft, prerelease, moved tag, older patch, failed fetch and repeat delivery cases preserve the expected revision. A second valid product still advances when the first candidate fails. Offline CI passes. | M | P1-S2 |
| P2-S2a | frostyard/frostyard-org | Implement the sole promotion job and replace direct production triggers under the site operator's control. Bind rendered product, catalog and stats snapshots to the generation. | Main, hourly discovery and the weekly stats refresh all use this path. Complete an older build after the newer one is live and assert no stale deployment request. A stats-only refresh advances the site. A failed refresh retains validated data and reports age. | M | P2-S2 |
| P2-S2b | frostyard/frostyard-org | Map the docs landing page and all extension guides to current versus independently verified pins. Preserve shared factual checks and index imported routes from the manifest alongside local inventory. | A newer Updex fixture passes the full offline site gate without editorial edits. Its release label advances, lagging routes appear in the drift report, and changing a verified citation or removing a required command fails. | M | P1-S2, P2-S2 |
| P2-S3 | frostyard/frostyard-org | Register Updex, render its tools summary and canonical page, stage redirects, and activate the publisher after a fallback is available at the canonical URL. | Preserve the 11 anchors, install verification sequence and one search result. Replay first-cutover and later per-product rollback with a cached redirect. Both reach the restored guide at `/updex/` with its anchor and a matching card. | M | P2-S1, P2-S2a, P2-S2b |
| P2-S4 | frostyard/updex | Observe the first normally authorized stable release containing the page. Record the publication result against the release. | Public `/updex/` and the tools card reflect the same released commit, the former URL resolves, and discovery-to-live time and live checks are recorded. A repeat refresh makes no change. | S | P2-S3 |

## Phase 3. Extend coverage one product at a time

**Done when** ChairLift publishes a full guide and nsl publishes a landing page linking its existing manual. Each subsequent included product has a reachable canonical route, an owner, and a recorded shipped revision.

Each row below is one product PR (size M). It uses the same contract, enables the required product check, updates its agent rule and README, maps old links and verifies a preview. Each also gets a separate size-S website registration PR after the product PR merges. The website PR registers routes and enables cutover only on the first valid release. Its stop condition is a live released page, preserved links and one search result. Keep the old page live while waiting for that release. Each pair can be scheduled independently within its wave.

| Step pair (product / website) | Product repository | Depends on | Additional acceptance |
| --- | --- | --- | --- |
| P3-S1 / P3-S2 | frostyard/chairlift | P2-S4 | Both the tools card and full guide reflect its release. |
| P3-S3 / P3-S4 | frostyard/nsl | P2-S4 | The landing page retains host checks, the problem-report link and a working link to the manual. |
| P3-S5 / P3-S6 | frostyard/igloo | P3-S2, P3-S4 | Two-part release version accepted and existing guide anchors preserved. |
| P3-S7 / P3-S8 | frostyard/intuneme | P3-S2, P3-S4 | Enrollment and removal instructions remain reachable. |
| P3-S9 / P3-S10 | frostyard/firn | P3-S2, P3-S4 | Tools card and installer walkthrough both reach the released page. |
| P3-S11 / P3-S12 | frostyard/frostmail | P3-S2, P3-S4 | The slashless OAuth homepage returns 200 directly and includes the privacy link. Existing guide links and anchors survive cutover. |
| P3-S13 / P3-S14 | frostyard/frostnotes | P3-S2, P3-S4 | Existing apps URL and published deep links still resolve. |
| P3-S15 / P3-S16 | frostyard/frostmarks | P3-S2, P3-S4 | Bookmark import guide remains reachable from the overview. |
| P3-S17 / P3-S18 | frostyard/lodge | P3-S2, P3-S4 | Host setup and links to the suite apps remain reachable. |
| P3-S19 / P3-S20 | frostyard/porter | P3-S2, P3-S4 | Existing guide reaches the released install and daily-use instructions. |

## Phase 4. Cover the operating-system products (conditional)

**Done when** a shipped image revision supplies its product page while the current image URLs, catalog and install journeys keep working. Start after explicit agreement on the image and extension boundaries.

| Step | Repository | Work | Stop condition | Size | Depends on |
| --- | --- | --- | --- | --- | --- |
| P4-S1 | frostyard/core | Amend ADR-0080 for the agreed pages and record the image publication signal. | The decision names the source of each image, shared guide and catalog section, plus the immutable revision of a successfully published image. | S | P2-S4 |
| P4-S2 | frostyard/snosi | Supply content for the four images and shared base. Bind it to the actual image publication record. | Each page previews from a shipped image revision. A build without a published image cannot advance a page. | M | P4-S1 |
| P4-S3 | frostyard/frostyard-org | Register image routes and migrate the existing product pages and homepage summaries. | Every image route and install link survives cutover. A single image rollback restores its prior content. | M | P4-S2 |

## Open scope decisions

1. Confirm the contributor matrix before enrollment. Hearth is the main audience question. The four shared libraries are proposed exclusions even where the site already carries a guide.
2. Confirm whether snosi should also supply individual extension descriptions. The proposed boundary puts image copy in snosi and keeps catalog assembly, extension management across products, and the general install walkthrough in the website. Existing extension URLs remain live.

## Later

Independent product deployments and a hosting move can be evaluated if a product needs a different renderer. The pilot does not depend on either.

## References

- [Publishing design](../design/product-owned-pages.md)
- [Product page contract](../specs/product-pages.md)
- [Architecture decision](../adr/0001-compose-product-pages-at-build-time.md)
- [Current B9 baseline](https://github.com/frostyard/core/blob/main/docs/specs/repository-baseline.md)
