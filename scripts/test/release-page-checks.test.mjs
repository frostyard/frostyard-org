import assert from "node:assert/strict";
import { test } from "node:test";

import { repogenLinkProblems, splitReleasePage } from "../lib/release-page-checks.mjs";
import { textOf } from "../lib/site-files.mjs";

// heading renders the Starlight heading wrapper the built pages use: the h2
// sits inside a div that also holds the anchor link.
function heading(id, title) {
  return `<div class="sl-heading-wrapper level-h2"><h2 id="${id}">${title}</h2>`
    + `<a class="sl-anchor-link" href="#${id}"><span aria-hidden="true" class="sl-anchor-icon"></span>`
    + `<span class="sr-only" data-pagefind-ignore>Section titled “${title}”</span></a></div>`;
}

const route = "/docs/apps/frostnotes";
const release = "The latest release is v0.7.0.";
const body = '<p>Install Frostnotes. <a href="#sources">Sources</a></p>';
const sourcesBoundary = heading("sources", "Sources");
const notes = `<ul><li>${release}</li></ul>`;

// The release sentence occurs only in Sources, where the body check must not see it.
const html = `${body}${sourcesBoundary}${notes}`;

test("one Sources boundary isolates source-only release words from the body", () => {
  const { bodyHtml, sourcesHtml } = splitReleasePage(route, html);
  assert.ok(bodyHtml.startsWith(body));
  assert.ok(textOf(sourcesHtml).includes(release));
  assert.ok(!textOf(bodyHtml).includes(release));
});

const invalidBoundaries = [
  ["missing", "", 0],
  ["changed", '<h2 class="heading" id="sources">Sources</h2>', 0],
  ["duplicate", `${sourcesBoundary}${sourcesBoundary}`, 2],
];
for (const [name, replacement, count] of invalidBoundaries) {
  test(`a ${name} Sources boundary fails with the page and count`, () => {
    assert.throws(() => splitReleasePage(route, html.replace(sourcesBoundary, replacement)), {
      message: `/docs/apps/frostnotes must render exactly one Sources boundary (<h2 id="sources"); found ${count}.`,
    });
  });
}

const guideHref = "https://frostyard.github.io/repogen/";
const readmeHref = "https://github.com/frostyard/repogen/blob/c3c9f63c0f9b04106cfdb84318f5ec935566ab89/README.md";
const guide = `<a href="${guideHref}">Repogen user guide</a>`;
const pinned = `<a href="${readmeHref}">README.md</a>`;
const repositories = `${heading("package-repositories", "Package repositories")}<p>${guide}</p>`;
const emptyRepositories = heading("package-repositories", "Package repositories");
const sources = `${heading("sources", "Sources")}<ul><li>${pinned}</li></ul>`;
const emptySources = heading("sources", "Sources");
const sibling = heading("related", "Related");

// A realistic decoy: the built page closes the Sources list, then renders the
// footer pagination links, then the privacy line.
const paginationDecoy = '<footer class="sl-flex"><div class="meta sl-flex"></div>'
  + `<div class="pagination-links print:hidden"><a href="${readmeHref}" rel="prev">Previous`
  + '<br><span class="link-title">Repogen README</span></a></div></footer>';
const laterListDecoy = `<ul class="recent-updates"><li><a href="${readmeHref}">README.md</a></li></ul>`;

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

test("a Package repositories section after Sources is not the guide's place", () => {
  const html = `${sources}${repositories}`;
  assert.ok(html.includes(guide));
  assert.deepEqual(repogenLinkProblems(html), ['/docs must render the "package-repositories" section.']);
});

test("a guide href with a wrong suffix is rejected, though the prefix matches", () => {
  const wrongGuide = '<a href="https://frostyard.github.io/repogen/guide/">Repogen user guide</a>';
  const html = `${repositories.replace(guide, wrongGuide)}${sources}`;
  assert.ok(html.includes("https://frostyard.github.io/repogen/"));
  assert.deepEqual(repogenLinkProblems(html), ["/docs must link the Repogen guide from the Package repositories section."]);
});

test("a data-href decoy is not the guide anchor", () => {
  const decoy = `<a data-href="${guideHref}">Repogen user guide</a>`;
  const html = `${repositories.replace(guide, decoy)}${sources}`;
  assert.ok(html.includes(guideHref));
  assert.deepEqual(repogenLinkProblems(html), ["/docs must link the Repogen guide from the Package repositories section."]);
});

test("the pinned Repogen README must be in Sources", () => {
  for (const [name, html, problem] of [
    ["missing", `${repositories}${heading("sources", "Sources")}<ul></ul>`, "Sources must cite the pinned Repogen README."],
    ["wrong pin", `${repositories}${sources.replace("c3c9f63c0f9b04106cfdb84318f5ec935566ab89", "0000000000000000000000000000000000000000")}`, "Sources must cite the pinned Repogen README."],
    ["body only", `${repositories}${pinned}${emptySources}`, "Sources must cite the pinned Repogen README."],
    ["following sibling", `${repositories}${emptySources}<ul></ul>${sibling}${pinned}`, "Sources must cite the pinned Repogen README."],
    ["data-href decoy", `${repositories}${heading("sources", "Sources")}<ul><li><a data-href="${readmeHref}">README.md</a></li></ul>`, "Sources must cite the pinned Repogen README."],
  ]) {
    test(`a ${name} Repogen README pin is rejected`, () => {
      assert.deepEqual(repogenLinkProblems(html), [`/docs ${problem}`]);
    });
  }
});

test("a matching README moved after the Sources list into pagination is rejected", () => {
  const html = `${repositories}${heading("sources", "Sources")}<ul><li>Website catalog snapshot.</li></ul>`
    + `</div>${paginationDecoy}<p class="site-privacy"><a href="/privacy">Privacy</a></p>`;
  assert.ok(html.includes(readmeHref));
  assert.deepEqual(repogenLinkProblems(html), ["/docs Sources must cite the pinned Repogen README."]);
});

test("a matching README in a later list after the Sources list is rejected", () => {
  const html = `${repositories}${heading("sources", "Sources")}<ul><li>Website catalog snapshot.</li></ul>`
    + `</div>${laterListDecoy}`;
  assert.ok(html.includes(readmeHref));
  assert.deepEqual(repogenLinkProblems(html), ["/docs Sources must cite the pinned Repogen README."]);
});

test("a list in a later section is not the Sources list", () => {
  const html = `${repositories}${heading("sources", "Sources")}${heading("related", "Related")}<ul><li>${pinned}</li></ul>`;
  assert.ok(html.includes(readmeHref));
  assert.ok(!html.includes(`${heading("sources", "Sources")}<ul`));
  assert.deepEqual(repogenLinkProblems(html), ["/docs Sources must cite the pinned Repogen README."]);
});

test("a footer or nav list after a closed Sources block is not the Sources list", () => {
  const html = `${repositories}${heading("sources", "Sources")}<p>The list is still being written.</p></article>`
    + `<footer class="sl-flex"><nav><ul class="footer-links"><li>${pinned}</li></ul></nav></footer>`;
  assert.ok(html.includes(readmeHref));
  assert.deepEqual(repogenLinkProblems(html), ["/docs Sources must cite the pinned Repogen README."]);
});

test("Sources prose that names pagination does not cut the list", () => {
  const html = `${repositories}${heading("sources", "Sources")}<ul><li>Docs pagination notes.</li><li>${pinned}</li></ul>`;
  assert.deepEqual(repogenLinkProblems(html), []);
});

test("both Repogen failures are reported on one fixture", () => {
  const html = `${emptyRepositories}${heading("sources", "Sources")}<ul><li>Website catalog snapshot.</li></ul>`
    + `</div>${paginationDecoy}`;
  assert.deepEqual(repogenLinkProblems(html), [
    "/docs must link the Repogen guide from the Package repositories section.",
    "/docs Sources must cite the pinned Repogen README.",
  ]);
});

test("a missing Package repositories section is reported", () => {
  assert.deepEqual(repogenLinkProblems(`${heading("sources", "Sources")}<ul><li>${pinned}</li></ul>`), ['/docs must render the "package-repositories" section.']);
});

test("repogenLinkProblems keeps the Sources boundary throw of splitReleasePage", () => {
  assert.throws(() => repogenLinkProblems(repositories), {
    message: "/docs must render exactly one Sources boundary (<h2 id=\"sources\"); found 0.",
  });
});
