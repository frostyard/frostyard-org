# Check product pages

Run the producer check against an exact commit and an assigned URL prefix.
Use the same frostyard-org commit as the producer's reusable workflow. That
commit carries the promoted rules version and digest in
`packages/product-pages/promoted-rules.json`.

## Preview locally

In the trusted site checkout, install the pinned Node and run `npm ci`. Check
out the product's candidate commit in a separate Git directory, then run:

```sh
node packages/product-pages/cli.mjs preview \
  --site "$WORKFLOW_SHA" --candidate /path/to/product \
  --repo frostyard/example --commit "$PRODUCT_SHA" --prefix /example/
```

Use `check` for validation without a build. A successful preview prints the
path to its static site. Serve that directory as a web root to follow routes
and links, or share the directory as an archive. The normal temporary
directory is used unless `--output` names an existing staging parent.

The command prints the rules version, digest, site commit and number of
files checked under `website/`. A diagnostic
gives the path, line or field, rule and fix. Exit codes are 0 for success, 1
for validation errors or a compatibility hold, and 2 for setup or input
errors. The check uses Git objects at the specified product commit. Commit
your edits on the candidate branch before previewing them.

## Call the check from a product repository

Use a read-only caller on `pull_request` and `merge_group`. Replace the
placeholder below with the full reviewed SHA in frostyard-org and set the
assigned prefix.

```yaml
on:
  pull_request:
  merge_group:

permissions:
  contents: read

jobs:
  product-pages:
    uses: frostyard/frostyard-org/.github/workflows/product-page-check.yml@<full-site-commit-sha>
    with:
      prefix: /example/
```

The check uses GitHub's event commit. For a pull request that is the test
merge commit. For a merge queue it is the proposed queue commit. Successful
runs attach the static `product-page-preview` to the workflow run for seven
days. Fix any diagnostics in the product branch and rerun the check. On a
site PR, the separate fixture workflow exercises the same reusable check
with a valid guide and a guide that must be rejected.

## Review a rules promotion

The rules identity is the site commit, package version and SHA-256 package
digest. Calculate the candidate identity with
`node packages/product-pages/cli.mjs identity` on the clean candidate site
commit. The digest is SHA-256 of a JSON array of lowercase SHA-256 file
digests in this order:

1. `frontmatter.schema.json`, `template.md`, `docs/agents/skills/docs-voice.md`,
   and `scripts/prose-rules.json`.
2. `content.mjs`, `index.mjs`, `markdown.mjs`, `preview.mjs`,
   `preview-config.mjs`, `prose.mjs`, `rules.mjs`, and `validate.mjs`.
3. The product-pages `package.json` and site `package-lock.json`.

Paths without a directory in the list refer to `packages/product-pages/`.
The exact site commit also pins the renderer's site shell and Node config.
The rules pin is outside its digest. The command checks the pinned identity
and verifies the checkout's runtime paths before loading the renderer.

In a reviewed compatibility request, set `retained` and `candidate` to
the two complete identities. Set `registrations` to the enrolled product
records and `latest` to the trusted release metadata keyed by repository.
Each release entry supplies `commit`, `release`, `sources`, and
`contentDigest`. The matching snapshot store uses the release discovery
snapshot format. Set `fixtures` to positive and negative cases with producer
`inputs` and, for each expected failure, an `expectedDiagnostic` containing
the path, location and rule.

```sh
node packages/product-pages/cli.mjs compatibility \
  --request /path/to/compatibility.json --snapshots /path/to/snapshots
```

Keep the report with the promotion review. It lists the outcome for each
product and fixture, their totals, and both the candidate and selected identities.
Missing or changed snapshots and validation or rendering failures hold the
retained identity. Fix an affected product in its normal release process and
rerun the gate with its new published snapshot. When the gate passes, the
site owner can review the new pin and update the caller SHA. Continue to use
the recorded site commit and rules identity to replay earlier releases. The
production allowlist has no enabled products in this step.
