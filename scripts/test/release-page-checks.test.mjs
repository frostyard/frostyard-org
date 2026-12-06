import assert from "node:assert/strict";
import { test } from "node:test";

import { clixUpgradeProblems, repogenLinkProblems, splitReleasePage } from "../lib/release-page-checks.mjs";
import { textOf } from "../lib/site-files.mjs";

const route = "/docs/apps/frostnotes";
const release = "The latest release is v0.7.0.";
const body = '<p>Install Frostnotes. <a href="#sources">Sources</a></p>';
const heading = '<h2 id="sources">Sources</h2>';
const notes = `<ul><li>${release}</li></ul>`;

// The release sentence occurs only in Sources, where the body check must not see it.
const html = `${body}${heading}${notes}`;

test("one Sources boundary isolates source-only release words from the body", () => {
  const { bodyHtml, sourcesHtml } = splitReleasePage(route, html);
  assert.equal(bodyHtml, body);
  assert.ok(textOf(sourcesHtml).includes(release));
  assert.ok(!textOf(bodyHtml).includes(release));
});

const invalidBoundaries = [
  ["missing", "", 0],
  ["changed", '<h2 class="heading" id="sources">Sources</h2>', 0],
  ["duplicate", `${heading}${heading}`, 2],
];
for (const [name, replacement, count] of invalidBoundaries) {
  test(`a ${name} Sources boundary fails with the page and count`, () => {
    assert.throws(() => splitReleasePage(route, html.replace(heading, replacement)), {
      message: `/docs/apps/frostnotes must render exactly one Sources boundary (<h2 id="sources"); found ${count}.`,
    });
  });
}

const guide = '<a href="https://frostyard.github.io/repogen/">Repogen user guide</a>';
const pinned = '<a href="https://github.com/frostyard/repogen/blob/c3c9f63c0f9b04106cfdb84318f5ec935566ab89/README.md">README.md</a>';
const repositories = `<h2 id="package-repositories">Package repositories</h2><p>${guide}</p>`;
const sources = `<h2 id="sources">Sources</h2><ul><li>${pinned}</li></ul>`;
const emptyRepositories = '<h2 id="package-repositories">Package repositories</h2>';
const emptySources = '<h2 id="sources">Sources</h2>';
const sibling = '<h2 id="related">Related</h2>';

test("the Repogen guide and its pinned README are accepted in their places", () => {
  assert.deepEqual(repogenLinkProblems(`${repositories}${sources}`), []);
});

test("a guide in the following sibling section before Sources is rejected, though it is on the page", () => {
  const html = `${emptyRepositories}${sibling}${guide}${sources}`;
  assert.ok(html.includes(guide));
  assert.ok(html.includes('<h2 id="package-repositories"'));
  assert.ok(html.includes('<h2 id="related"'));
  assert.ok(html.includes('<h2 id="sources"'));
  assert.deepEqual(repogenLinkProblems(html), ["/docs must link the Repogen guide from the Package repositories section."]);
});

test("a data-href decoy is not the guide anchor", () => {
  const decoy = '<a data-href="https://frostyard.github.io/repogen/">Repogen user guide</a>';
  const html = `${repositories.replace(guide, decoy)}${sources}`;
  assert.ok(html.includes("https://frostyard.github.io/repogen/"));
  assert.deepEqual(repogenLinkProblems(html), ["/docs must link the Repogen guide from the Package repositories section."]);
});

test("the pinned Repogen README must be in Sources", () => {
  for (const [name, html, problem] of [
    ["missing", `${repositories}${sources.replace(pinned, "")}`, "Sources must cite the pinned Repogen README."],
    ["wrong pin", `${repositories}${sources.replace("c3c9f63c0f9b04106cfdb84318f5ec935566ab89", "0000000000000000000000000000000000000000")}`, "Sources must cite the pinned Repogen README."],
    ["body only", `${repositories}${pinned}<h2 id="sources">Sources</h2>`, "Sources must cite the pinned Repogen README."],
    ["following sibling", `${repositories}${emptySources}${sibling}${pinned}`, "Sources must cite the pinned Repogen README."],
    ["data-href decoy", `${repositories}${sources.replace(pinned, '<a data-href="https://github.com/frostyard/repogen/blob/c3c9f63c0f9b04106cfdb84318f5ec935566ab89/README.md">README.md</a>')}`, "Sources must cite the pinned Repogen README."],
  ]) {
    test(`a ${name} Repogen README pin is rejected`, () => {
      assert.deepEqual(repogenLinkProblems(html), [`/docs ${problem}`]);
    });
  }
});

test("a missing Package repositories section is reported", () => {
  assert.deepEqual(repogenLinkProblems(`<h2 id="sources">Sources</h2>${pinned}`), ['/docs must render the "package-repositories" section.']);
});

// frostyard-org#193: the clix upgrade checks belong to the body of the
// upgrade h2, ending at its next h2 or Sources, and the body must not carry
// a second stale clix install command block beside the correct one. The
// fixtures mirror the built page: the command block is the copy button's
// data-code, \u007f is the terminal's command separator.
const clixCommand = `<button data-code="go get github.com/frostyard/clix@v0.5.2\u007fgo list -m github.com/frostyard/clix">Copy</button>`;
const clixStaleCommand = `<button data-code="go get github.com/frostyard/clix@v0.5.1\u007fgo list -m github.com/frostyard/clix">Copy</button>`;
const clixList = "<p>Check that <code>go list</code> shows <code>github.com/frostyard/clix v0.5.2</code>. If your module already uses clix, the same command updates the dependency.</p>";
const clixApi = '<a href="https://pkg.go.dev/github.com/frostyard/clix@v0.5.2">Go package reference</a>';
const clixHistory = "<p>The latest release is v0.5.2. It updates dependencies and CI. v0.5.1 fixed how the baseline tools encode the canonical corrections data to match JavaScript's JSON.stringify.</p>";
const clixUpgrade = `<h2 id="add-or-upgrade-the-go-module">Add or upgrade the Go module</h2><p>Use Go 1.27.4 or later.</p>${clixCommand}${clixList}<p>${clixApi}</p>`;
const clixSources = '<h2 id="sources">Sources</h2><ul><li><a href="https://github.com/frostyard/clix/releases/tag/v0.5.2">clix v0.5.2 release</a></li></ul>';
const clixPage = `${clixHistory}${clixUpgrade}${clixSources}`;

test("the current clix page passes, v0.5.1 history prose included", () => {
  assert.ok(clixPage.includes("v0.5.1"));
  assert.deepEqual(clixUpgradeProblems(clixPage), []);
});

test("the correct commands under a later sibling h2 before Sources are rejected", () => {
  const html = `${clixHistory}<h2 id="add-or-upgrade-the-go-module">Add or upgrade the Go module</h2><p>Use Go 1.27.4 or later.</p><h2 id="see-also">See also</h2>${clixCommand}${clixList}<p>${clixApi}</p>${clixSources}`;
  assert.ok(html.includes("go get github.com/frostyard/clix@v0.5.2"));
  assert.deepEqual(clixUpgradeProblems(html), [
    "/docs/tools/clix must give exactly the v0.5.2 module install and upgrade commands.",
    "/docs/tools/clix must state exactly the go list module version v0.5.2.",
    "/docs/tools/clix must link exactly the v0.5.2 API reference from the upgrade section.",
  ]);
});

test("a stale second clix install block beside the valid one is rejected", () => {
  const html = `${clixHistory}<h2 id="add-or-upgrade-the-go-module">Add or upgrade the Go module</h2><p>Use Go 1.27.4 or later.</p>${clixCommand}${clixStaleCommand}${clixList}<p>${clixApi}</p>${clixSources}`;
  assert.deepEqual(clixUpgradeProblems(html), [
    "/docs/tools/clix must render exactly 1 clix module install command on the page, the v0.5.2 go get; found go get github.com/frostyard/clix@v0.5.2 | go get github.com/frostyard/clix@v0.5.1.",
  ]);
});

test("a stale clix install block in a later body section is rejected", () => {
  const html = `${clixPage.replace(clixSources, `<h2 id="notes">Notes</h2>${clixStaleCommand}${clixSources}`)}`;
  assert.deepEqual(clixUpgradeProblems(html), [
    "/docs/tools/clix must render exactly 1 clix module install command on the page, the v0.5.2 go get; found go get github.com/frostyard/clix@v0.5.2 | go get github.com/frostyard/clix@v0.5.1.",
  ]);
});

test("only a stale clix install block is rejected", () => {
  const html = clixPage.replace(clixCommand, clixStaleCommand);
  assert.deepEqual(clixUpgradeProblems(html), [
    "/docs/tools/clix must give exactly the v0.5.2 module install and upgrade commands.",
    "/docs/tools/clix must render exactly 1 clix module install command on the page, the v0.5.2 go get; found go get github.com/frostyard/clix@v0.5.1.",
  ]);
});

test("a missing upgrade section is reported", () => {
  assert.deepEqual(clixUpgradeProblems(`${clixHistory}${clixSources}`), [
    '/docs/tools/clix must render the "add-or-upgrade-the-go-module" section before Sources.',
  ]);
});

// frostyard-org#193 round 2: a stale clix install command must not slip
// through as a second rendered command behind a flag, go install, a clix
// subpath, repeated whitespace, a second command in one block, or a block
// after Sources.
const clixBypasses = [
  ["a go get -u flag", `<button data-code="go get -u github.com/frostyard/clix@v0.5.1">Copy</button>`],
  ["go install", `<button data-code="go install github.com/frostyard/clix@v0.5.1">Copy</button>`],
  ["a clix subpath", `<button data-code="go get github.com/frostyard/clix/cmd/clix@v0.5.1">Copy</button>`],
  ["repeated whitespace", `<button data-code="go   get   github.com/frostyard/clix@v0.5.1">Copy</button>`],
  ["two installs in one block", `<button data-code="go get github.com/frostyard/clix@v0.5.2\u007fgo get github.com/frostyard/clix@v0.5.1">Copy</button>`],
];
for (const [name, block] of clixBypasses) {
  test(`a stale clix install hidden by ${name} is rejected`, () => {
    const html = `${clixPage.replace(clixSources, `<h2 id="notes">Notes</h2>${block}${clixSources}`)}`;
    assert.ok(clixUpgradeProblems(html).some(problem => problem.includes("exactly 1 clix module install command on the page")));
  });
}

test("a stale clix install block after Sources is rejected", () => {
  const html = `${clixPage}<h2 id="archive">Archive</h2>${clixStaleCommand}`;
  assert.deepEqual(clixUpgradeProblems(html), [
    "/docs/tools/clix must render exactly 1 clix module install command on the page, the v0.5.2 go get; found go get github.com/frostyard/clix@v0.5.2 | go get github.com/frostyard/clix@v0.5.1.",
  ]);
});

test("non-install clix commands, unrelated packages and commented installs stay legal", () => {
  const extra = `<h2 id="notes">Notes</h2><button data-code="go list -m github.com/frostyard/clix">Copy</button><button data-code="go get github.com/frostyard/std@v1.2.3">Copy</button><button data-code="# go get github.com/frostyard/clix@v0.5.1">Copy</button>`;
  assert.deepEqual(clixUpgradeProblems(`${clixHistory}${clixUpgrade}${extra}${clixSources}`), []);
});
