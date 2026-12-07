import assert from "node:assert/strict";
import { test } from "node:test";

import { assertCurrentUpdexRelease, repogenLinkProblems, splitReleasePage } from "../lib/release-page-checks.mjs";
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


test("a current release label requires a selected Updex release", () => {
  assert.throws(
    () => assertCurrentUpdexRelease("/docs/sysexts", "<p>Current Updex release v2.4.1.</p>", null),
    { message: "/docs/sysexts must render no current Updex release label." },
  );
});
