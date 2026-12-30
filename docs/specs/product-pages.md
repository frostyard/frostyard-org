# Product page contract

**Status** Proposed. Applies to repositories enrolled by the [plan](../plans/0001-product-owned-pages.md). The [design](../design/product-owned-pages.md) describes publication.
Production publication of product-owned pages is on hold. The publication
requirements below do not describe the live Workers Builds deploy.

## What the product owns

- The product MUST supply `website/index.md` with a title, short description and task-first introduction. Additional Markdown pages and local images MAY live below `website/`. A registry entry assigns the public prefix and old routes. Paths and relative links MUST resolve inside the assigned section or to an explicitly linked public destination.
- The index description is the shared listing summary. If a listing needs a command or capability, it MUST use declared structured product metadata or link to the guide. The website MUST NOT maintain a parallel copy of that fact.
- A full guide MUST cover installation and updates and provide success indicators. An overview MUST lead to the canonical manual. Both use sentence-case headings and the website's [docs voice](../agents/skills/docs-voice.md). Authors MUST keep the Sources footer and link material claims to immutable sources. A relative citation into the same product tree is resolved to the actual candidate commit in preview and the released commit in production. This avoids making a commit refer to its own hash.
- The release label and evidence link come from the selected release during assembly. A product MUST NOT guess the next tag in its PR. Historical versions inside the guide retain their meaning. Migrate the pilot's existing `follows` metadata, guide sentence and drift checks to use the same selected release.
- Markdown and approved image types are data. The importer MUST reject executable MDX, raw HTML, scripts, site configuration, symlinks, traversal outside the content root, route collisions and unapproved asset types. Presentation components and any special rendering belong in the central renderer. Excluded product repository files MUST NOT enter the site build.

## What the website owns

- The website MUST publish one versioned package containing the schema, reference template, prose rules, link and asset checks, and the actual page preview renderer. Both producer and website MUST invoke its check. A repo may add product-specific factual checks. It MUST NOT keep a separate copy of the common phrase list or implement its own interpretation of the frontmatter.
- A thin shared workflow MUST be pinned to a full commit. It resolves the site's promoted rules version once per run and verifies the package digest. The local preview and CI MUST accept the same immutable version and report it. The site checks out a PR candidate as content with read-only permissions and no publish credentials. The report MUST name the file, line or field, rule, expected fix, and rules version. The preview MUST render the candidate with the shared layout, footer, navigation, local assets and working links.
- Each enrolled product MUST run a required check on every PR. Docs edits run validation and produce a preview artifact. A PR that changes public behavior MUST include affected docs or a reviewed reason that existing instructions still apply. Its AGENTS.md and review checklist link to the current handbook. A reviewer checks command accuracy, reader intent and visible success, which a prose linter cannot establish.
- For a site standards change, the site MUST exercise the candidate rules against the last published snapshots of all enrolled products and positive/negative fixtures. It MUST publish a per-product compatibility report. For a breaking change, introduce the rule as advisory, migrate affected products in normal releases, then enforce it. Until compatible, keep the old enforced version. Before publishing product content, the site MUST validate it against the rules then in force and retain diagnostics on failure, even if the product PR passed under older rules.
- A website-owned integration check MUST cover route and anchor preservation, search indexing, sidebar, footer/privacy, source links and the inventory of imported routes. Preserve existing product-specific rendered assertions during migration, including Updex install command order and release history. The offline site gate MUST use immutable local test inputs, including failure examples. Production must validate the actual release content too.

## Updex dependencies outside the product section

| Rendered content | Accountable repository | Version rule |
| --- | --- | --- |
| Updex guide, tools card, and a link labeled as the current release on the docs landing page | Updex owns product facts. The website renders these locations. | Use the selected release tag and exact commit from the same manifest. |
| The docs landing page's lifecycle command and its CLI reference, plus the 30 extension guides that declare an Updex dependency, including the catalog index and management guide | Website | Keep each instruction's last verified tag and immutable source citation. Label it as verified against that version. The release sentence, metadata and citation must agree. |
| Historical behavior, asset verification instructions and feature introductions | Repository owning the instruction | Keep the evidence for the version that established the fact. Validate selected-release download examples against the selected release's actual asset names. |

The site's drift report MUST list route, verified tag, selected tag and owner for each lagging dependency. A newer Updex release may publish while independent instructions retain an older verified pin. Invalid citations, an untracked guide, an incorrect current-release label or failed shared factual checks MUST fail validation. Never relabel a verified instruction without checking it. If new behavior invalidates a shared instruction, keep its version boundary visible and file the correction with the site owner.

Use an offline fixture for the next stable Updex release through the actual full-site gate, without editing editorial source between builds. Assert all 11 existing guide anchors, download → checksum → attestation → install → version, immutable history citations, one canonical search entry, correct current and verified labels on shared pages, and a drift entry for every retained older pin. A deliberately wrong citation or missing shared fact must still fail.

## Evidence for release and install claims

A product's released source selects the page revision. Each promised way to install it needs evidence from the channel the reader will use. Keep the prior verified channel version visible until the new artifact is available, and retry on the next discovery cycle. Include accepted channel evidence in the manifest digest so a later channel promotion can update the page without another product release or website PR.

| Product | Page source | Additional evidence for the reader |
| --- | --- | --- |
| Updex | Published stable v2 tag, source SHA and actual release assets for direct download | APT availability requires the package in the published APT index. Image availability requires a shipped image digest and its package version. The release workflow dispatches APT publication separately. |
| Snow Manager (`frostyard/chairlift`) | Stable release tag and commit | Verify the advertised package or shipped image before claiming it is available there. |
| nsl, Intuneme | Stable binary release and matching source SHA | Keep release-sensitive CLI steps on the tagged page with immutable references. Link to the current manuals. Verify the produced machine image or container separately for an image-version claim. |
| Igloo | Published tag and source SHA, including two-part versions | For Flatpak installation, verify successful publication and attestation of the digest and its availability in the user-facing index. |
| Firn | Asset-bearing stable release on the 0.x line and its source SHA | A claim about the installer ISO requires a promoted ISO digest and the Firn package version inside it. The standalone release and the ISO may carry different versions. |
| Frostmail, Frostnotes | Stable published GitHub release and its tagged source SHA | Direct-download claims use assets on that release. For Frostmail, verify the tested Flatpak release-candidate digest promoted to the stable index. For Frostnotes, verify the separately attested Flatpak and its published availability. |
| snosi images | Per-profile production publication record | Verify profile, signature, immutable OCI digest and source SHA for each image. A successful Snow release cannot advance a sibling page without the sibling's own record. |
| snosi system extensions | Signed publication record for the suite and extension, with artifact digest and snosi source commit | Render the individual description from that commit at the existing extension URL. Keep the last verified description for a suite until a matching record is available. The site owns catalog assembly, the shared lifecycle text and its verified Updex references. |

Manuals published from main, including those for nsl and Intuneme, are linked as current manuals. A release-specific step needs an immutable citation in the product page or a versioned manual target. At cutover, follow the deep link to the actual section.

Publication evidence comes from the product's own delivery records. Examples include the [Updex release workflow](https://github.com/frostyard/updex/blob/main/.github/workflows/release.yml), [Igloo Flatpak workflow](https://github.com/frostyard/igloo/blob/main/.github/workflows/flatpak.yml), [Frostmail promotion](https://github.com/frostyard/frostmail/blob/main/.github/workflows/flatpak.yml), [Frostnotes publication](https://github.com/frostyard/frostnotes/blob/main/.github/workflows/flatpak.yml), [image build](https://github.com/frostyard/snosi/blob/main/.github/workflows/build-images.yml) and [installer ISO build](https://github.com/frostyard/snosi/blob/main/.github/workflows/build-installer-iso.yml).

### One extension URL across Debian suites

Keep one canonical page, one catalog entry and one search result per extension. Within that page, show a visible section for each published suite, ordered by Debian release number, with a stable anchor such as `#debian-13` or `#debian-14`. Each section displays only that suite's accepted snosi description and source citation. The catalog entry lists a labeled link to each suite section. Any description excerpt or version displayed in that entry is labeled with its suite and comes from the same accepted record as the corresponding page section. Shared lifecycle instructions keep their existing heading anchors. Namespace new suite-specific subheadings beneath their suite to avoid duplicate IDs.

An accepted publication replaces only the manifest entry for its suite and extension. A missing or invalid first record leaves that suite unlisted in the new rendering; during first cutover, keep the existing guide live until every previously advertised suite has a verified baseline. A later failure retains that suite's previous verified entry. Rollback restores the chosen suite's earlier entry under the same anchors. Other suites can advance independently.

For acceptance, use example Docker descriptions with distinguishable claims for Debian 13 and 14. Start from both baselines, publish new 13 copy while 14's candidate fails, then publish 14 and roll back 13 alone. At each stage check the exact text, label, citation and target of each catalog link against its suite's expected record. Fetch both suite anchors and the legacy step anchors on the same page, and verify one catalog entry and one canonical search result.
