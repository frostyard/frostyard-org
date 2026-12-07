# Publish product-owned pages on frostyard.org

**Proposed rollout.** Start with Updex. A change to a public command and its instructions should take one product PR. Readers see the instructions when that version ships. The website owns presentation, quality rules, and delivery. This serves the priority that frostyard.org documents everything that ships.

## Which repositories contribute?

This rollout covers products in the Frostyard GitHub organization. Repositories under other owners are outside this matrix. A contributor owns public copy about something a reader installs, runs, or directly uses. A repository can supply facts, packages, or links without contributing a product section. The matrix is the proposed enrollment list. Only the pilot is enabled initially. An existing full manual can keep its home. Its product supplies a short, useful landing page and deep links, without maintaining a second manual.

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
| [snosi](https://github.com/frostyard/snosi) | Include images and individual system extension descriptions | Snow, Snowfield, Sundog, Floe, Base and the descriptions at the existing extension routes | snosi supplies the description for each shipped extension. The website assembles the catalog and publishes the shared install and management instructions. |
| [hearth](https://github.com/frostyard/hearth) | Exclude | No frostyard.org product page | Its [developer manual](https://frostyard.github.io/hearth/) remains the documentation home. |
| frostui, snowkit, clix, std | Exclude by default | Shared UI and Go libraries | Keep the clix/std guides and allow an editorial FrostUI reference linking [root](https://pkg.go.dev/github.com/frostyard/frostui), [workspaceui](https://pkg.go.dev/github.com/frostyard/frostui/workspaceui) and [suite](https://pkg.go.dev/github.com/frostyard/frostui/suite). The gallery is a demo. The modules have independent tag lines and need no release selector for an editorial link. |
| repogen, apt-publisher | Exclude | Package generation and publishing | Retain the [Repogen manual](https://frostyard.github.io/repogen/) and existing package-consumer guidance. |
| bootc-debian, homebrew-tap, flatpak-index, omarchy-apps | Exclude | Packaging, catalogs and distribution | Preserve the [Flatpak catalog](https://frostyard.github.io/flatpak-index/) and package-consumer links. |
| problem-intake, lab, testsuite | Exclude | Reporting and QA infrastructure | QA evidence can support product claims. Keep statistics, reporting privacy and the opt-in explanation central, with a link to the [intake documentation](https://github.com/frostyard/problem-intake#readme). |
| frostyard-org, core | Central responsibilities | Site shell, homepage, cross-product navigation, search, policies and shared rules | Product-specific summaries on shared pages come from the product once enrolled. |
| Logomenu, hotedge, incus | Exclude | Maintained upstream forks | The Incus fork supplies Debian packages. The distinct [Incus system extension](https://frostyard.org/docs/sysexts/incus/) is built in snosi and its description comes from that repository in Phase 4. Keep extension descriptions reachable from the Snow catalog. |
| Archived, retired, private operations and out-of-remit repositories | Exclude | No enrollment | Includes archived Pilothouse and Frostread. Revisit a product if it resumes shipping. |

The [site inventory](../site.md), [organization repository list](https://github.com/orgs/frostyard/repositories), and linked product READMEs establish the starting point. Eligibility follows the product's audience. A release tag, an existing website page, or a repository's lifecycle label alone does not qualify it.

## Phase 1. Establish the common standard (three changes)

**Done when** a maintainer can preview a product page in the actual site theme, get the same actionable failure locally and on a PR, and see which rules version ran.

| Step | Repository | Work | Stop condition | Size | Depends on |
| --- | --- | --- | --- | --- | --- |
| P1-S1 | frostyard/core | Amend ADR-0084 and the B9 baseline to recognize a released product-owned page. Cross-link this plan, update the conformance check and authoring guidance, retain existing documentation homes. | A released full guide meets B9, a landing page plus linked qualifying manual meets its own-site case, and a landing page alone fails the full-guide case. | S | — |
| P1-S2 | frostyard/frostyard-org | Provide one versioned authoring package with the template, voice guide, schema, actual prose checks and isolated site renderer. Use the existing Starlight layout and Pagefind. | A good fixture renders at its product URL. A broken source, asset, heading anchor or phrase produces a path and explanation. The preview shows shared navigation and privacy footer. | M | — |
| P1-S3 | frostyard/frostyard-org | Expose a read-only PR check and local command for that package. Add compatibility tests across enrolled content before promoting a rules version. | A new banned phrase fails the same fixture locally, on a product test PR and in site assembly. A breaking rule is held back until released content remains publishable. | M | P1-S2 |

## Phase 2. Publish one real Updex release (five changes, an operator cutover and a release observation)

**Done when** an ordinary Updex release updates the public guide and tools card without a website PR. Capture the release, source commit, live URLs, search result and rollback proof before enrolling another product.

| Step | Repository | Work | Stop condition | Size | Depends on |
| --- | --- | --- | --- | --- | --- |
| P2-S1 | frostyard/updex | Import the current guide into `website/index.md`. Run the shared checker within the existing required Docs integrity job on both pull_request and merge_group, and link it from AGENTS.md. Move product facts, the tools-card summary and Updex-specific command checks with it. Cross-link the site contract. | An intentionally invalid edit fails on a product PR. The corrected page previews. A code-only public behavior change requires a docs impact decision. The merge queue reports the required result for the queued head. Keep the README on its working old URL until the canonical fallback or first released page serves a 200. | M | P1-S1, P1-S3 |
| P2-S2 | frostyard/frostyard-org | Implement allowlisted release discovery, immutable snapshots, isolated validation, build provenance and last-known-good recovery. Exercise the publisher in preview with fixture releases. | Unreleased, draft, prerelease, moved tag, older patch, failed fetch and repeat delivery cases preserve the expected revision. A second valid product still advances when the first candidate fails. Offline CI passes. | M | P1-S2 |
| P2-S2a | frostyard/frostyard-org | Implement the sole promotion job and route main pushes, hourly discovery and the weekly stats refresh to it in the repository. Bind rendered product, catalog and stats snapshots to the generation. Keep durable state behind the existing storage adapter interface and add an R2 adapter tested against a fake; no live bucket is needed to merge. The job ships dormant: until the site operator sets the repository switch, the deployment credential and the publisher's storage, it builds and seals generations without promoting, and Workers Builds and the stats hook keep deploying as they do today. With no storage configured, a run keeps its sealed manifest as a run artifact and reports that nothing was recorded durably. Write the cutover and rollback steps into the deployment runbook in `docs/development.md`. | Merged, with tests against a fake deployment API: complete an older build after the newer one is live and assert no stale deployment request; a stats-only refresh advances the site; a failed refresh retains validated data and reports its age; with the switch off, no trigger makes a deployment call and the existing paths still run; with no storage configured, a run writes nothing durable and says so. Merging changes no live deploy settings and needs no live storage. | M | P2-S2 |
| P2-S2a-live | frostyard/frostyard-org | Operator cutover, no PR. Brian, as site operator, follows the runbook from P2-S2a: create or reuse a publisher-only R2 bucket, give the job access to it under the names the runbook lists, add the deployment credential, and confirm that one dormant run records its generation in that bucket. Then retire both legacy trigger paths: turn off Workers Builds' production deploy from main while keeping PR previews, and delete the stats deploy hook and its secret. Only then drain the queued and running production builds, and set the switch last. Then observe the new path. | A push to main, an hourly discovery run and a manual weekly stats run each promote through the new job. Cloudflare's active deployment and the public generation marker match the generation recorded in the publisher-only bucket. No previous production path can still switch traffic. | S | P2-S2a |
| P2-S2b | frostyard/frostyard-org | Map the docs landing page and all extension guides to current versus independently verified pins. Preserve shared factual checks and index imported routes from the manifest alongside local inventory. | A second stable v2 fixture with a changed package filename or command, followed by a newer dev prerelease, passes the full offline site gate without editorial edits. Drift uses the manifest selector in place of /releases/latest. Its release label advances, lagging routes appear in the drift report, and changing a verified citation or removing a required command fails. | M | P1-S2, P2-S2 |
| P2-S3 | frostyard/frostyard-org | Register Updex, render its tools summary and canonical page, stage redirects, and activate the publisher after a fallback is available at the canonical URL. | Preserve the 11 anchors, install verification sequence and one search result. Replay first-cutover and later per-product rollback with a cached redirect. Both reach the restored guide at `/updex/` with its anchor and a matching card. | M | P2-S1, P2-S2a-live, P2-S2b |
| P2-S4 | frostyard/updex | Observe the first normally authorized stable release containing the page. Record the publication result against the release. | Public `/updex/` and the tools card reflect the same released commit, the former URL resolves, and discovery-to-live time and live checks are recorded. A repeat refresh makes no change. | S | P2-S3 |

## Phase 3. Extend coverage one product at a time

**Done when** ChairLift publishes a full guide and nsl publishes a landing page linking its existing manual. Each subsequent included product has a reachable canonical route, an owner, and a recorded shipped revision.

Each row starts with a product PR (size M) and then a website registration PR (size S). The product PR enables the shared check, links the authoring rules, preserves working README links, maps old links and verifies a preview. Registration completes on merge with a tested fallback and release fixture. It opens a separate release observation for that product (size S, no PR). The observation closes only when the live canonical page, preserved links, search result and shipped revision are verified. While waiting, the existing page keeps serving. Start the broader wave only after **both** ChairLift and nsl observations close. Use the [publication evidence table](../specs/product-pages.md#evidence-for-release-and-install-claims) when checking every product.

| Steps (product / registration / live observation) | Product repository | Depends on | Additional acceptance |
| --- | --- | --- | --- |
| P3-S1 / P3-S2 / P3-S2-live | frostyard/chairlift | P2-S4 | Both the tools card and full guide reflect its release. |
| P3-S3 / P3-S4 / P3-S4-live | frostyard/nsl | P2-S4 | The landing page retains host checks, the problem-report link and a working link to the manual. |
| P3-S5 / P3-S6 / P3-S6-live | frostyard/igloo | P3-S2-live, P3-S4-live | Accept the two-part tag, verify the attested Flatpak in the published index, and preserve guide anchors. |
| P3-S7 / P3-S8 / P3-S8-live | frostyard/intuneme | P3-S2-live, P3-S4-live | Follow enrollment and removal deep links into the current manual. Verify any container-version claim independently. |
| P3-S9 / P3-S10 / P3-S10-live | frostyard/firn | P3-S2-live, P3-S4-live | Both routes reach the released guide. Preserve the recipe, reinstall and v1 cutoff anchors or map them to equivalent manual sections. Verify the stated cutoff at the selected release. |
| P3-S11 / P3-S12 / P3-S12-live | frostyard/frostmail | P3-S2-live, P3-S4-live | The slashless OAuth homepage returns 200 directly and includes the privacy link. Existing guide links and anchors survive cutover. |
| P3-S13 / P3-S14 / P3-S14-live | frostyard/frostnotes | P3-S2-live, P3-S4-live | Existing apps URL and published deep links still resolve. |
| P3-S15 / P3-S16 / P3-S16-live | frostyard/frostmarks | P3-S2-live, P3-S4-live | Bookmark import guide remains reachable from the overview. |
| P3-S17 / P3-S18 / P3-S18-live | frostyard/lodge | P3-S2-live, P3-S4-live | Host setup and links to the suite apps remain reachable. |
| P3-S19 / P3-S20 / P3-S20-live | frostyard/porter | P3-S2-live, P3-S4-live | Existing guide reaches the released install and daily-use instructions. |

## Phase 4. Publish the image pages and extension descriptions from snosi

**Done when** each image page and individual extension description comes from its shipped snosi revision. Existing image and extension URLs, catalog entries and install guides remain reachable.

| Step | Repository | Work | Stop condition | Size | Depends on |
| --- | --- | --- | --- | --- | --- |
| P4-S1 | frostyard/core | Amend ADR-0080 for the agreed pages and record the image publication signal. | Record a production publication rule per profile and the Base reference rule below. Specify snosi ownership of individual descriptions and require signed publication records per suite and extension. Catalog assembly and lifecycle instructions stay editorial. | S | P2-S4 |
| P4-S2 | frostyard/snosi | Supply content for the four images and shared base. Bind it to the actual image publication record. | Bind each profile to a signed production OCI digest and source SHA. With Snow published and a sibling failed, only Snow advances. Snowfield hardware qualification cites Surface evidence separately from VM checks. | M | P4-S1 |
| P4-S3 | frostyard/frostyard-org | Register image routes and migrate the existing product pages and homepage summaries. | Verify both landing and docs routes for every profile, plus install links. Roll back one profile while sibling pages retain their published revisions. | M | P4-S2 |
| P4-S4 | frostyard/snosi | Put each individual extension description beside its source in the snosi public content tree. Apply the same website-owned authoring checks in product CI. Associate each published suite and extension with its signed artifact digest and content source commit. | A description change previews on the snosi PR. Only the matching published extension revision becomes eligible. An unpublished sibling retains its earlier description. | M | P4-S1, P1-S3 |
| P4-S5 | frostyard/frostyard-org | Import the released descriptions into the existing extension pages and use them wherever the catalog displays that copy. Keep catalog assembly, shared lifecycle instructions and the general install walkthrough in the website. | Check all registered extension routes and anchors, catalog links, search and website-owned Updex command pins. Run the [two-suite publication and rollback fixture](../specs/product-pages.md#one-extension-url-across-debian-suites). One suite can advance or roll back while the other keeps its verified copy. Both labeled catalog links and legacy anchors resolve on one canonical page with one search result, without a website PR. | M | P4-S4, P2-S4 |

Base is a shared reference. For statements about all profiles, source its page from the most recent common ancestor of their currently published source commits and verify each shared claim against all four manifests. When revisions diverge, label differences on the profile pages and hold the previous verified Base text until it is supported across all four. Base has no independent release or installation claim.

## Later

Independent product deployments and a hosting move can be evaluated if a product needs a different renderer. The pilot does not depend on either.

## References

- [Publishing design](../design/product-owned-pages.md)
- [Product page contract](../specs/product-pages.md)
- [Architecture decision](../adr/0001-compose-product-pages-at-build-time.md)
- [Current B9 baseline](https://github.com/frostyard/core/blob/main/docs/specs/repository-baseline.md)
