import { createHash } from "node:crypto";
import { access, readFile, readdir } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { checkPrivacyPage, checkPublicBugReports, checkStatsPage } from "./lib/problem-page-checks.mjs";
import { htmlFiles, pageName, textOf } from "./lib/site-files.mjs";
import { assertReleaseSentence, readFollows } from "./lib/release-drift.mjs";
import { assertCurrentUpdexRelease, hasAnchorHref, repogenLinkProblems, sectionHtml, splitReleasePage } from "./lib/release-page-checks.mjs";
import { checkExtensionSources } from "./lib/extension-sources.mjs";
import { readReleasedProduct, UPDEX } from "./lib/released-product.mjs";
import { checkSnowDesktopControls } from "./lib/snow-desktop-checks.mjs";
import { assertVerifiedUpdexPin, readUpdexPins, updexGuide } from "./lib/updex-pins.mjs";

const args = process.argv.slice(2);
const modes = ["--assembled-dir", "--extension-sources-dir"];
if (args.length && (args.length !== 2 || !modes.includes(args[0]))) {
  throw new Error("Usage: check-site.mjs [--assembled-dir PATH | --extension-sources-dir PATH]");
}
const sourceRoot = new URL("../", import.meta.url);
const buildRoot = args.length ? pathToFileURL(resolve(args[1]) + sep) : sourceRoot;
const sourcesOnly = args[0] === "--extension-sources-dir";
const assembled = args.length && !sourcesOnly ? await readReleasedProduct(buildRoot) : null;
const selectedUpdex = assembled?.repo === UPDEX ? assembled : null;
const importedRoutes = assembled?.routes.map(route => route.slice(0, -1)) ?? [];
const activeUpdexRoute = selectedUpdex ? importedRoutes[0] : updexGuide;

// Astro 7 with the Cloudflare adapter writes the static site to dist/client.
// --extension-sources-dir points straight at a directory of route pages.
const dist = sourcesOnly ? buildRoot : new URL("dist/client/", buildRoot);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

assert(escapeHtml("<b>&") === "&lt;b&gt;&amp;", "The HTML escape helper must escape markup and ampersands.");

function snapshotVersionMarkup(version) {
  return version
    ? `>${escapeHtml(version)}</code>`
    : ">No version listed</dd>";
}

assert(snapshotVersionMarkup(null) === ">No version listed</dd>", "The null snapshot version must use the plain-text fallback.");
assert(snapshotVersionMarkup("") === ">No version listed</dd>", "The empty snapshot version must use the plain-text fallback.");
assert(snapshotVersionMarkup("1&2") === ">1&amp;2</code>", "The snapshot version markup must escape HTML.");

function routeFile(pathname) {
  if (pathname === "/") return new URL("index.html", dist);
  return new URL(`${pathname.replace(/^\/|\/$/g, "")}/index.html`, dist);
}

async function readRoute(pathname) {
  return readFile(routeFile(pathname), "utf8");
}

// --extension-sources-dir runs only the extension Sources check, against a
// directory of route pages, so that wiring is testable without a full build.
if (sourcesOnly) {
  await checkExtensionSources({ readRoute });
  process.exit(0);
}

// Read an app guide's follows metadata and assert that it names the guide's own repository at the expected tag.
async function readGuideFollows(app, tag) {
  const source = await readFile(new URL(`src/content/docs/docs/apps/${app}.md`, buildRoot), "utf8");
  const follows = readFollows(source);
  assert(follows?.repo === `frostyard/${app}` && follows.tag === tag, `/docs/apps/${app} follows metadata must name frostyard/${app} at ${tag}.`);
  return follows;
}

// Each id names a section heading that the page must render.
function assertSections(route, html, ids) {
  for (const id of ids) {
    assert(html.includes(`id="${id}"`), `${route} must render the "${id}" section.`);
  }
}

// Each source is a path in a pinned tree: blobBase is the
// "https://github.com/<owner>/<repo>/blob/<commit>" URL, with no final slash.
function assertCites(route, html, blobBase, sources, label = "") {
  for (const source of sources) {
    assert(html.includes(`${blobBase}/${source}`), `${route} must cite ${label}${source}.`);
  }
}

// Require exactly one standalone anchor for this href. A data-href attribute or
// the URL as plain text does not match, and a second copy is a failure.
function assertOneAnchor(html, href, label) {
  const escaped = href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const found = html.match(new RegExp(String.raw`<a\b[^>]*\shref="${escaped}"(?=[\s>])`, "g"))?.length ?? 0;
  assert(found === 1, `${label} must carry exactly 1 anchor to ${href}; found ${found}.`);
}

const docsRoutes = [
  "/docs",
  "/docs/images/snow",
  "/docs/images/snowfield",
  "/docs/images/sundog",
  "/docs/images/floe",
  "/docs/images/base",
  "/docs/images/install-update",
  "/docs/sysexts",
  "/docs/sysexts/dev",
  "/docs/sysexts/docker",
  "/docs/sysexts/incus",
  "/docs/sysexts/k3s",
  "/docs/sysexts/nix",
  "/docs/sysexts/tailscale",
  "/docs/sysexts/vscode",
  "/docs/sysexts/manage",
  "/docs/tools/apt-repository",
  "/docs/get-software",
  "/docs/sysexts/1password",
  "/docs/sysexts/1password-cli",
  "/docs/sysexts/bitwarden",
  "/docs/sysexts/chatgpt",
  "/docs/sysexts/claude-desktop",
  "/docs/sysexts/code-server",
  "/docs/sysexts/coder",
  "/docs/sysexts/debdev",
  "/docs/sysexts/edge",
  "/docs/sysexts/gitdesktop",
  "/docs/sysexts/github-copilot",
  "/docs/sysexts/himmelblau",
  "/docs/sysexts/lemonade",
  "/docs/sysexts/localsend",
  "/docs/sysexts/lodge",
  "/docs/sysexts/maild",
  "/docs/sysexts/moonlight",
  "/docs/sysexts/notesd",
  "/docs/sysexts/obsidian",
  "/docs/sysexts/paseo",
  "/docs/sysexts/podman",
  "/docs/sysexts/porterd",
  "/docs/sysexts/sunshine",
  "/docs/sysexts/voxtype",
  "/docs/tools/updex",
  "/docs/apps/frostmail",
  "/docs/apps/frostnotes",
  "/docs/apps/lodge",
  "/docs/apps/porter",
  "/docs/apps/frostmarks",
  "/docs/tools/clix",
  "/docs/tools/std",
  "/docs/tools/nsl",
  "/docs/tools/igloo",
  "/docs/tools/chairlift",
  "/docs/tools/intuneme",
  "/docs/tools/firn",
];

const checkedDocsRoutes = [...docsRoutes, ...importedRoutes];
const checkedVerifiedPins = new Set();
const currentUpdexLabels = new Set();

function checkCurrentUpdex(route, html, selected) {
  assertCurrentUpdexRelease(route, html, selected);
  if (selected) currentUpdexLabels.add(route);
}

function checkVerifiedUpdex(html, pin) {
  assertVerifiedUpdexPin(html, pin);
  checkedVerifiedPins.add(pin.route);
}

let files;
try {
  files = await htmlFiles(dist);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  files = [];
}
if (files.length === 0) {
  throw new Error("check-site: no built HTML pages in dist/client. Run npm run build:check first.");
}

const pins = await readUpdexPins(fileURLToPath(buildRoot));

await Promise.all(["install", "sundog"].map(route => access(routeFile(`/${route}`))));
for (const route of importedRoutes) {
  assert(!docsRoutes.includes(route), `Imported route ${route} overlaps the local docs inventory.`);
  await access(routeFile(route)).catch(error => {
    if (error.code !== "ENOENT") throw error;
    throw new Error(`Imported route ${route} is missing from the built site.`);
  });
}
await Promise.all(docsRoutes.map(route => access(routeFile(route))));
try {
  await access(routeFile("/projects"));
  throw new Error("The removed /projects route is still present.");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

for (const file of files) {
  const html = await readFile(file, "utf8");
  const page = pageName(dist, file);
  assert(!/^\/authoring-fixture(?:\/|$)/.test(page), "Ordinary site output must exclude the product pages fixture.");
  assert((html.match(/<h1(?:\s|>)/g) || []).length === 1, `${page} must contain exactly one h1.`);
  assert(!html.includes("frostyard/millhouse"), `${page} still links to Millhouse.`);
  // The superseded lifecycle date must not come back in page prose. The catalog
  // snapshot and catalog cards show the snapshot's own date, which is today's
  // date on a fresh sync, so their time elements are not prose.
  const body = html
    .split('<h2 id="sources"')[0]
    .replace(/<time\b[^>]*>[\s\S]*?<\/time>/g, " ");
  assert(!body.includes("2026-10-28"), `${page} contains the superseded lifecycle date.`);
  // The native A/B and nbc end of support (September 30, 2026) has passed, so no
  // page carries the lifecycle notice any more.
  assert(!html.includes('id="native-eol"'), `${page} must not render the past native A/B and nbc lifecycle notice.`);

  for (const match of html.matchAll(/<a\b[^>]*\shref="(\/[^"#?]*)(?:[#?][^"]*)?"/g)) {
    const href = match[1];
    try {
      await access(routeFile(href));
    } catch {
      // A link may also name a file that Astro copied from public/, such as
      // the problem report schema. It must still exist in the build.
      await access(new URL(`.${href}`, dist)).catch(() => {
        throw new Error(`${page} links to missing internal route ${href}.`);
      });
    }
  }
}

const home = await readRoute("/");
assert((home.match(/class="image-card(?:\s[^"]*)?"/g) || []).length === 4, "Home must render exactly four product cards.");
for (const route of ["/base", "/snow", "/snowfield", "/sundog", "/floe"]) {
  assert(home.includes(`href="${route}"`), `Home must render a link to ${route}.`);
}
assert(home.includes("Four bootc products"), "Home must identify the four bootc products.");
assert(home.includes("bootc only"), "Home must identify Sundog as bootc-only.");
assert(home.includes("Base feeds Floe, Snow, and Sundog"), "Home composition alternative must name all direct products.");
const mobileNav = [...home.matchAll(/<details\b[^>]*>/g)].some((tag) => {
  const classAttribute = tag[0].match(/\bclass="([^"]*)"/);
  return classAttribute?.[1].split(/\s+/).includes("mobile-nav");
});
assert(mobileNav, "Shared navigation must include a details element with the mobile-nav class.");
assert(home.includes('href="/docs/"'), "Shared navigation must link to the documentation.");
assert(!home.includes("live catalog"), "Home must describe the catalog as a checked snapshot.");

const install = await readRoute("/install");
for (const href of [
  "https://repository.frostyard.org/isos/native/v1/snosi-installer-latest-x86-64.iso",
  "https://repository.frostyard.org/isos/native/v1/SHA256SUMS",
  "https://repository.frostyard.org/isos/native/v1/SHA256SUMS.gpg",
  "https://github.com/frostyard/snosi/blob/main/docs/installing.md",
  "https://frostyard.github.io/lab/",
]) {
  assert(install.includes(`href="${href}"`), `/install must link to ${href}.`);
}

const tools = await readRoute("/tools");
assert(tools.includes("sudo updex features enable &lt;feature&gt; --now"), "Tools must show the Updex enable command.");
checkCurrentUpdex("/tools", tools, selectedUpdex);
if (selectedUpdex) {
  assert([...tools.matchAll(/<p(?:\s[^>]*)?>([^<]*)<\/p>/g)].some(([, text]) => text === escapeHtml(selectedUpdex.description)),
    "/tools must show the selected Updex guide's description.");
}

const redirects = await readFile(new URL("_redirects", dist), "utf8");
assert(/^\/cayo\s+\/floe\s+301$/m.test(redirects), "/cayo must remain a permanent redirect to /floe.");

// frostread is retired (lodge#80, porter#51): its 2 guides are gone, their
// routes send the reader on, and no docs page links them.
assert(/^\/docs\/apps\/frostread\/?\s+\/docs\/apps\/lodge\/\s+301$/m.test(redirects), "/docs/apps/frostread must redirect permanently to /docs/apps/lodge/.");
assert(/^\/docs\/sysexts\/readd\/?\s+\/docs\/sysexts\/manage\/\s+301$/m.test(redirects), "/docs/sysexts/readd must redirect permanently to /docs/sysexts/manage/.");

// Google's OAuth branding check for Frostmail fetches the home page and the
// privacy policy at the URLs entered in Google Auth Platform. Both must answer
// 200 without a trailing slash, and every page must link the policy.
assert(/^\/privacy\s+\/privacy\/\s+200$/m.test(redirects), "_redirects must serve /privacy/ at /privacy with status 200 (the Frostmail Google branding URL).");
assert(/^\/frostmail\s+\/frostmail\/\s+200$/m.test(redirects), "_redirects must serve /frostmail/ at /frostmail with status 200.");
for (const file of await htmlFiles(dist)) {
  const html = await readFile(file, "utf8");
  if (!html.includes("<footer")) continue;
  assert(html.includes('href="/privacy"'), `${pageName(dist, file)} must link the privacy policy at /privacy in its footer.`);
}
const sitePrivacy = await readRoute("/privacy");
// textOf puts a space where a tag was; a link before a comma or a full stop
// must not change the sentence.
const sitePrivacyText = textOf(sitePrivacy).replace(/ ([.,])/g, "$1");
assert(sitePrivacyText.includes("Frostmail's use and transfer to any other app of information received from Google APIs will adhere to the Google API Services User Data Policy, including the Limited Use requirements."), "/privacy must carry Google's Limited Use statement for Frostmail word for word.");
assert(sitePrivacy.includes('href="https://developers.google.com/terms/api-services-user-data-policy"'), "/privacy must link the Google API Services User Data Policy.");
for (const scope of ["https://mail.google.com/", "https://www.googleapis.com/auth/carddav", "https://www.googleapis.com/auth/calendar", "https://www.googleapis.com/auth/tasks"]) {
  assert(new RegExp(`<code[^>]*>${scope.replace(/[.\/]/g, "\\$&")}</code>`).test(sitePrivacy), `/privacy must name the Google scope ${scope} that Frostmail v0.7.0 requests.`);
}
assert(sitePrivacyText.includes("FROSTMAIL_SECRETS=file") && sitePrivacyText.includes("not encrypted"), "/privacy must say that FROSTMAIL_SECRETS=file keeps the secrets in a file that is not encrypted.");
assert(sitePrivacy.includes('href="mailto:privacy@frostyard.org"'), "/privacy must link the privacy contact.");
// Cross-review of frostyard-org#113: the delete steps must cover every
// install and its keyring namespace, account removal must not promise to
// remove everything, and the 0600 mode holds on Unix only.
for (const step of ["Quit Frostmail, and keep it closed until you finish", "Then stop maild,", "flatpak kill org.frostyard.Frostmail", "systemctl --user disable --now maild.service", "mailctl shutdown", "maild -autostart off", "secret-tool clear application org.frostyard.Frostmail", "secret-tool clear application frostmail", "/var/lib/frostmail", "/var/cache/frostmail", "%LOCALAPPDATA%\\Frostmail\\Data"]) {
  assert(sitePrivacyText.includes(step), `/privacy must give the delete step "${step}" (Frostmail v0.7.0 keeps data and secrets there).`);
}
assert(sitePrivacyText.includes("The message files in the data folder, the cache, and the names and organizations in the People list can stay."), "/privacy must say what an account removal leaves (Frostmail v0.7.0 DeleteAccount removes no blob and no people row).");
// Owner review of frostyard-org#113: an agent token can change data with
// ;write and send mail with ;send, and no Frostmail release ships a Frostyard
// Google client yet (Frostmail v0.7.0 docs/specs/lodge-app.md, internal/oauth/oauth.go).
assert(sitePrivacyText.includes("A token with the ;write scope also lets the agent flag and move messages, write drafts, create and complete tasks, and set Remind Me.") && sitePrivacyText.includes("A token with the ;send scope also lets it send a draft.") && sitePrivacyText.includes("Porter, the lodge assistant, gets a ;write token"), "/privacy must say what an agent token with ;write and ;send can do, and that Porter has ;write.");
// Extra cross-review of frostyard-org#113 at 912855f: the remote fetcher
// follows redirects without the tracker check (Frostmail v0.7.0
// internal/render/remote.go CheckRedirect), so the page must not promise that
// a tracker is never contacted.
assert(sitePrivacyText.includes("but it does not check the target of a redirect") && !sitePrivacyText.includes("Known trackers are never fetched") && !sitePrivacyText.includes("Known trackers stay blocked"), "/privacy must not promise that known trackers are never fetched: a redirect target gets no tracker check.");
// Owner re-review of frostyard-org#113 at 912855f: Google shows the app name
// of the OAuth consent screen (Branding), never the OAuth client's name
// (Frostmail v0.7.0 docs/design/accounts.md, a personal Google client).
assert(sitePrivacyText.includes("Google shows the app name of that project's OAuth consent screen") && sitePrivacyText.includes("It does not show the name of the OAuth client.") && sitePrivacyText.includes("the app name of your own OAuth consent screen") && !sitePrivacyText.includes("name of your own Google client"), "/privacy must say that Google shows the consent screen's app name, not the OAuth client's name.");
assert(!sitePrivacyText.includes("not Frostmail, at sign-in"), "/privacy must not say that Google never shows Frostmail: Google shows the app name that the user set in their own project.");
assert(sitePrivacyText.includes("No Frostmail release includes a Frostyard Google client yet."), "/privacy must not imply that a Frostyard Google client ships today: users of Frostmail v0.7.0 sign in with their own client.");
assert(sitePrivacyText.includes("On Linux, only your user can read it (mode 0600).") && !sitePrivacyText.includes("readable only by your user"), "/privacy must limit the 0600 promise of secrets.json to Linux (Windows checks no mode).");
assert(sitePrivacy.includes('<link rel="canonical" href="https://frostyard.org/privacy">'), "/privacy must name https://frostyard.org/privacy as its canonical URL.");
const frostmailFollows = readFollows(await readFile(new URL("src/content/docs/docs/apps/frostmail.md", buildRoot), "utf8"));
assert(frostmailFollows, "/frostmail release check requires follows metadata in src/content/docs/docs/apps/frostmail.md.");
const frostmailHome = await readRoute("/frostmail");
assertReleaseSentence(frostmailHome, frostmailFollows, escapeHtml);
const frostmailHomeText = textOf(frostmailHome);
assert(frostmailHomeText.includes("The Linux Flatpak opens the Frostmail desktop client in a Wails window by default."), "/frostmail/ must name the Wails client as the Linux Flatpak default.");
assert(frostmailHomeText.includes("no Windows installer ships in this release, and the installer build is suspended."), "/frostmail/ must say that no Windows installer ships in this release and that the installer build is suspended.");
assert(frostmailHomeText.includes("frostyard-maild .deb for lodge hosts, not the desktop app."), "/frostmail/ must distinguish the server .deb from the desktop Flatpak.");
assert(/<h1[^>]*>Frostmail<\/h1>/.test(frostmailHome), "/frostmail/ must name the app Frostmail in its heading, as the OAuth consent screen does.");
assert((frostmailHome.match(/href="\/privacy"/g) ?? []).length >= 2, "/frostmail/ must link the privacy policy at /privacy in its body, not only in the footer.");
assert(frostmailHome.includes('href="/docs/apps/frostmail/#install"'), "/frostmail/ must link the install steps.");
assert(frostmailHomeText.includes("install the Flatpak org.frostyard.Frostmail from the Frostyard Flatpak remote."), "/frostmail/ must name the Frostyard remote and desktop Flatpak ID.");
const siteHome = await readRoute("/");
assert(siteHome.includes('href="/privacy"'), "/ must link the privacy policy at /privacy.");

const docsBuilt = await htmlFiles(new URL("docs/", dist));
assert(docsBuilt.length === docsRoutes.length, `The docs pilot must build exactly ${docsRoutes.length} pages.`);

for (const route of checkedDocsRoutes) {
  const html = await readRoute(route);

  for (const href of [
    "/docs/",
    "/docs/get-software/",
    "/docs/images/snow/",
    "/docs/images/snowfield/",
    "/docs/images/sundog/",
    "/docs/images/floe/",
    "/docs/images/base/",
    "/docs/images/install-update/",
    "/docs/sysexts/",
    "/docs/sysexts/dev/",
    "/docs/sysexts/docker/",
    "/docs/sysexts/incus/",
    "/docs/sysexts/k3s/",
    "/docs/sysexts/nix/",
    "/docs/sysexts/tailscale/",
    "/docs/sysexts/vscode/",
    "/docs/sysexts/manage/",
    "/docs/sysexts/1password/",
    "/docs/sysexts/1password-cli/",
    "/docs/sysexts/bitwarden/",
    "/docs/sysexts/chatgpt/",
    "/docs/sysexts/claude-desktop/",
    "/docs/sysexts/code-server/",
    "/docs/sysexts/coder/",
    "/docs/sysexts/debdev/",
    "/docs/sysexts/edge/",
    "/docs/sysexts/gitdesktop/",
    "/docs/sysexts/github-copilot/",
    "/docs/sysexts/himmelblau/",
    "/docs/sysexts/lemonade/",
    "/docs/sysexts/localsend/",
    "/docs/sysexts/lodge/",
    "/docs/sysexts/maild/",
    "/docs/sysexts/moonlight/",
    "/docs/sysexts/notesd/",
    "/docs/sysexts/obsidian/",
    "/docs/sysexts/paseo/",
    "/docs/sysexts/podman/",
    "/docs/sysexts/porterd/",
    "/docs/sysexts/sunshine/",
    "/docs/sysexts/voxtype/",
    "/docs/tools/updex/",
    "/docs/tools/apt-repository/",
    "/docs/apps/frostmail/",
    "/docs/apps/frostnotes/",
    "/docs/apps/lodge/",
    "/docs/apps/porter/",
    "/docs/apps/frostmarks/",
    "/docs/tools/clix/",
    "/docs/tools/std/",
    "/docs/tools/nsl/",
    "/docs/tools/igloo/",
    "/docs/tools/chairlift/",
    "/docs/tools/intuneme/",
    "/docs/tools/firn/",
  ]) {
    assert(html.includes(`href="${href}"`), `${route} must render the docs navigation link ${href}.`);
  }
  assert(html.includes('class="site-title'), `${route} must render the Starlight site title.`);
  assert(html.includes('href="/"'), `${route} must link back to the site home.`);
  assert(html.includes("<site-search"), `${route} must render the Starlight search control.`);
  assert(html.includes("On this page"), `${route} must render the table of contents.`);
  assert(/<header\b/.test(html), `${route} must render the Starlight header.`);
  assert(/<footer\b/.test(html), `${route} must render the Starlight footer.`);
  const footerPrivacy = html.match(/<\/footer>\s*<p\b[^>]*\bclass="site-privacy"[^>]*>[\s\S]*?<\/p>/)?.[0] ?? "";
  assert(hasAnchorHref(footerPrivacy, "/privacy"), `${route} must link /privacy beside the Starlight footer.`);
}

const docsLanding = await readRoute("/docs");
assert(/href="\/docs\/apps\/frostmail\/"[^>]*><span[^>]*>Frostmail<\/span><\/a><span[^>]*>[^<]*Pre-release:/.test(docsLanding), "/docs must mark the Frostmail card as pre-release.");
for (const text of [
  "Support boundary",
  "Start here",
  "Choose an image",
  "Install and first boot",
  "How a Frostyard system is built",
  "updex features check",
]) {
  assert(docsLanding.includes(text), `/docs must contain the section or statement "${text}".`);
}
const repogenProblems = repogenLinkProblems(docsLanding);
assert(repogenProblems.length === 0, repogenProblems[0] ?? "");
for (const route of ["/install", "/docs/images/snow/", "/docs/images/snowfield/", "/docs/images/sundog/", "/docs/images/floe/", "/docs/images/base/", "/docs/sysexts/docker/", "/docs/sysexts/incus/", "/docs/sysexts/tailscale/", "/docs/sysexts/manage/", "/docs/tools/updex/", "/docs/tools/nsl/", "/docs/tools/igloo/", "/docs/tools/chairlift/", "/docs/tools/intuneme/", "/docs/tools/firn/", "/docs/images/install-update/"]) {
  assert(docsLanding.includes(`href="${route}"`), `/docs must link to ${route}.`);
}
assert(docsLanding.includes("menuStateSynced"), "Docs pages must load the mobile menu aria-expanded sync.");
checkCurrentUpdex("/docs", docsLanding, selectedUpdex);
checkVerifiedUpdex(docsLanding, pins.get("/docs"));
assert(!docsLanding.includes("1843ea8ded298fbde42390a0c8b2842d09a92757"), "/docs must not cite the old Updex v2.1.4 commit.");
assert(!docsLanding.includes("d750445daf3fe8c589419749a1ebae9f5eb1eba2"), "/docs must not cite the old Updex branch commit.");
assert(!textOf(docsLanding).includes("snow-first-setup"), "/docs must not name snow-first-setup: snosi#1224 removed it.");
assert(docsLanding.includes('href="/docs/tools/chairlift/#first-login-setup"'), "/docs must point to the ChairLift first-login setup (snosi ADR-0028).");
assert(/<a\b[^>]*\shref="\/docs\/images\/snow\/#desktop-controls"/.test(docsLanding), "/docs must link directly to /docs/images/snow/#desktop-controls.");

const snow = await readRoute("/docs/images/snow");
const snowText = textOf(snow);
assertSections("/docs/images/snow", snow, [
  "install",
  "first-boot",
  "updates-and-rollback",
  "what-ships",
  "choose-snow",
  "troubleshooting",
  "moving-from-an-nbc-or-ab-install",
  "see-also",
  "sources",
]);
assertCites("/docs/images/snow", snow, "https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9", [
  "mkosi.profiles/snow/mkosi.conf",
  "shared/composition/snow/mkosi.conf",
  "shared/packages/snow/mkosi.conf",
  "shared/packages/bootc/mkosi.conf",
  "shared/kernel/backports/mkosi.conf",
  "mkosi.images/base/mkosi.conf",
  "docs/installing.md",
  "docs/bootc-secure-operations.md",
  "docs/nbc-to-bootc-migration.md",
]);
assert(snowText.includes("have passed fresh installs in a lab VM") && snowText.includes("not hardware qualification"), "/docs/images/snow must state the fresh-install test limit.");
assert(snowText.includes("There is no in-place conversion"), "/docs/images/snow must state the migration limit.");
assert(!snowText.includes("Boot presentation"), "/docs/images/snow must not carry the removed boot-presentation row.");
assert(snowText.includes("Image and system-extension applications live under"), "/docs/images/snow must separate /usr payloads from /var state.");
assert(snowText.includes("Firn can install the chosen core Flatpak set"), "/docs/images/snow must state that Firn can install the core Flatpak set.");
assert(!snowText.includes("present only if"), "/docs/images/snow must not claim the core apps have one install path.");
assert(!snowText.includes("userspace, systemd, bootc,"), "/docs/images/snow must not attribute bootc to Base.");
assert(snowText.includes("Bootc runtime"), "/docs/images/snow must have a separate bootc-runtime row.");
assert(snowText.includes("The table shows the main layers only"), "/docs/images/snow must scope the table to main layers.");
assert(snowText.includes("Homebrew") && snowText.includes("frostyard-chairlift") && snowText.includes("first-login setup"), "/docs/images/snow must name key omitted components.");
assert(snow.includes('href="/docs/tools/chairlift/#first-login-setup"'), "/docs/images/snow must link the ChairLift first-login setup (snosi ADR-0028).");
assert(!snowText.includes("snow-first-setup"), "/docs/images/snow must not list snow-first-setup: snosi#1224 removed it.");
assert(snowText.includes("If you finished SNOW First Setup on an older Snow image, it does not open at all"), "/docs/images/snow must say that a finished SNOW First Setup skips the first-login setup.");
assert(snowText.includes("untested on representative Surface hardware"), "/docs/images/snow must state that Snowfield is untested.");
assert(snowText.includes("gate was waived for catalog inclusion"), "/docs/images/snow must state the Surface hardware gate waiver.");
assert(!snowText.includes("testing still pending"), "/docs/images/snow must not imply a planned Surface test.");
assert(snowText.includes("first staged update") && snowText.includes("steady state"), "/docs/images/snow must explain both stager paths.");
assert(snowText.includes("bootc upgrade") && snowText.includes("staged digest"), "/docs/images/snow must describe the steady-state upgrade and digest check.");
assert(snowText.includes("Both paths verify the staged digest"), "/docs/images/snow must state that both stager paths verify the digest.");
assert(snowText.includes("You do not need to run them"), "/docs/images/snow must describe the commands as stager behavior.");
assert(snowText.includes("does not force a reboot"), "/docs/images/snow must state that the stager does not force a reboot.");
assert(!snowText.includes("A rollback also changes the image") && snowText.includes("It waits for the next published image"), "/docs/images/snow must describe the rollback hold correctly.");
assert(snowText.includes("linux-image-amd64/forky") && snowText.includes("trixie-backports"), "/docs/images/snow must preserve the confirmed kernel selection.");

checkSnowDesktopControls("/docs/images/snow", snow);

const floe = await readRoute("/docs/images/floe");
const floeText = textOf(floe);
assertSections("/docs/images/floe", floe, [
  "install",
  "first-boot",
  "updates-and-rollback",
  "what-ships",
  "choose-floe",
  "run-containers-and-extensions",
  "troubleshooting",
  "moving-from-an-nbc-or-ab-install",
  "see-also",
  "sources",
]);
assertCites("/docs/images/floe", floe, "https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9", [
  "mkosi.profiles/floe/mkosi.conf",
  "shared/composition/floe/mkosi.conf",
  "shared/packages/floe/mkosi.conf",
  "shared/packages/bootc/mkosi.conf",
  "shared/kernel/backports/mkosi.conf",
  "mkosi.images/base/mkosi.conf",
  "shared/floe/tree/usr/lib/sysctl.d/70-networking.conf",
  "shared/floe/tree/usr/lib/systemd/system-preset/00-apt.preset",
  "shared/floe/tree/usr/lib/systemd/system-preset/01-homebrew.preset",
  "flatpaks/core-flatpaks.py",
  "shared/composition/core-flatpaks.finalize",
  "mkosi.images/base/mkosi.extra/usr/libexec/bootc-update-stage",
  "docs/installing.md",
  "docs/bootc-secure-operations.md",
  "docs/nbc-to-bootc-migration.md",
  "docs/design/overview.md",
  "docs/design/testing.md",
]);
assert(floeText.includes("Floe starts without a desktop"), "/docs/images/floe must state that Floe has no desktop.");
assert(floeText.includes("Floe has no core Flatpak set"), "/docs/images/floe must state that Floe has no core Flatpak set.");
assert(floeText.includes("linux-image-amd64/forky"), "/docs/images/floe must name the kernel selection.");
assert(floeText.includes("systemd-vmspawn"), "/docs/images/floe must name the server virtual-machine tool.");
assert(floeText.includes("turns off the APT daily update and upgrade timers"), "/docs/images/floe must state that the APT daily timers are off.");
assert(!floeText.includes("A rollback also changes the image") && floeText.includes("It waits for the next published image"), "/docs/images/floe must describe the rollback hold correctly.");
assert(floeText.includes("twice the image size"), "/docs/images/floe must state the update space requirement.");
assert(floeText.includes("Every image carries a definition for each system extension, switched off"), "/docs/images/floe must state that extensions start switched off.");
assert(floeText.includes("Homebrew"), "/docs/images/floe must cover the Homebrew units.");

const snowfield = await readRoute("/docs/images/snowfield");
const snowfieldText = textOf(snowfield);
assertSections("/docs/images/snowfield", snowfield, [
  "install",
  "first-boot",
  "updates-and-rollback",
  "what-ships",
  "the-surface-kernel",
  "choose-snowfield",
  "troubleshooting",
  "moving-from-an-nbc-or-ab-install",
  "see-also",
  "sources",
]);
assertCites("/docs/images/snowfield", snowfield, "https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9", [
  "README.md",
  "mkosi.profiles/snowfield/mkosi.conf",
  "shared/kernel/surface/mkosi.conf",
  "shared/composition/snow/mkosi.conf",
  "shared/packages/snow/mkosi.conf",
  "mkosi.sandbox/etc/apt/sources.list.d/linux-surface.sources",
  "mkosi.images/base/mkosi.conf",
  "docs/installing.md",
  "docs/bootc-secure-operations.md",
  "docs/nbc-to-bootc-migration.md",
  "docs/design/overview.md",
  "docs/design/testing.md",
]);
assert(snowfieldText.includes("untested on representative Surface hardware"), "/docs/images/snowfield must state the Surface hardware limit.");
assert(snowfieldText.includes("gate was waived for catalog inclusion"), "/docs/images/snowfield must state the Surface hardware gate waiver.");
assert(snowfieldText.includes("same desktop as Snow"), "/docs/images/snowfield must say it shares the Snow desktop.");
assert(snowfieldText.includes("linux-image-surface") && snowfieldText.includes("pkg.surfacelinux.com"), "/docs/images/snowfield must name the Surface kernel and its repository.");
assert(!snowfieldText.includes("linux-image-amd64/forky"), "/docs/images/snowfield must not claim the backports kernel.");
assert(snowfieldText.includes("does not force a reboot"), "/docs/images/snowfield must state that the stager does not force a reboot.");
assert(!snowfieldText.includes("A rollback also changes the image") && snowfieldText.includes("It waits for the next published image"), "/docs/images/snowfield must describe the rollback hold correctly.");
assert(!snowfieldText.includes("snow-first-setup"), "/docs/images/snowfield must not list snow-first-setup: snosi#1224 removed it.");
assert(snowfield.includes('href="/docs/tools/chairlift/#first-login-setup"'), "/docs/images/snowfield must link the ChairLift first-login setup (snosi ADR-0028).");

const sundog = await readRoute("/docs/images/sundog");
const sundogText = textOf(sundog);
assertSections("/docs/images/sundog", sundog, [
  "install",
  "first-boot",
  "updates-and-rollback",
  "what-ships",
  "desktop-packages",
  "services-and-settings",
  "choose-sundog",
  "troubleshooting",
  "see-also",
  "sources",
]);
assertCites("/docs/images/sundog", sundog, "https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9", [
  "README.md",
  "mkosi.profiles/sundog/mkosi.conf",
  "shared/composition/sundog/mkosi.conf",
  "shared/packages/sundog/mkosi.conf",
  "shared/sundog/scripts/postinstall/sundog.postinst.chroot",
  "shared/sundog/tree/etc/sddm.conf.d/10-sundog.conf",
  "shared/sundog/tree/usr/lib/systemd/user-preset/90-sundog.preset",
  "mkosi.images/base/mkosi.extra/usr/lib/systemd/journald.conf.d/10-snosi-persistent.conf",
  "shared/kernel/backports/mkosi.conf",
  "flatpaks/sundog.json",
  "flatpaks/core-flatpaks.py",
  "docs/installing.md",
  "docs/bootc-secure-operations.md",
  "docs/design/overview.md",
  "docs/design/sysexts.md",
  "docs/design/testing.md",
  "docs/adr/0016-name-kde-bootc-product-sundog.md",
]);
assert(sundogText.includes("ships only as a bootc image"), "/docs/images/sundog must state that Sundog is bootc only.");
assert(sundogText.includes("Plasma on Wayland is the only desktop session"), "/docs/images/sundog must state the Wayland-only session limit.");
assert(sundogText.includes("kde-plasma-desktop") && sundogText.includes("sddm-theme-breeze"), "/docs/images/sundog must name the KDE packages.");
assert(sundogText.includes("plasma-discover-backend-flatpak"), "/docs/images/sundog must name the Flatpak Discover backend.");
assert(sundogText.includes("Gwenview, Okular, KCalc, and Skanpage are Flatpaks"), "/docs/images/sundog must state that the KDE apps come from the Flatpak set.");
assert(sundogText.includes("linux-image-amd64/forky"), "/docs/images/sundog must name the kernel selection.");
assert(!sundogText.includes("A rollback also changes the image") && sundogText.includes("It waits for the next published image"), "/docs/images/sundog must describe the rollback hold correctly.");

const problemsSnosi = "https://github.com/frostyard/snosi/blob/b6e5e0769c605b920686c12bc7f0962caac10586";
const problemsChairlift = "https://github.com/frostyard/chairlift/blob/54124831081796ffdadd4e10644fdc20719bf723";
for (const [route, html, text, desktop] of [
  ["/docs/images/snow", snow, snowText, true],
  ["/docs/images/snowfield", snowfield, snowfieldText, true],
  ["/docs/images/sundog", sundog, sundogText, true],
  ["/docs/images/floe", floe, floeText, false],
]) {
  assert(html.includes('id="problems"'), `${route} must render the "problems" section (frostyard-org#75).`);
  assert(text.includes("snosi-health --list"), `${route} must name snosi-health --list.`);
  assert(text.includes("Storage=external"), `${route} must say how to keep core files (Storage=none on every image).`);
  assert(text.includes("3 to 8 minutes after boot"), `${route} must give the first snosi-health run with its random delay (OnBootSec=3min, RandomizedDelaySec=5min).`);
  assert(!text.includes("about 3 minutes after boot"), `${route} must not drop the timer's random delay.`);
  assert(text.includes("/etc/systemd/coredump.conf.d/90-debug.conf") && text.includes("sorts after") && text.includes("50-snosi.conf"), `${route} must name a coredump drop-in that sorts after the image's 50-snosi.conf (owner review of frostyard-org#75).`);
  assert(text.includes("1 GiB or smaller"), `${route} must state the ProcessSizeMax=1G limit on the stack trace.`);
  assert(!text.includes("in a drop-in file in"), `${route} must not suggest that any drop-in name works.`);
  assert(html.includes('data-code="sudo systemctl reload systemd-coredumpd.service"') && text.includes("A reboot also applies it"), `${route} must say how to apply the coredump drop-in: systemd-coredumpd reads it only at start or reload (cross-review of frostyard-org#75).`);
  for (const source of [
    "docs/adr/0029-snosi-health-records-problems.md",
    "mkosi.images/base/mkosi.extra/usr/bin/snosi-health",
    "shared/bootc-secure/tree/usr/lib/systemd/coredump.conf.d/50-snosi.conf",
  ]) {
    assert(html.includes(`${problemsSnosi}/${source}`), `${route} must cite snosi ${source} at the snosi-health pin.`);
  }
  if (desktop) {
    assert(text.includes("select Problems") && text.includes("ChairLift sends nothing until you turn reporting on"), `${route} must describe the ChairLift Problems page, which sends nothing until you turn reporting on (ChairLift v0.15.0: reporting is released).`);
    assert(text.includes("lists the 50 newest reports") && !text.includes("lists what went out"), `${route} must say that Sent reports lists only the 50 newest reports (cross-review of frostyard-org#77: pageview.MaxSentRows = 50).`);
    assert(text.includes("Send problem reports") && text.includes("a ChairLift older than v0.15.0"), `${route} must describe the Send problem reports switch and the missing-switch cause (ChairLift v0.15.0: reporting is released).`);
    assert(html.includes("https://github.com/frostyard/chairlift/releases/tag/v0.15.0"), `${route} must link the ChairLift v0.15.0 release (ChairLift v0.15.0: reporting is released).`);
    assert(html.includes("https://github.com/frostyard/chairlift/blob/e3e434a2843512c99538c08070bafd1c965eb7f8/docs/adr/0015-problems-page-and-opt-in-reporting.md"), `${route} must link ChairLift ADR-0015 at the v0.15.0 commit (ChairLift v0.15.0: reporting is released).`);
    if (route === "/docs/images/sundog") {
      assert(!text.includes("Reporting step"), `${route} must not mention the first-run Reporting step: Sundog does not start the first-run setup (snosi ADR-0028).`);
    } else {
      assert(text.includes("Reporting step"), `${route} must mention the first-run Reporting step (ChairLift v0.15.0, snosi ADR-0028).`);
    }
    assert(text.includes("a ChairLift older than v0.14.0") && text.includes("/etc/chairlift/config.yml"), `${route} must name both causes of a missing Problems page: a ChairLift older than v0.14.0, or a ChairLift configuration that hides it.`);
    assert(text.includes("The page comes with ChairLift v0.14.0"), `${route} must say which ChairLift release has the Problems page (owner review of frostyard-org#75).`);
    assert(html.includes("https://github.com/frostyard/chairlift/releases/tag/v0.14.0"), `${route} must link the ChairLift v0.14.0 release that ships the Problems page.`);
    for (const source of ["README.md", "docs/specs/problems-page.md"]) {
      assert(html.includes(`${problemsChairlift}/${source}`), `${route} must cite ChairLift ${source} at the Problems page pin.`);
    }
  } else {
    assert(!text.includes("select Problems"), `${route} must not send Floe users to ChairLift, which Floe does not ship.`);
    for (const phrase of ["sudo snosi-health reporting on", "snosi-health reporting status", "snosi-health send --dry-run", "/var/lib/snosi-health/sent.jsonl", "Send problem reports"]) {
      assert(text.includes(phrase), `${route} must name "${phrase}" (snosi#1227: Floe sends reports after an administrator agrees).`);
    }
    assert(html.includes("https://github.com/frostyard/snosi/blob/a1bf8d2547ecdfe78941e910bf604a30bffe6945/docs/adr/0030-floe-sends-problem-reports-with-admin-consent.md"), `${route} must link snosi ADR-0030 at commit a1bf8d25 (snosi#1227).`);
    assert(text.includes("A send run that posts at least 1 report and does not stop early drops the entries older than 90 days") && text.includes("A run that starts after reporting is turned off drops nothing. Only a run already in progress can still finish its cleanup") && !text.includes("After reporting is turned off, no run drops entries") && !text.includes("until the next complete run") && !text.includes("lists each sent report") && !text.includes("After each send, it drops"), `${route} must say that sent.jsonl drops entries older than 90 days only after a send run that posts at least 1 report and finishes, and never in a run that starts after reporting is off; a run in progress can still finish its cleanup (owner re-check of frostyard-org#77; re-review 4: prune_sent runs after the send loop without a new consent check, KEEP_DAYS=90).`);
    assert(!text.includes("snosi-health sends nothing."), `${route} must not say snosi-health sends nothing: only --list sends nothing (snosi#1227).`);
  }
}

const base = await readRoute("/docs/images/base");
const baseText = textOf(base);
assertSections("/docs/images/base", base, [
  "the-layers",
  "what-base-gives-you",
  "updates",
  "system-extensions",
  "what-ships",
  "what-base-does-not-include",
  "choose-an-image",
  "see-also",
  "sources",
]);
assert(!base.includes('id="install"'), "/docs/images/base must not render an Install section.");
assertCites("/docs/images/base", base, "https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9", [
  "README.md",
  "mkosi.conf",
  "mkosi.images/base/mkosi.conf",
  "shared/packages/bootc/mkosi.conf",
  "shared/outformat/image/mkosi.conf",
  "mkosi.images/base/mkosi.extra/usr/libexec/bootc-update-stage",
  "mkosi.images/base/mkosi.extra/usr/bin/snosi-update-status",
  "mkosi.images/base/mkosi.extra/usr/lib/systemd/system/reload-sysext.service",
  "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.docker.d/docker.transfer",
  "shared/firn-installer/catalog.json",
  "docs/installing.md",
  "docs/design/overview.md",
  "docs/design/sysexts.md",
]);
assert(baseText.includes("Base is not an installer choice"), "/docs/images/base must state that Base is not an installer choice.");
assert(baseText.includes("Firn offers only Snow, Snowfield, Sundog, and Floe"), "/docs/images/base must list the four installer choices.");
assert(baseText.includes("snosi-update-status") && baseText.includes("/usr/lib/sysupdate."), "/docs/images/base must name the status tool and the extension definitions.");
assert(baseText.includes("reload-sysext.service"), "/docs/images/base must cover the extension reload service.");
assert(baseText.includes("not bootable"), "/docs/images/base must state that Base does not build a bootable image.");

const guide = await readRoute("/docs/images/install-update");
const guideText = textOf(guide);
assertSections("/docs/images/install-update", guide, [
  "choose-an-image",
  "download-and-check-firn",
  "write-and-boot-the-installer",
  "install-with-firn",
  "enroll-the-mok",
  "after-installation",
  "how-updates-arrive",
  "update-now-by-hand",
  "roll-back",
  "move-from-an-nbc-or-ab-install",
  "find-out-what-you-have",
  "back-up-first",
  "reinstall-and-restore",
  "troubleshooting",
  "see-also",
  "sources",
]);
assertCites("/docs/images/install-update", guide, "https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9", [
  "README.md",
  "docs/installing.md",
  "docs/nbc-to-bootc-migration.md",
  "docs/2026-07-03-bootc-migration-record.md",
  "docs/bootc-secure-operations.md",
  "docs/adr/0015-retire-native-ab-images-and-nbc-installs.md",
  "docs/adr/0018-remove-native-ab-and-nbc-lanes.md",
  "shared/native-ab/keys/import-pubring.gpg",
  "mkosi.images/base/mkosi.extra/usr/libexec/bootc-update-stage",
  "mkosi.images/base/mkosi.extra/usr/lib/systemd/system/bootc-update-stage.service",
  "mkosi.images/base/mkosi.extra/usr/lib/systemd/system/bootc-update-stage.timer",
  "mkosi.images/base/mkosi.extra/usr/bin/snosi-update-status",
]);
for (const href of ["/docs/", "/docs/images/snow/", "/docs/images/snowfield/", "/docs/images/sundog/", "/docs/images/floe/", "/install"]) {
  assert(guide.includes(`href="${href}"`), `/docs/images/install-update must link ${href}.`);
}
assert(guide.includes("F37282A35CB6BDFEBFC8FE775A2EAC5C8216FD68"), "/docs/images/install-update must give the signing-key fingerprint.");
assert(guideText.includes("sudo systemctl start bootc-update-stage.service"), "/docs/images/install-update must give the manual update command.");
assert(guideText.includes("sudo bootc rollback") && guideText.includes("published image equals the rollback deployment"), "/docs/images/install-update must cover rollback and the rollback hold.");
assert(guideText.includes("does not force a reboot") && guideText.includes("twice the image size"), "/docs/images/install-update must state the reboot and space rules.");
assert(guideText.includes("cannot convert to bootc in place") && guideText.includes("2026-09-30"), "/docs/images/install-update must state the nbc limit and the end-of-life date.");
assert(guideText.includes("have passed fresh installs in a lab VM") && guideText.includes("hardware qualification") && guideText.includes("cannot convert to the secure layout in place"), "/docs/images/install-update must state the Secure Boot support limit.");
assert(guideText.includes("/var/lib/tailscale") && guideText.includes("/var/lib/himmelblau"), "/docs/images/install-update must list the state to back up.");
assert(guideText.includes("Do not run bootc upgrade by hand"), "/docs/images/install-update must warn against a bare bootc upgrade.");

const updex = await readRoute(activeUpdexRoute);
const updexText = textOf(updex);
assertSections(activeUpdexRoute, updex, [
  "check-your-version",
  "everyday-commands",
  "automatic-updates",
  "roll-back-an-extension",
  "stop-updates-or-remove",
  "install-updex-on-another-system",
  "catalogs",
  "reference",
  "troubleshooting",
  "see-also",
  "sources",
]);
assertCites(activeUpdexRoute, updex, "https://github.com/frostyard/updex/blob/2b2def7e81b861e4465ef8f5e180693ed6acd1fc", [
  "README.md",
  "docs/design/overview.md",
  "docs/adr/0007-daemon-stages-never-activates.md",
  "docs/adr/0014-local-catalog-signature-policy.md",
  "docs/adr/0015-detect-merged-sysexts-from-hierarchy-metadata.md",
  "docs/adr/0016-automatic-sysext-updates-apply-at-next-boot.md",
  "cmd/updex/features.go",
  "cmd/updex/features_run.go",
  "cmd/updex/daemon.go",
  "cmd/updex/catalog.go",
  "updex/features.go",
  "updex/install.go",
  "updex/rollback.go",
  "updex/daemon.go",
  "updex/catalog.go",
]);
assertCites(activeUpdexRoute, updex, "https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9", [
  "mkosi.images/base/mkosi.conf",
  "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.docker.d/docker.feature",
  "docs/design/sysexts.md",
], "snosi ");
assert(updex.includes("https://github.com/frostyard/updex/releases/tag/v2.0.4"), "/docs/tools/updex must link the Updex v2.0.4 release.");
assert(updex.includes("https://github.com/frostyard/updex/pull/445"), "/docs/tools/updex must link Updex PR #445.");
assert(updexText.includes("Extension docker (version 5+29.9.1-1~debian.13~trixie) is active. Removing requires --force and a reboot to take effect."), "/docs/tools/updex must show the exact removal refusal message.");
assert(updexText.includes("--force"), "/docs/tools/updex must explain --force.");
assert(updexText.includes("updex-update.timer"), "/docs/tools/updex must name the daemon timer.");
assert(updexText.includes("--no-refresh"), "/docs/tools/updex must explain the daemon's --no-refresh command.");
assert(updexText.includes("AllowUnsigned"), "/docs/tools/updex must explain AllowUnsigned.");
assert(updexText.includes("/etc/updex/catalogs.d/"), "/docs/tools/updex must name the catalog directory.");
const updexFollows = readFollows(await readFile(new URL("src/content/docs/docs/tools/updex.md", buildRoot), "utf8"));
assert(updexFollows?.repo === UPDEX, `${updexGuide} must declare Updex follows metadata.`);
const guideTag = selectedUpdex?.release.tag ?? updexFollows.tag;
const guideVersion = guideTag.replace(/^v/, "");
const guideReleaseUrl = `https://github.com/${UPDEX}/releases/tag/${guideTag}`;
checkCurrentUpdex(activeUpdexRoute, updex, selectedUpdex);
if (!selectedUpdex) {
  assert(updexText.includes(`This guide follows Updex ${guideTag}.`), `${updexGuide} must follow Updex ${guideTag}.`);
}

// The install section ties one release tag to the package it names, the checksum and attestation for that file, and the install command.
const installStart = updex.indexOf('id="install-updex-on-another-system"');
assert(installStart !== -1, "/docs/tools/updex must render the install section.");
const installEnd = updex.indexOf("<h2", installStart + 1);
assert(installEnd > installStart, "/docs/tools/updex must end the install section at the next h2.");
const installHtml = updex.slice(installStart, installEnd);
const installText = textOf(installHtml);

// One rendered shell command per entry: Expressive Code emits one ec-line per line, and a trailing backslash continues the line.
function shellCommands(sectionHtml) {
  const lines = [...sectionHtml.matchAll(/<pre\b[\s\S]*?<\/pre>/g)]
    .flatMap(([block]) => block.split(/(?=<div class="ec-line">)/).slice(1))
    .map(line => textOf(line).replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const commands = [];
  for (const line of lines) {
    if (commands.length && commands.at(-1).endsWith("\\")) commands[commands.length - 1] = `${commands.at(-1).slice(0, -1)} ${line}`;
    else commands.push(line);
  }
  return commands;
}

// Fold the rendered quoting and line continuation away, then compare whole commands as tokens, so an argument cannot move between commands or disappear.
const tokensOf = command => command.replace(/\\/g, " ").replace(/["']/g, " ").split(/\s+/).filter(Boolean);
const installCommands = shellCommands(installHtml);
function oneCommand(prefix) {
  const found = installCommands.filter(command => command.startsWith(prefix));
  assert(found.length === 1, `${activeUpdexRoute} install section must show exactly one \`${prefix}\` command.`);
  return tokensOf(found[0]);
}
function sameTokens(actual, expected, message) {
  assert(JSON.stringify(actual) === JSON.stringify(expected), `${message} (found: ${actual.join(" ")})`);
}

const commandOrder = ["gh release download", "sha256sum", "gh attestation verify", "sudo apt install", "updex --version"];
const [download, checksum, attestation, installPackage, showVersion] = commandOrder.map(oneCommand);
const packageName = download[download.indexOf("--pattern") + 1];
assert(/^[A-Za-z0-9._+-]+[-_]amd64\.deb$/.test(packageName), `${activeUpdexRoute} must download an exact amd64 package filename.`);
const releaseAssets = selectedUpdex?.release.assets ?? [`frostyard-updex_${guideVersion}_amd64.deb`, "checksums.txt"];
assert(releaseAssets.includes(packageName) && releaseAssets.includes("checksums.txt"),
  `${activeUpdexRoute} install section must download the package and checksum assets published on ${guideTag}.`);
assert(hasAnchorHref(installHtml, guideReleaseUrl), `${activeUpdexRoute} install section must link the ${guideTag} release.`);
sameTokens(download, [
  "gh", "release", "download", guideTag, "--repo", UPDEX,
  "--pattern", packageName, "--pattern", "checksums.txt",
], `${activeUpdexRoute} install section must download the amd64 package and checksums.txt from one tag with one gh command.`);
sameTokens(checksum, ["sha256sum", "--ignore-missing", "--check", "checksums.txt"], `${activeUpdexRoute} install section must check the download against checksums.txt.`);
sameTokens(attestation, [
  "gh", "attestation", "verify", packageName, "--repo", UPDEX,
], `${activeUpdexRoute} install section must verify the downloaded package attestation for ${UPDEX}.`);
sameTokens(installPackage, ["sudo", "apt", "install", `./${packageName}`], `${activeUpdexRoute} install section must install the package it checked.`);
sameTokens(showVersion, ["updex", "--version"], `${activeUpdexRoute} install section must show the installed version with updex --version.`);
const commandPositions = commandOrder.map(prefix => installCommands.findIndex(command => command.startsWith(prefix)));
assert(commandPositions.every((position, index) => !index || position > commandPositions[index - 1]),
  `${activeUpdexRoute} install section must show download, checksum, attestation, install and version commands in order.`);
const versionShown = installText.match(/should show (\d+\.\d+\.\d+)/)?.[1];
assert(versionShown === guideVersion, `${activeUpdexRoute} install section must say that updex --version shows ${guideVersion}.`);
const mentionedVersions = [...installText.matchAll(/\b\d+\.\d+\.\d+\b/g)].map(([value]) => value);
assert(mentionedVersions.every(version => version === versionShown),
  `${activeUpdexRoute} install section must show only the selected package version ${versionShown}.`);
assertCites(activeUpdexRoute, updex, "https://github.com/frostyard/updex/blob/7aea0816be5745d285945eca03ed872661cc2b88", [
  "README.md",
  "docs/specs/cli-reference.md",
  "docs/specs/config-reference.md",
  "docs/design/overview.md",
  "docs/adr/0021-link-the-running-suites-images-at-boot-after-a-suite-switch.md",
  "docs/adr/0022-retry-a-failed-suite-switch-run-at-boot.md",
]);
// The v2.3.1 README (updex#510) dropped the sections the guide deep-linked; reference links go to the v2.3.1 specs.
assert(!updex.includes("https://github.com/frostyard/updex/blob/v2.3.0/"), "/docs/tools/updex must not link the Updex v2.3.0 tag.");
assert(!/https:\/\/github\.com\/frostyard\/updex\/blob\/v[^/"]+\/README\.md#/.test(updex), "/docs/tools/updex must not deep-link a README anchor; the v2.3.1 README has no reference sections.");
assert(updex.includes("https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/specs/cli-reference.md#install"), "/docs/tools/updex must link the v2.4.1 CLI reference install section.");
assert(updexText.includes("updex-suite-switch.service"), "/docs/tools/updex must name the suite-switch unit.");
// The other-suite cleanup keeps the newest image of each other suite, and keeps all of them on systemd < 258 (updex cli-reference "What the vacuum keeps").
assert(updexText.includes("keep the newest one of each other suite") && updexText.includes("systemd older than 258"), "/docs/tools/updex must state what the other-suite cleanup keeps, including the systemd < 258 rule.");
assert(updexText.includes("specifier %w is empty: os-release has no VERSION_ID"), "/docs/tools/updex must show the empty-specifier error.");
assert(updexText.includes("sudo updex --dry-run daemon enable"), "/docs/tools/updex must explain the daemon dry run.");
assert(updex.includes('href="/docs/sysexts/"'), "/docs/tools/updex must link the extension catalog page.");
assert(updexText.includes("updex features rollback"), "/docs/tools/updex must give the rollback command.");
assert(updexText.includes("sudo updex daemon enable"), "/docs/tools/updex must tell the reader how to turn the timer on.");
assert(updexText.includes("PENDING REBOOT:"), "/docs/tools/updex must explain the PENDING REBOOT line.");
assert(updex.includes("https://github.com/frostyard/updex/pull/481"), "/docs/tools/updex must link Updex PR #481.");
assert(updexText.includes("From v2.2.0"), "/docs/tools/updex must name the v2.2.0 feature-name behavior.");

for (const route of ["/docs/apps/frostmail/", "/docs/apps/frostnotes/", "/docs/apps/lodge/", "/docs/apps/porter/"]) {
  assert(docsLanding.includes(`href="${route}"`), `/docs must link to ${route}.`);
}

const lightPages = [
  {
    route: "lodge",
    repo: "lodge",
    sha: "bd6fa7b391d08ce0de44d80a875e4a386e415985",
    install: "install",
    canonical: "packaging/README.md",
    sentence: "lodge is pre-release",
    links: ["/docs/apps/porter/", "/docs/apps/frostnotes/", "/docs/apps/frostmail/", "/docs/tools/nsl/"],
  },
  {
    route: "porter",
    repo: "porter",
    sha: "1f7185ff82a8d06097f31d20ef0e910a75008aef",
    install: "install",
    canonical: "docs/design/overview.md#operational-notes",
    sentence: "Porter is pre-release",
    links: ["/docs/apps/lodge/", "/docs/apps/frostnotes/", "/docs/apps/frostmail/", "/docs/tools/nsl/"],
  },
  {
    route: "frostmail",
    repo: "frostmail",
    sha: "96deba4c135561962a204653b0138ba0728d9ac4",
    install: "install",
    canonical: "docs/design/desktop.md#installing-for-one-user",
    sentence: "Frostmail is pre-release",
    links: ["/docs/apps/lodge/", "/docs/apps/frostnotes/", "/docs/apps/porter/", "/docs/tools/nsl/"],
  },
  {
    route: "frostnotes",
    repo: "frostnotes",
    sha: "b5c482ba0d91122cacce0523a7dad04a4fa9b863",
    install: "install",
    canonical: "docs/development.md",
    sentence: "Frostnotes is pre-release",
    links: ["/docs/apps/lodge/", "/docs/apps/frostmail/", "/docs/apps/porter/", "/docs/tools/nsl/"],
  },
];
const lightHtml = {};
for (const page of lightPages) {
  const path = `/docs/apps/${page.route}`;
  const html = await readRoute(path);
  const { bodyHtml, sourcesHtml } = splitReleasePage(path, html);
  const text = textOf(html);
  lightHtml[page.route] = { html, text, bodyHtml, sourcesHtml, bodyText: textOf(bodyHtml) };
  assertSections(path, html, ["status", page.install, "documentation", "see-also", "sources"]);
  assert(html.includes(`https://github.com/frostyard/${page.repo}/blob/${page.sha}/README.md`), `${path} must cite README.md at the pinned commit.`);
  assert(html.includes(`https://github.com/frostyard/${page.repo}/blob/main/${page.canonical}`), `${path} must link the canonical install doc ${page.canonical}.`);
  assert(text.includes(page.sentence), `${path} must say that it is pre-release.`);
  for (const link of page.links) {
    assert(html.includes(`href="${link}"`), `${path} must link ${link}.`);
  }
  assert(!html.includes("data-code="), `${path} must not carry copied command blocks.`);
}
assert(lightHtml.lodge.text.includes("approve again each grant made before v0.5.1") && lightHtml.lodge.text.includes("v0.2.1 is a patch release") && lightHtml.lodge.text.includes("reach a contrast of 4.5:1") && lightHtml.lodge.text.includes("each migrate the database"), "/docs/apps/lodge must keep the text contrast of v0.3.0, the migrations of v0.4.0 and v0.5.1, and the new approval of grants made before v0.5.1.");
assert(lightHtml.lodge.html.includes("https://github.com/frostyard/lodge/blob/main/docs/specs/shell.md#badges"), "/docs/apps/lodge must link the Badges spec.");
const mailPlanStatus = ' href="https://github.com/frostyard/frostmail/blob/28b886a9972ab85dceafceabda7a63ef3b3ebecb/docs/plans/0011-m8-mail-in-lodge.md#L12-L27"';
assert(lightHtml.lodge.sourcesHtml.includes(mailPlanStatus), "/docs/apps/lodge Sources must link pinned Plan 0011 lines 12–27.");
assert(lightHtml.frostmail.bodyHtml.includes(mailPlanStatus), "/docs/apps/frostmail must link pinned Plan 0011 lines 12–27 before Sources.");
assert(!/\shref="https:\/\/github\.com\/frostyard\/frostmail\/(?:blob|tree)\/df106558209fad29c63983710a1a646557064dd4\/docs\/plans\/0011-m8-mail-in-lodge\.md(?:[?#][^"]*)?"/.test(lightHtml.lodge.html), "/docs/apps/lodge must not link the obsolete Plan 0011 commit.");
const appReleaseGuides = [
  ["porter", "v0.4.1", "frostyard-porterd"],
  ["frostmarks", "v0.2.1", "frostyard-frostmarks"],
];
for (const [app, tag, packageName] of appReleaseGuides) {
  const route = `/docs/apps/${app}`;
  const repo = `frostyard/${app}`;
  const { bodyHtml } = lightHtml[app] ?? splitReleasePage(route, await readRoute(route));
  const bodyText = textOf(bodyHtml);
  assert(bodyText.includes(`The latest release is ${tag}.`), `${route} must render "The latest release is ${tag}." before Sources.`);
  await readGuideFollows(app, tag);

  const release = `https://github.com/${repo}/releases/tag/${tag}`;
  const asset = `${packageName}_${tag.slice(1)}_amd64.deb`;
  const attestation = `gh attestation verify ${asset} --repo ${repo}`;
  assert(bodyHtml.includes(` href="${release}"`), `${route} must link ${release} before Sources.`);
  assert(hasCode(bodyHtml, asset), `${route} must name ${asset} before Sources.`);
  for (const [, linkedTag] of bodyHtml.matchAll(new RegExp(String.raw`\shref="https?://github\.com/${repo}/releases/tag/(v?\d+\.\d+\.\d+[^"/?#]*)`, "gi"))) {
    assert(linkedTag === tag, `${route} links release ${linkedTag} before Sources; use ${tag}.`);
  }
  for (const [filename] of bodyHtml.matchAll(new RegExp(String.raw`\b${packageName}_\d+\.\d+\.\d+_amd64\.deb\b`, "g"))) {
    assert(filename === asset, `${route} names ${filename} before Sources; use ${asset}.`);
  }

  if (app === "porter") {
    assert(hasCode(bodyHtml, "dpkg -i"), `${route} must give the inline dpkg -i command for lodge's host.`);
    assert(hasCode(bodyHtml, attestation), `${route} must give the inline attestation command for ${asset}.`);
    const updateHtml = bodyHtml.split('<h2 id="update-and-roll-back"')[1]?.split(/<h2\b/)[0] ?? "";
    assertSections(route, updateHtml, ["before-you-update-to-v040"]);
    const update = textOf(updateHtml);
    assert(update.includes("from a release older than v0.4.0 to v0.4.0 or later.") && update.includes("Porter stopped reading feeds in v0.4.0.") && /remove (?:"|&quot;)read(?:"|&quot;) from the apps list in \/etc\/porter\/porter\.json/.test(update), `${route} must keep the Read removal steps for upgrades from before v0.4.0.`);
    assert(update.includes("take a rollback archive before the new .deb goes in"), `${route} must keep the rollback archive warning for lodge's host.`);
    continue;
  }

  const local = bodyHtml.split('<h2 id="install-or-update-the-local-commands"')[1]?.split(/<h2\b/)[0];
  const lodge = bodyHtml.split('<h2 id="install-or-update-on-lodge"')[1]?.split(/<h2\b/)[0];
  assert(local && lodge, `${route} must render separate local command and lodge install headings.`);
  const goInstalls = (text) => [...text.matchAll(/\bgo install github\.com\/frostyard\/frostmarks\/cmd\/(frostmarksd|marksctl)@(\S+)/g)];
  const localPins = goInstalls(textOf(local));
  for (const command of ["frostmarksd", "marksctl"]) {
    assert(localPins.some(([, name, pin]) => name === command && pin === tag), `${route} local install must pin go install for ${command} to ${tag}.`);
  }
  for (const [, command, pin] of goInstalls(bodyText)) {
    assert(pin === tag, `${route} pins go install for ${command} to ${pin}; use ${tag}.`);
  }
  assert(lodge.includes(`data-code="${attestation}"`), `${route} lodge install must give the attestation command for ${asset}.`);
  assert(lodge.includes(' href="https://frostyard.github.io/frostmarks/guides/lodge/"'), `${route} lodge install must link the canonical Run on lodge guide.`);
  assert(textOf(lodge).includes(`${tag} filename in place of the example filename`), `${route} lodge install must tell readers to substitute the ${tag} filename.`);
  for (const [, filenameTag] of bodyText.matchAll(/\b(v?\d+\.\d+\.\d+) filename\b/g)) {
    assert(filenameTag === tag, `${route} tells readers to use the ${filenameTag} filename; use ${tag}.`);
  }
  assert(/v0\.2\.0 introduced marksctl import\s*\./.test(bodyText), `${route} must keep the v0.2.0 bookmark import history.`);
}
assert(lightHtml.porter.html.includes("https://github.com/frostyard/porter/blob/main/docs/specs/routines.md#run-now"), "/docs/apps/porter must link Run now.");
for (const [route, tag] of [["frostnotes", "v0.9.0"], ["frostmail", "v0.13.0"], ["lodge", "v0.7.1"]]) {
  const follows = await readGuideFollows(route, tag);
  assert(lightHtml[route].bodyText.includes(`The latest release is ${follows.tag}.`), `/docs/apps/${route} must render its follows version as the latest release before Sources.`);
}
for (const doc of ["bases.md", "mcp.md#queries"]) {
  assert(lightHtml.frostnotes.bodyHtml.includes(`href="https://github.com/frostyard/frostnotes/blob/main/docs/specs/${doc}"`), `/docs/apps/frostnotes must link the canonical ${doc} before Sources.`);
}
assert(lightHtml.frostnotes.bodyText.includes("There is no graph view or base view in the apps yet.") && lightHtml.frostnotes.bodyText.includes("Queries support only the documented Obsidian Bases subset."), "/docs/apps/frostnotes must distinguish shipped subset queries from the graph and app base views that are not built yet.");
assert(lightHtml.frostnotes.bodyText.includes("Notes inside lodge is done:") && !/Notes inside lodge is in progress/.test(lightHtml.frostnotes.bodyText) && /7-day sync trial['’]s daily checks were not recorded, so the trial is not verified in full\./.test(lightHtml.frostnotes.bodyText), "/docs/apps/frostnotes must say that notes inside lodge is done without claiming full verification of the 7-day sync trial, as recorded in Frostnotes plan 0006.");
const notesStatus = textOf(lightHtml.frostnotes.bodyHtml.split('<h2 id="status"')[1].split('<h2 id="install"')[0]);
assert(/The Linux Flatpak includes notesd and notesctl\s*\. It has no desktop window or app-grid entry\./.test(notesStatus), "/docs/apps/frostnotes Status must describe the headless Flatpak.");
assert(["frostyard-notesd_0.9.0_amd64.deb", "systemd units", "React web app for Notes in lodge", "does not install a desktop editor"].every(part => notesStatus.includes(part)) && /contains notesd\s*, notesctl\s*,/.test(notesStatus), "/docs/apps/frostnotes Status must distinguish the v0.9.0 server .deb and its contents from the Flatpak.");
const notesHubInstall = textOf(lightHtml.frostnotes.bodyHtml.split('<h3 id="install-the-hub-on-lodges-host"')[1]?.split('<h2 id="documentation"')[0] ?? "");
const lodgeStatus = textOf(lightHtml.lodge.bodyHtml.split('<h2 id="status"')[1].split('<h2 id="remove-frostread"')[0]);
for (const [section, text] of [["/docs/apps/frostnotes hub installation", notesHubInstall], ["/docs/apps/lodge Status", lodgeStatus]]) {
  // The article-body guard below rejects wait advice in both articles, including
  // the old "No published lodge release can load the Notes editor" sentence.
  assert(/keep notesd below v0\.8\.0/.test(text), `${section} must tell readers on lodge v0.6.1 to keep notesd below v0.8.0.`);
}
assert(lodgeStatus.includes("lodge v0.7.0 was the first release that lets an app frame compile WebAssembly") && lodgeStatus.includes("does not load under lodge v0.6.1"), "/docs/apps/lodge Status must name v0.7.0 as the first release with the WebAssembly app-frame policy and keep the Frostnotes v0.8.0 failure on lodge v0.6.1.");
assert(notesHubInstall.includes("lodge v0.6.1 blocks WebAssembly") && notesHubInstall.includes("lodge v0.7.0 added the permission"), "/docs/apps/frostnotes hub installation must say why the v0.8.0 editor fails on lodge v0.6.1 and which release added the policy.");
assert(/v0\.6\.1 keeps a provider['’]s inference queue.*?query string.*?reserved app IDs.*?does not migrate the database\./s.test(lightHtml.lodge.bodyText), "/docs/apps/lodge must state the v0.6.1 queue, query, and app ID fixes and the absence of a new migration.");
assert(notesHubInstall.includes("The v0.9.0 package returns to the React web app. An upgrade to v0.9.0 has not been tested with a published lodge release."), "/docs/apps/frostnotes must not present v0.9.0 as a verified lodge upgrade.");

// The Lodge release-history policy paragraph links the Frostnotes runtime caveat
// through the heading Frostnotes renders, and both reader sections keep the
// v0.8.0 statement that no published lodge release has run the editor.
const frostnotesHubId = "install-the-hub-on-lodges-host";
const frostnotesHubHref = `/docs/apps/frostnotes/#${frostnotesHubId}`;
const lodgeReleaseHistory = sectionHtml(lightHtml.lodge.bodyHtml, "release-changes");
assertSections("/docs/apps/frostnotes", lightHtml.frostnotes.html, [frostnotesHubId]);
assert(hasAnchorHref(lodgeReleaseHistory, frostnotesHubHref), `/docs/apps/lodge Release changes must link the Frostnotes runtime caveat at ${frostnotesHubHref}.`);
for (const [section, text] of [["/docs/apps/frostnotes hub installation", notesHubInstall], ["/docs/apps/lodge Status", lodgeStatus]]) {
  assert(text.includes("The v0.8.0 editor has not been run on a published lodge release"), `${section} must say that the v0.8.0 editor has no published-Lodge runtime verification.`);
}
assert(notesHubInstall.includes("Its packaged preview used a development gateway."), "/docs/apps/frostnotes hub installation must keep the v0.8.0 development-gateway caveat.");

// The Lodge Status asset must be the Debian file of the guide's follows tag.
// Other sections may cite older assets and the X.Y.Z example.
const lodgeFollows = await readGuideFollows("lodge", "v0.7.1");
const lodgeStatusAsset = `frostyard-lodge_${lodgeFollows.tag.slice(1)}_amd64.deb`;
const lodgeStatusAssets = [...lodgeStatus.matchAll(/\bfrostyard-lodge_\d+\.\d+\.\d+_amd64\.deb\b/g)].map(([name]) => name);
assert(lodgeStatusAssets.length === 1, `/docs/apps/lodge Status must name exactly 1 current Debian asset; found ${lodgeStatusAssets.length}.`);
assert(lodgeStatusAssets[0] === lodgeStatusAsset, `/docs/apps/lodge Status names ${lodgeStatusAssets[0]}; use ${lodgeStatusAsset} from follows ${lodgeFollows.tag}.`);

// Wait advice is obsolete wherever it lands in either article body, not only in
// the two sections checked above. The v0.6.1 fallback and the untested-runtime
// wording do not match these patterns.
const obsoleteWaitAdvice = [
  /\bhold off until\b[^.]*\b(?:lodge|Notes editor)\b/i,
  /\bwait(?:s|ing)? (?:for|until)\b[^.]*\b(?:lodge|WebAssembly|Notes editor)\b/i,
  /\bno (?:published|released) lodge (?:release|build) (?:can|supports?|runs?)\b/i,
  /\buntil (?:a )?(?:newer |public |published |future )*lodge (?:release|build) (?:adds|supports|can run)\b/i,
];
for (const [route, page] of [["/docs/apps/lodge", lightHtml.lodge], ["/docs/apps/frostnotes", lightHtml.frostnotes]]) {
  for (const pattern of obsoleteWaitAdvice) {
    const match = page.bodyText.match(pattern);
    assert(!match, `${route} must not tell readers to wait for a lodge release (${JSON.stringify(match?.[0])}); lodge v0.7.0 and later permit WebAssembly in app frames.`);
  }
}
assertSections("/docs/apps/frostnotes", lightHtml.frostnotes.html, ["limits"]);
const notesLimits = textOf(lightHtml.frostnotes.bodyHtml.split('<h2 id="limits"')[1].split('<h2')[0]);
assert(notesLimits.includes("Back up ~/.var/app/org.frostyard.Frostnotes/ before you install a newer Flatpak.") && notesLimits.includes("An older notesd refuses to open a database with a newer schema.") && notesLimits.includes("v0.6.0 cannot open the database after v0.7.0 has run."), "/docs/apps/frostnotes Limits must preserve backup and downgrade warnings.");
assertCites("/docs/apps/frostnotes Sources", lightHtml.frostnotes.sourcesHtml, "https://github.com/frostyard/frostnotes/blob/83fb2a5ff5c3adf4e60048ab7a5ff7d0e49600b4", ["internal/store/migrations/0007_sync_pushes_refused.sql"]);
assertCites("/docs/apps/frostnotes Sources", lightHtml.frostnotes.sourcesHtml, "https://github.com/frostyard/lodge/blob/6217d07b950f1a44517495711a56493fed766976", ["internal/gateway/headers.go#L65-L78"], "the lodge v0.6.1 peeled commit ");
for (const route of ["lodge", "frostnotes"]) {
  assert(lightHtml[route].text.includes("The system extension carries its own version"), `/docs/apps/${route} must state that the system extension carries its own version, independent of the release pin.`);
}
assert(lightHtml.lodge.text.includes("is retired since 2026-11-15") && lightHtml.lodge.text.includes("stay as notes in Frostnotes"), "/docs/apps/lodge must say that frostread is retired and that its saved articles stay as notes.");
// readd is a system extension on a Frostyard image: Updex removes it, not apt (frostyard-org#127).
assert(/On a Frostyard image, run\s+sudo updex features disable readd --now --force\s*, then reboot\./.test(lightHtml.lodge.text) && !/\bapt(-get)? (remove|purge)\b/.test(lightHtml.lodge.text), "/docs/apps/lodge must remove readd with Updex on a Frostyard image, never with apt.");
// After the image update, base has no sysupdate.readd.d: Updex no longer knows
// the feature, and only removing the files ends the merge (snosi#1314).
assert(/feature (?:'|&#39;|&#x27;)readd(?:'|&#39;|&#x27;) not found/.test(lightHtml.lodge.text) && lightHtml.lodge.text.includes("sudo rm -f /var/lib/extensions/readd.raw /var/lib/extensions.d/readd.raw /var/lib/extensions.d/readd_*") && lightHtml.lodge.text.includes("/var/lib/frostread") && lightHtml.lodge.html.includes("https://github.com/frostyard/snosi/blob/main/docs/design/sysexts.md#readd-retired"), "/docs/apps/lodge must give the readd removal after the image update (feature not found, rm of the extension files), say what stays, and link snosi's readd (retired) section.");
{
  // flatpak-index#20 drops the retired frostread from the Frostyard Flatpak remote.
  const getSoftware = await readRoute("/docs/get-software");
  const sourcesAt = getSoftware.indexOf('id="sources"');
  const bodyText = textOf(getSoftware.slice(0, sourcesAt));
  assert(sourcesAt !== -1 && /own Flatpak remote has 3 apps/.test(bodyText) && !/frostread/i.test(bodyText), "/docs/get-software must name the 3 apps of the Frostyard Flatpak remote and not frostread.");
}
assert(lightHtml.lodge.text.includes("On a Frostyard image, enable the lodge system extension") && lightHtml.lodge.text.includes("/usr is read-only on a Frostyard image."), "/docs/apps/lodge must state the lodge extension and the /usr limit.");
assert(lightHtml.frostmail.html.includes('href="/docs/apps/lodge/"') && lightHtml.frostnotes.html.includes('href="/docs/apps/lodge/"'), "/docs/apps/frostmail and /docs/apps/frostnotes must link the lodge page.");
assert(lightHtml.frostnotes.text.includes("The hub moved behind lodge on 2026-10-26"), "/docs/apps/frostnotes must say that the hub moved behind lodge.");
assert(!lightHtml.frostnotes.text.includes("moving behind lodge"), "/docs/apps/frostnotes must not say that the hub is still moving behind lodge.");
for (const [route, doc] of [
  ["lodge", "lodge/blob/main/packaging/README.md"],
  ["porter", "porter/blob/main/packaging/README.md"],
]) {
  for (const section of ["update", "roll-back"]) {
    assert(lightHtml[route].html.includes(`https://github.com/frostyard/${doc}#${section}`), `/docs/apps/${route} must link the canonical ${section} section of ${doc}.`);
  }
}
const extensionForApp = { lodge: "lodge", porter: "porterd" };
for (const [route, extension] of Object.entries(extensionForApp)) {
  const path = `/docs/apps/${route}`;
  const page = lightHtml[route];
  assert(page.html.includes('id="update-and-roll-back"'), `${path} must render the "update-and-roll-back" section.`);
  assert(page.html.includes(`href="/docs/sysexts/${extension}/#update-roll-back-and-remove"`), `${path} must link /docs/sysexts/${extension}/#update-roll-back-and-remove.`);
  assert(page.text.includes("not in the Frostyard APT repository"), `${path} must say that the release .deb is not in the Frostyard APT repository.`);
}
assert(lightHtml.porter.html.includes("https://github.com/frostyard/porter/blob/main/README.md#limits"), "/docs/apps/porter must link the canonical Limits section.");
assert(!lightHtml.lodge.text.includes("proposed plan"), "/docs/apps/lodge must not call the accepted sysext plan proposed.");
assert(lightHtml.frostmail.bodyText.includes("The Linux Flatpak starts the Frostmail desktop client in a Wails window by default."), "/docs/apps/frostmail must name the Wails client as the Linux Flatpak default.");
assertSections("/docs/apps/frostmail", lightHtml.frostmail.html, ["server-package", "limits"]);
const mailLimits = textOf(lightHtml.frostmail.bodyHtml.split('<h2 id="limits"')[1].split('<h2')[0]);
assert(mailLimits.includes("Back up ~/.var/app/org.frostyard.Frostmail/ before you install a newer Flatpak.") && mailLimits.includes("An older maild refuses to open a database with a newer schema."), "/docs/apps/frostmail Limits must advise a backup before upgrading the Flatpak and explain why.");
assert(lightHtml.frostmail.bodyText.includes("frostyard-maild_0.13.0_amd64.deb") && lightHtml.frostmail.bodyText.includes("It does not install the desktop client."), "/docs/apps/frostmail must distinguish the v0.13.0 server .deb from the desktop Flatpak.");
assert(lightHtml.frostmail.bodyText.includes("MyGo client was removed in v0.11.0") && lightHtml.frostmail.bodyText.includes("NSGo client’s web build for lodge"), "/docs/apps/frostmail must describe the removal of MyGo and the NSGo web build in the server package.");
assert(lightHtml.frostmail.bodyText.includes("no Windows installer ships in v0.13.0, and the installer build is suspended") && lightHtml.frostmail.bodyText.includes("make nsgo-build-windows") && lightHtml.frostmail.bodyText.includes("It builds no installer"), "/docs/apps/frostmail must say that no Windows installer ships in v0.13.0, that the installer build is suspended, and that the supported Windows target builds the client executable and no installer.");
assert(lightHtml.frostmail.bodyHtml.includes('href="https://github.com/frostyard/frostmail/releases"'), "/docs/apps/frostmail must link the canonical release history.");
assert(!lightHtml.frostmail.text.includes("A real mail store moved"), "/docs/apps/frostmail must not report one deployment's move as a project status fact.");
assert(lightHtml.frostmail.bodyHtml.includes('href="https://github.com/frostyard/flatpak-index/blob/main/README.md#install"'), "/docs/apps/frostmail must link the Frostyard Flatpak remote install steps.");
assert(lightHtml.frostnotes.bodyHtml.includes('href="https://github.com/frostyard/flatpak-index/blob/main/README.md#install"') && lightHtml.frostnotes.bodyText.includes("per-user Flathub setup"), "/docs/apps/frostnotes must link the canonical Flatpak install steps and mention per-user Flathub setup.");

const nsl = await readRoute("/docs/tools/nsl");
const nslText = textOf(nsl);
const { bodyHtml: nslBodyHtml, sourcesHtml: nslSources } = splitReleasePage("/docs/tools/nsl", nsl);
const nslBodyText = textOf(nslBodyHtml.replace(/<pre\b[^>]*>[\s\S]*?<\/pre>/gi, " "));
assert(nslBodyText.includes("This guide follows nsl v0.14.0; the full documentation is at"), "/docs/tools/nsl must follow nsl v0.14.0.");
assertSections("/docs/tools/nsl", nsl, [
  "before-you-start",
  "install",
  "create-your-first-machine",
  "machines",
  "everyday-tasks",
  "update-and-remove",
  "igloo",
  "troubleshooting",
  "problem-records",
  "see-also",
  "sources",
]);
assert(nslBodyText.includes("The Debian 13 and Fedora 44 machine images ship with cloud-init disabled."), "/docs/tools/nsl must say that the Debian 13 and Fedora 44 machine images ship with cloud-init disabled.");
assert(nslBodyText.includes("nsl v0.14.0 has no --cloud-init option."), "/docs/tools/nsl must say that nsl v0.14.0 has no --cloud-init option.");
const nslSourceBase = "https://github.com/frostyard/nsl/blob/da1013df9a076eb1bd1745633e48ca6f7e639734";
assertCites("/docs/tools/nsl", nslSources, nslSourceBase, [
  "README.md",
  "site/content/getting-started/install.md",
  "site/content/getting-started/first-machine.md",
  "site/content/reference/machine-images.md",
  "docs/specs/machine-images.md",
  "docs/specs/provisioning.md",
  "site/content/reference/limits.md",
  "site/content/guides/isolated.md",
  "site/content/guides/host-files.md",
  "site/content/guides/storage.md",
  "site/content/concepts/how-it-works.md",
  "site/content/reference/configuration.md",
  "main.go",
  "config.go",
  "machines.go",
  "internal/protocol/protocol.go",
  "docs/adr/0023-local-problem-records.md",
]);
assertCites("/docs/tools/nsl", nsl, "https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9", ["mkosi.images/base/mkosi.conf", "shared/packages/snow/mkosi.conf"], "snosi ");
assert(nsl.includes("https://github.com/frostyard/firn/blob/11133e6b801fc68a7490742244aa87e0313a8acd/internal/catalog/catalog.go"), "/docs/tools/nsl must cite the Firn default groups.");
assert(nslText.includes("systemd-nspawn containers in one shared"), "/docs/tools/nsl must say that machines are systemd-nspawn containers in the shared VM.");
assert(nslText.includes("nsl boots that VM with systemd-vmspawn"), "/docs/tools/nsl must say that nsl boots the VM with systemd-vmspawn.");
for (const url of [
  "https://frostyard.github.io/nsl/concepts/how-it-works/",
  "https://frostyard.github.io/nsl/guides/machines/#create-a-machine",
  "https://frostyard.github.io/nsl/guides/machines/#remove-a-machine",
  "https://frostyard.github.io/nsl/guides/storage/#grow-the-data-disk",
  "https://frostyard.github.io/nsl/guides/isolated/",
  "https://frostyard.github.io/nsl/guides/host-files/",
]) {
  assert(nsl.includes(`href="${url}"`), `/docs/tools/nsl must link ${url}.`);
}
assert(nslText.includes("nsl sends nothing over the network"), "/docs/tools/nsl must say that nsl sends no problem records.");
assert(nslText.includes("writes a record to your local systemd journal"), "/docs/tools/nsl must say that nsl writes problem records to the local journal.");
assert(nsl.includes('href="/privacy/problem-reports/"'), "/docs/tools/nsl must link the problem reports privacy page.");
assert(nslText.includes("To learn why nsl keeps them local, read nsl ADR-0023"), "/docs/tools/nsl must point the reader to nsl ADR-0023 from the problem records section.");
assert(nsl.includes('href="https://frostyard.github.io/nsl/reference/limits/#problem-records"'), "/docs/tools/nsl must link nsl's problem records reference.");
assert(nslText.includes("idle_timeout = 0"), "/docs/tools/nsl must say how to turn off the idle stop.");
assert(nslText.includes("$XDG_CONFIG_HOME/nsl/nsl.conf"), "/docs/tools/nsl must give the nsl.conf path under XDG_CONFIG_HOME.");
assert(nsl.includes('href="https://frostyard.github.io/nsl/reference/machine-images/"'), "/docs/tools/nsl must link the nsl machine images reference.");
assert(nslText.includes("Firn does not add your user to it"), "/docs/tools/nsl must state that Firn does not add the user to kvm.");
assert(nsl.includes('data-code="sudo usermod -aG kvm'), "/docs/tools/nsl must give the kvm group command.");
assert(nsl.includes("brew install --cask frostyard/tap/nsl"), "/docs/tools/nsl must give the Homebrew install command.");
assert(nsl.includes("brew upgrade --cask frostyard/tap/nsl"), "/docs/tools/nsl must give the Homebrew upgrade command.");
assert(nsl.includes('href="/docs/tools/igloo/"'), "/docs/tools/nsl must link the Igloo page.");
assert(nsl.includes("https://frostyard.github.io/nsl/guides/desktop/#add-an-application-to-the-menu"), "/docs/tools/nsl must link the Desktop applications guide.");
assert(nslText.includes("nsl app add"), "/docs/tools/nsl must explain nsl app add.");
assert(nslSources.includes(`${nslSourceBase}/site/content/guides/desktop.md`), "/docs/tools/nsl must cite site/content/guides/desktop.md at the v0.14.0 pin.");

const igloo = await readRoute("/docs/tools/igloo");
const iglooText = textOf(igloo);
assert(igloo.includes('href="https://github.com/frostyard/igloo/releases/tag/v51.1">Igloo v51.1</a>'), "/docs/tools/igloo must link the v51.1 release.");
assertSections("/docs/tools/igloo", igloo, [
  "before-you-start",
  "install",
  "use-igloo",
  "update-and-remove",
  "troubleshooting",
  "see-also",
  "sources",
]);
assertCites("/docs/tools/igloo", igloo, "https://github.com/frostyard/igloo/blob/0cc70a29a8d76d3ca890017474771d45281c2152", ["README.md", "org.frostyard.Igloo.json", "agent/ptyxis-nsl.c", "docs/design/nsl-integration.md", "docs/adr/0003-rename-the-application-id.md"]);
assert(igloo.includes("https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/shared/snow/tree/etc/flatpak/remotes.d/flathub.flatpakrepo"), "/docs/tools/igloo must cite the Snow Flathub remote.");
assert(iglooText.includes("nsl 0.8.0 or later"), "/docs/tools/igloo must state the nsl 0.8.0 requirement.");
assert(iglooText.includes("The Flatpak does not bundle nsl"), "/docs/tools/igloo must state that the Flatpak does not bundle nsl.");
assert(igloo.includes('data-code="flatpak remote-add --user --if-not-exists frostyard'), "/docs/tools/igloo must give the per-user Frostyard remote command.");
assert(igloo.includes('data-code="flatpak install --user frostyard org.frostyard.Igloo"'), "/docs/tools/igloo must give the per-user install command.");
assert(!iglooText.includes("flatpak install --user frostyard io.github.frostyard.Igloo") && !iglooText.includes("flatpak uninstall io.github.frostyard.Igloo"), "/docs/tools/igloo must install and remove the application ID org.frostyard.Igloo (igloo ADR-0003).");
assert(iglooText.includes("Grow the Shared VM’s Disk…") && /in an isolated machine['’]s menu/.test(iglooText), "/docs/tools/igloo must name both igloo#27 controls: Grow the Shared VM’s Disk… under Host and Grow Disk… in an isolated machine's menu (igloo v51.1).");
assert(iglooText.includes("with Import…") && !iglooText.includes("Import Machine…"), "/docs/tools/igloo must name the Machines page import button Import… (igloo v51.1 src/ptyxis-machines-page.ui); Import Machine is only the dialog title.");
assert(iglooText.includes("Check Again"), "/docs/tools/igloo must mention the Check Again button.");
assert(igloo.includes('href="/docs/tools/nsl/"'), "/docs/tools/igloo must link the nsl page.");
for (const [route, pageText] of [
  ["/docs/apps/frostmail", lightHtml.frostmail.text],
  ["/docs/apps/frostnotes", lightHtml.frostnotes.text],
  ["/docs/tools/igloo", iglooText],
]) {
  assert(!pageText.includes("flatpak remote-add --if-not-exists frostyard") && !pageText.includes("flatpak install frostyard "), `${route} must teach the per-user Frostyard remote (flatpak-index README.md, Install apps).`);
  if (route === "/docs/tools/igloo") {
    assert(pageText.includes("flatpak remote-add --user --if-not-exists flathub"), `${route} must give the per-user Flathub remote command.`);
  }
}

const chairlift = await readRoute("/docs/tools/chairlift");
const chairliftText = textOf(chairlift);
assertSections("/docs/tools/chairlift", chairlift, [
  "which-images-have-it",
  "open-it",
  "what-each-page-does",
  "first-login-setup",
  "everyday-tasks",
  "install-on-another-system",
  "troubleshooting",
  "see-also",
  "sources",
]);
assertCites("/docs/tools/chairlift", chairlift, "https://github.com/frostyard/chairlift/blob/3f77c74692dc10d9ee4b536eb13afa87c09a2964", ["README.md", "docs/index.md", "docs/reference.md", "CONFIG.md", "config.yml", "docs/design/overview.md", "docs/design/package-managers.md", "docs/design/frostui.md", ".goreleaser.yaml", "go.mod"]);
assertCites("/docs/tools/chairlift", chairlift, "https://github.com/frostyard/chairlift/blob/1cf6c02252aa9d36e0b4d8aca892502cf39844c4", ["docs/adr/0017-mygo-command-center-window.md", "internal/views/system.go", "internal/views/pageview/pageview.go", "internal/views/actionmsg/actionmsg.go", "internal/views/flatpakstatus/flatpakstatus.go", "internal/homebrew/trust.go"]);
assertCites("/docs/tools/chairlift", chairlift, "https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9", ["shared/packages/snow/mkosi.conf", "shared/packages/sundog/mkosi.conf"], "snosi ");
assertCites("/docs/tools/chairlift", chairlift, "https://github.com/frostyard/chairlift/blob/514660274f1e3649af5dbc3d2a085affc2a213e8", ["docs/index.md", "docs/reference.md", "docs/design/overview.md", "docs/design/package-managers.md", "config.yml#L12-L16", "CONFIG.md#L71-L77", "internal/views/overview.go#L21-L29", "internal/views/overview.go#L268-L306", "go.mod#L3-L12"]);
assert(chairliftText.includes("This guide follows ChairLift v0.17.2"), "/docs/tools/chairlift must follow ChairLift v0.17.2.");
assert(chairliftText.includes("which uses Updex v2.3.1 for the Features page"), "/docs/tools/chairlift must name its Updex v2.3.1 dependency.");
for (const page of ["Overview", "Updates", "Apps", "Features", "Problems", "Maintenance"]) {
  assert(chairlift.includes(`<td>${page}</td>`), `/docs/tools/chairlift must name the ${page} page of the rail (ChairLift v0.16.0: six pages in the rail).`);
}
assert(chairliftText.includes("Ctrl+K"), "/docs/tools/chairlift must give the command palette shortcut (ChairLift v0.16.0: the window has a command palette).");
assert(chairliftText.includes("chairlift --send-pending-reports"), "/docs/tools/chairlift must give the automatic report command.");
assert(chairlift.includes("https://github.com/frostyard/chairlift/blob/514660274f1e3649af5dbc3d2a085affc2a213e8/CONFIG.md"), "/docs/tools/chairlift must link the configuration reference at v0.17.2.");
assert(/<td>Problems<\/td>\s*<td>From v0\.14\.0\./.test(chairlift) && chairliftText.includes("From v0.15.0, you can also send problem reports"), "/docs/tools/chairlift must list the Problems page, from v0.14.0, and say that v0.15.0 sends reports after you turn reporting on (owner review of frostyard-org#75; ChairLift v0.15.0: reporting is released).");
assert(chairlift.includes("https://github.com/frostyard/chairlift/releases/tag/v0.15.0"), "/docs/tools/chairlift must link the ChairLift v0.15.0 release (ChairLift v0.15.0: reporting is released).");
assert(chairlift.includes("https://github.com/frostyard/chairlift/blob/54124831081796ffdadd4e10644fdc20719bf723/docs/specs/problems-page.md"), "/docs/tools/chairlift must cite the Problems page spec at its pin.");
assert(chairlift.includes("https://github.com/frostyard/chairlift/releases/tag/v0.14.0") && chairliftText.includes("ChairLift release v0.14.0 commit"), "/docs/tools/chairlift must cite the v0.14.0 release for the Problems page.");
assert(!chairliftText.includes("ChairLift does not install new Flatpak apps"), "/docs/tools/chairlift must not say ChairLift installs no Flatpak apps: the first-login setup installs them (frostyard-org#73 review).");
assert(chairliftText.includes("The Apps page does not install new Flatpak apps"), "/docs/tools/chairlift must scope the Bazaar limit to the Apps page (frostyard-org#73 review).");
assert(chairlift.includes('id="update-features"'), '/docs/tools/chairlift must render the "update-features" section.');
assert(chairliftText.includes("waiting for a newer OS image") && chairliftText.includes("needs image &gt;= VERSION"), "/docs/tools/chairlift must explain a feature that waits for a newer OS image.");
assert(chairliftText.includes("and the features that updated, under `Updated:`".replace(/`/g, "")) && chairliftText.includes("every feature updated or was already current, and at least one updated"), "/docs/tools/chairlift must give the success toast only when no feature waits, is held or failed, and name the Updated: list of a mixed outcome (review of frostyard-org#107; ChairLift v0.16.0 actionmsg.go).");
assert(!chairliftText.includes("Flatpak not installed") && !/Install Flatpak, then press Check now/.test(chairliftText), "/docs/tools/chairlift must not show a Flatpak card for a missing Flatpak: ChairLift v0.16.0 leaves an unavailable source out (review of frostyard-org#107).");
assert(chairliftText.includes("If Flatpak is missing, install it, then restart ChairLift") && chairliftText.includes("If Flatpak is installed, the group is set to enabled: false"), "/docs/tools/chairlift must give both causes of a missing Flatpak card: no Flatpak, or flatpak_updates_group turned off (re-review of frostyard-org#107; ChairLift v0.16.0 flatpak.go Source).");
assert(chairliftText.includes("flatpak remote-ls --updates --app --user REMOTE"), "/docs/tools/chairlift must check one remote in one installation (review of frostyard-org#107).");
assert(chairliftText.includes("When no other update can run and no job runs, the Overview headline says Restart to finish"), "/docs/tools/chairlift must say when the Overview headline says Restart to finish (review of frostyard-org#107; ChairLift v0.16.0 heroStateOf).");
assert(!/Restart to finish[^.]*(as its main action|button)/.test(chairliftText) && !chairlift.includes("<strong>Restart to finish</strong>"), "/docs/tools/chairlift must give Restart to finish as the Overview headline, not as a button: ChairLift never restarts the computer (owner review of frostyard-org#107; ChairLift v0.16.0 overview.go).");
assert(chairliftText.includes("The feature toast says activation did not finish") && !chairliftText.includes("The feature toast says Extensions merged"), "/docs/tools/chairlift must quote the part that both activation toasts share: Extensions merged and Features merged (owner review of frostyard-org#107; ChairLift v0.16.0 actionmsg.go).");
assert(chairliftText.includes("do not turn off or unplug the computer during the update, and keep the power connected") && !chairliftText.includes("do not unplug the device"), "/docs/tools/chairlift must give the firmware dialog's warning about the computer, not the device (owner review of frostyard-org#107; ChairLift v0.16.0 pageview.go).");
assert(chairliftText.includes("It sends nothing, and says why, for example when reporting is off"), "/docs/tools/chairlift must not give the cases where --send-pending-reports sends nothing as a complete list (owner review of frostyard-org#107; ChairLift v0.16.0 internal/reporting/cli.go).");
assert(chairliftText.includes("ChairLift v0.17.2 builds with Go 1.27.4"), "/docs/tools/chairlift must name the Go 1.27.4 security fix.");
assert(chairliftText.includes("after an update run that succeeds, each feature that updated") && chairliftText.includes("A failed run or a dry run keeps every item in the list"), "/docs/tools/chairlift must say that only a successful live run takes updated features off the list (cross-review of frostyard-org#118; ChairLift v0.17.1 internal/views/features.go, DryRun and err guard).");
assert(chairliftText.includes("GNOME System Monitor, then KDE System Monitor by default") && chairliftText.includes("It starts the first installed app visible in the desktop menu") && chairliftText.includes("A custom health_group.app_id replaces that order") && chairliftText.includes("With no matching app, the button does not show"), "/docs/tools/chairlift must give the v0.17.2 monitor order, desktop-menu lookup, custom override, and hidden-button fallback.");
assert(chairliftText.includes("/usr/bin/pkexec") && chairliftText.includes("From v0.17.1, the Flatpak card no longer offers an update"), "/docs/tools/chairlift must name the pkexec dependency and the historical OCI Flatpak fix of ChairLift v0.17.x.");
assert(chairliftText.includes("Snow, Snowfield, and Sundog install ChairLift") && chairliftText.includes("Floe does not"), "/docs/tools/chairlift must name the images that have ChairLift.");
assert(chairlift.includes('data-code="chairlift --dry-run"'), "/docs/tools/chairlift must give the dry-run command.");
assert(chairlift.includes('data-code="chairlift --first-run --dry-run"'), "/docs/tools/chairlift must give the first-run dry-run command.");
assert(chairlift.includes('data-code="chairlift-first-run --mark-done"'), "/docs/tools/chairlift must give the mark-done command.");
assert(chairliftText.includes("first-run.done") && chairliftText.includes("snow-first-setup.done"), "/docs/tools/chairlift must name both first-run marker files.");
assert(chairliftText.includes("Snow and Snowfield start it at login. Sundog does not."), "/docs/tools/chairlift must name the images that start the first-login setup (snosi ADR-0028).");
assert(!chairliftText.includes("still start SNOW First Setup"), "/docs/tools/chairlift must not say that Snow still starts SNOW First Setup (snosi ADR-0028).");
assert(chairliftText.includes("Before v0.13.0"), "/docs/tools/chairlift must say that Ctrl+Q did nothing before v0.13.0.");
assert(chairliftText.includes("the system installation could not be checked") && chairliftText.includes("Could not check for updates"), "/docs/tools/chairlift must describe per-installation Flatpak failures.");
assert(chairlift.includes("https://github.com/frostyard/chairlift/blob/7aada596112fb0ed833a5ed99b7c62c5f4411b4c/docs/adr/0014-first-run-mode.md"), "/docs/tools/chairlift must link the first-run ADR at the v0.13.0 commit.");
assert(chairliftText.includes("/etc/chairlift/config.yml"), "/docs/tools/chairlift must name the administrator config file.");
assert(chairliftText.includes("Trust is per user and needs no password"), "/docs/tools/chairlift must state that tap trust needs no password.");
assert(chairliftText.includes("frostyard-chairlift-system-integration"), "/docs/tools/chairlift must warn about the system-integration package.");
assert(chairlift.includes('href="/docs/tools/updex/"'), "/docs/tools/chairlift must link the Updex page.");
assert(chairlift.includes('href="/docs/sysexts/manage/"'), "/docs/tools/chairlift must link the manage page.");
assert(chairlift.includes('id="install-a-firmware-update"'), "/docs/tools/chairlift must render the install-a-firmware-update heading.");
assert(chairliftText.includes("firmware_updates_group"), "/docs/tools/chairlift must explain firmware_updates_group.");
assert(chairlift.includes("https://github.com/frostyard/chairlift/blob/64245bc9852c4171e9b55b46048d8cf64e7a0f47/docs/adr/0012-firmware-updates-use-fwupds-own-polkit.md"), "/docs/tools/chairlift must cite the firmware PolicyKit ADR.");

const firnPath = "/docs/tools/firn";
const firnRepo = "https://github.com/frostyard/firn";
const firnTag = "v0.13.1";
const firnCommit = "d0a7f07ea20596a1e69b1609a5078cc65907866a";
const firnKioskTag = "v0.13.0";
const firnKioskCommit = "92baf6ec4c72d68811575b685c82a62443c06803";
const firn = await readRoute(firnPath);
const firnText = textOf(firn);
const { bodyHtml: firnBody, sourcesHtml: firnSources } = splitReleasePage(firnPath, firn);
const firnBodyText = textOf(firnBody);
const firnFollows = readFollows(await readFile(new URL("src/content/docs/docs/tools/firn.md", buildRoot), "utf8"));
assert(firnFollows?.repo === "frostyard/firn" && firnFollows.tag === firnTag, `${firnPath} follows metadata must name frostyard/firn at ${firnTag}.`);
// The guide sentence is checked before Sources so a Historical sources entry for v0.13.0 cannot satisfy it.
assert(firnBodyText.includes(`This guide follows Firn ${firnTag}.`), `${firnPath} must render "This guide follows Firn ${firnTag}." before Sources.`);
assert(!firnBodyText.includes("This guide follows Firn v0.13.0"), `${firnPath} must not keep the v0.13.0 guide sentence before Sources.`);
// v0.13.0 introduces kiosk mode, and the reader sentence keeps that threshold.
assert(firnBodyText.includes("On installer media that include firn-gui v0.13.0 or later, you can run firn-gui --kiosk for kiosk mode."), `${firnPath} must keep the v0.13.0 kiosk threshold in the prose.`);
assert(!/firn-gui v0\.13\.[1-9] or later/.test(firnBodyText), `${firnPath} must not raise the kiosk threshold above v0.13.0.`);
assert(firnText.includes("firn-gui --kiosk"), `${firnPath} must give the opt-in kiosk command.`);
assert(hasAnchorHref(firn, "https://frostyard.github.io/firn/guides/graphical-installer/#kiosk-mode"), `${firnPath} must link the canonical kiosk guide.`);
// Sources holds exactly one Historical sources heading; the current release and
// the historical kiosk introduction are cited on their own side of it.
const firnSourceParts = firnSources.split(/<h3 id="historical-sources"(?=[\s>])/);
assert(firnSourceParts.length === 2, `${firnPath} Sources must render exactly 1 "historical-sources" heading; found ${firnSourceParts.length - 1}.`);
const [firnCurrentSources, firnHistoricalSources] = firnSourceParts;
assertOneAnchor(firnCurrentSources, `${firnRepo}/releases/tag/${firnTag}`, `${firnPath} current Sources`);
assertOneAnchor(firnCurrentSources, `${firnRepo}/tree/${firnCommit}`, `${firnPath} current Sources`);
for (const source of [
  "cmd/firn/install.go#L49-L148",
  "cmd/firn/root.go#L81-L87",
  "internal/recipe/validate.go#L15-L24",
  "internal/recipe/validate.go#L97-L121",
  "internal/tui/wizard_pages.go#L546-L570",
]) {
  assertOneAnchor(firnCurrentSources, `${firnRepo}/blob/${firnCommit}/${source}`, `${firnPath} current Sources`);
}
assert(!firnCurrentSources.includes(firnKioskCommit) && !firnCurrentSources.includes(`releases/tag/${firnKioskTag}`), `${firnPath} current Sources must not carry the v0.13.0 release, commit or kiosk citations.`);
assertOneAnchor(firnHistoricalSources, `${firnRepo}/releases/tag/${firnKioskTag}`, `${firnPath} historical Sources`);
assertOneAnchor(firnHistoricalSources, `${firnRepo}/tree/${firnKioskCommit}`, `${firnPath} historical Sources`);
for (const source of [
  "site/content/guides/graphical-installer.md#kiosk-mode",
  "gui/cmd/firn-gui/main.go#L50",
  "gui/internal/installer/app.go#L262-L297",
  "gui/internal/installer/installpage.go#L216-L275",
]) {
  assertOneAnchor(firnHistoricalSources, `${firnRepo}/blob/${firnKioskCommit}/${source}`, `${firnPath} historical Sources`);
}
assert(!firnHistoricalSources.includes(firnCommit) && !firnHistoricalSources.includes(`releases/tag/${firnTag}`), `${firnPath} historical Sources must not carry the v0.13.1 release, commit or source citations.`);

const intuneme = await readRoute("/docs/tools/intuneme");
const intunemeText = textOf(intuneme);
assertSections("/docs/tools/intuneme", intuneme, [
  "before-you-start",
  "install",
  "enroll-your-device",
  "every-day",
  "options",
  "what-the-helper-can-do",
  "upgrade",
  "remove",
  "troubleshooting",
  "problem-records",
  "see-also",
  "sources",
]);
assertCites("/docs/tools/intuneme", intuneme, "https://github.com/frostyard/intuneme/blob/83c197ce5f77fc565ce6952ec3f97e746faabb4f", ["README.md", "SECURITY.md", "site/getting-started/quick-start.md", "site/user-guide/upgrading.md", "site/troubleshooting.md", "site/reference/problem-records.md", "site/reference/helper-security.md", "docs/adr/0003-record-problems-with-std-problems.md"]);
assertCites("/docs/tools/intuneme", intuneme, "https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9", ["shared/packages/snow/mkosi.conf", "shared/packages/sundog/mkosi.conf"], "snosi ");
assert(intunemeText.includes("This guide follows intuneme v0.25.0"), "/docs/tools/intuneme must follow intuneme v0.25.0.");
assert(!intunemeText.includes("intuneme version") && intunemeText.includes("intuneme --version"), "/docs/tools/intuneme must check the version with intuneme --version: intuneme v0.25.0 has no version subcommand.");
assert(intunemeText.includes("image signature check failed"), "/docs/tools/intuneme must name the image signature check error (intuneme v0.25.0).");
assert(intunemeText.includes("writes a record to your local systemd journal") && intunemeText.includes("intuneme sends nothing over the network"), "/docs/tools/intuneme must say that problem records stay in the local journal.");
assert(intuneme.includes('href="https://frostyard.github.io/intuneme/reference/problem-records/"'), "/docs/tools/intuneme must link intuneme's problem records reference.");
assert(intuneme.includes('href="/privacy/problem-reports/"'), "/docs/tools/intuneme must link the problem reports privacy page.");
assert(intunemeText.includes("To learn why intuneme keeps them local, read intuneme ADR-0003"), "/docs/tools/intuneme must point the reader to intuneme ADR-0003 from the problem records section.");
assert(intunemeText.includes("Snow, Snowfield, and Sundog already include the frostyard-intuneme package") && intunemeText.includes("Floe does not"), "/docs/tools/intuneme must name the images that have intuneme.");
for (const command of ["intuneme init", "intuneme start", "intuneme open portal", "intuneme recreate", "intuneme destroy --all"]) {
  assert(intuneme.includes(`data-code="${command}`), `/docs/tools/intuneme must give the command ${command}.`);
}
assert(intuneme.includes("https://frostyard.github.io/intuneme/user-guide/broker-proxy/"), "/docs/tools/intuneme must link the broker proxy guide.");
assert(intunemeText.includes("A root shell in the container needs a password"), "/docs/tools/intuneme must state the helper limits.");
assert(intuneme.includes("https://frostyard.github.io/intuneme/reference/configuration/#container-hostname"), "/docs/tools/intuneme must link the Container hostname guide.");
assert(intunemeText.includes("--disable-gpu-sandbox"), "/docs/tools/intuneme must explain the unsupported Edge flag.");

const clix = await readRoute("/docs/tools/clix");
const { bodyHtml: clixBody, sourcesHtml: clixSources } = splitReleasePage("/docs/tools/clix", clix);
// Only the upgrade section may carry the install command, the expected go list
// output and the API link; Sources comes after it.
const clixUpgrade = clixBody.split(/<h2 id="add-or-upgrade-the-go-module"(?=[\s>])/)[1] ?? "";
assert(clixUpgrade.length > 0, "/docs/tools/clix must render the \"add-or-upgrade-the-go-module\" section before Sources.");
// The whole shell block, with an exact command boundary: the v0.5.2 command
// followed by the terminal's command separator, then go list.
assert(clixUpgrade.includes('data-code="go get github.com/frostyard/clix@v0.5.2\u007fgo list -m github.com/frostyard/clix"'), "/docs/tools/clix must give exactly the v0.5.2 module install and upgrade commands.");
assert(/Check that go list shows github\.com\/frostyard\/clix v0\.5\.2 \./.test(textOf(clixUpgrade)), "/docs/tools/clix must state exactly the go list module version v0.5.2.");
assert(clixUpgrade.includes('href="https://pkg.go.dev/github.com/frostyard/clix@v0.5.2"'), "/docs/tools/clix must link exactly the v0.5.2 API reference from the upgrade section.");
assert(clixSources.includes('href="https://github.com/frostyard/clix/releases/tag/v0.5.2"'), "/docs/tools/clix Sources must link exactly the v0.5.2 release.");
assertCites("/docs/tools/clix Sources", clixSources, "https://github.com/frostyard/clix/blob/c93d1adaa7ea7d3fc1821a576305b7df68cbd3e0", ["go.mod", "README.md"], "the v0.5.2 peeled commit ");

const catalog = JSON.parse(await readFile(new URL("src/data/extensions.json", buildRoot), "utf8"));
const catalogDate = catalog.updatedAt.slice(0, 10);
// The catalog entry of a guide page; the page must have one.
function catalogEntry(page) {
  const entry = catalog.extensions.find((item) => item.name === page.name);
  assert(entry, `${page.route} must have a matching entry in the checked catalog.`);
  return entry;
}

// The catalog snapshot component of a guide page.
function assertSnapshot(route, html, entry) {
  assert(html.includes("In the extension catalog"), `${route} must render the catalog snapshot component.`);
  assert(html.includes(`>${escapeHtml(entry.label)}</dd>`), `${route} must render the escaped snapshot label.`);
  assert(html.includes(snapshotVersionMarkup(entry.version)), `${route} must render the snapshot version with the expected markup.`);
  assert(html.includes(catalogDate), `${route} must render the catalog snapshot date.`);
}

const catalogComponent = await readFile(new URL("src/components/ExtensionSnapshot.astro", buildRoot), "utf8");
assert(!catalogComponent.includes("set:html"), "ExtensionSnapshot must not render catalog values as raw HTML.");
assert(catalogComponent.includes("{entry.label}") && catalogComponent.includes("{entry.version}"), "ExtensionSnapshot must render catalog values as escaped expressions.");

const catalogPage = await readRoute("/docs/sysexts");
for (const entry of catalog.extensions) {
  assert(catalogPage.includes(`>${escapeHtml(entry.label)}</td>`), `/docs/sysexts must render the escaped catalog label for ${entry.name}.`);
  assert(catalogPage.includes(`>${escapeHtml(entry.name)}</code>`), `/docs/sysexts must render the escaped component name for ${entry.name}.`);
  const listedVersion = entry.version ? `>${escapeHtml(entry.version)}</code>` : ">No version listed</td>";
  assert(catalogPage.includes(listedVersion), `/docs/sysexts must render the listed version for ${entry.name}.`);
}
assert(catalogPage.includes(catalogDate), "/docs/sysexts must render the catalog snapshot date.");
for (const href of ["/docs/sysexts/dev/", "/docs/sysexts/docker/", "/docs/sysexts/incus/", "/docs/sysexts/k3s/", "/docs/sysexts/nix/", "/docs/sysexts/tailscale/", "/docs/sysexts/vscode/"]) {
  assert(catalogPage.includes(`href="${href}"`), `/docs/sysexts must link the guide ${href}.`);
}
assert(catalogPage.includes("sudo updex features enable"), "/docs/sysexts must use the current Updex enable syntax.");
assert(catalogPage.includes('href="/docs/sysexts/manage/"'), "/docs/sysexts must link the lifecycle guide instead of repeating its steps.");
assert(!catalogPage.includes("--force"), "/docs/sysexts must not keep a second removal instruction set.");
const catalogList = await readFile(new URL("src/components/ExtensionCatalog.astro", buildRoot), "utf8");
assert(!catalogList.includes("set:html"), "ExtensionCatalog must not render catalog values as raw HTML.");

// Docker, Incus, Tailscale (sysextPages) and Nix (commandPages) set EXTENSION_RELOAD_MANAGER=1.
function checkRemovalReloadAndLabRuns(route, html, text) {
  // updex disable --now runs a plain systemd-sysext unmerge first; the removed extension still sets the key, so the unmerge reloads PID 1.
  assert(text.includes("The unmerge reloads systemd, because the extension sets EXTENSION_RELOAD_MANAGER=1") && text.includes("A unit that still runs stays loaded until it stops or the host reboots."), `${route} must state that the unmerge reloads systemd and that a running unit stays loaded.`);
  assert(!text.includes("Until the reboot, systemd can keep the removed units loaded") && !text.includes("only when an extension that stays merged sets"), `${route} must not say that only a remaining extension reloads systemd after a removal.`);
  assert(html.includes("https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/sysext/runner.go"), `${route} must cite sysext/runner.go.`);
  // ADR-0026 dev probe runs (mm4s5, 4hr54) checked only that the revision 5 units load and start.
  assert(!/ran in (a )?lab tests?/.test(text), `${route} must not imply that a lab run tested workloads.`);
  if (route === "/docs/sysexts/incus" || route === "/docs/sysexts/nix") {
    assert(text.includes("units of revision 5 loaded and started"), `${route} must limit the lab result to units that load and start.`);
    assert(html.includes("dev-snow-bootc-lifecycle-mm4s5") && html.includes("dev-snow-bootc-lifecycle-4hr54"), `${route} must name the ADR-0026 lab runs in Sources.`);
  }
}

const sysextPages = [
  {
    route: "/docs/sysexts/docker",
    snosi: "859f45434aa7960d42b1f7ad35e01f12fd4aafb3",
    name: "docker",
    sources: [
      "mkosi.images/docker/mkosi.conf",
      "mkosi.images/docker/mkosi.finalize",
      "mkosi.images/docker/required-paths.txt",
      "mkosi.images/docker/mkosi.extra/usr/lib/extension-release.d/extension-release.docker",
      "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.docker.d/docker.transfer",
      "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.docker.d/docker.feature",
      "shared/sysext/postoutput/sysext-postoutput.sh",
      "docs/design/sysexts.md",
    ],
    command: "sudo updex features enable docker --now",
  },
  {
    route: "/docs/sysexts/incus",
    // Incus is pinned after snosi#1189 (revision 6 adds the reload setting).
    snosi: "859f45434aa7960d42b1f7ad35e01f12fd4aafb3",
    name: "incus",
    sources: [
      "mkosi.images/incus/mkosi.conf",
      "mkosi.images/incus/mkosi.finalize",
      "mkosi.images/incus/required-paths.txt",
      "mkosi.images/incus/mkosi.extra/usr/lib/extension-release.d/extension-release.incus",
      "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.incus.d/incus.transfer",
      "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.incus.d/incus.feature",
      "mkosi.images/base/mkosi.conf",
      "mkosi.sandbox/etc/apt/sources.list.d/frostyard.sources",
      "shared/sysext/finalize/sysext-no-base-owned.sh",
      "shared/sysext/base-owned-paths.txt",
      "docs/design/sysexts.md",
    ],
    command: "sudo updex features enable incus --now",
  },
  {
    route: "/docs/sysexts/tailscale",
    snosi: "859f45434aa7960d42b1f7ad35e01f12fd4aafb3",
    name: "tailscale",
    sources: [
      "mkosi.images/tailscale/mkosi.conf",
      "mkosi.images/tailscale/mkosi.finalize",
      "mkosi.images/tailscale/required-paths.txt",
      "mkosi.images/tailscale/mkosi.extra/usr/lib/extension-release.d/extension-release.tailscale",
      "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.tailscale.d/tailscale.transfer",
      "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.tailscale.d/tailscale.feature",
      "docs/design/sysexts.md",
      "docs/nbc-to-bootc-migration.md",
    ],
    command: "sudo updex features enable tailscale --now",
  },
];

for (const page of sysextPages) {
  const html = await readRoute(page.route);
  const text = textOf(html);
  const entry = catalogEntry(page);

  assertSections(page.route, html, ["before-you-start", "update", "stop-updates-or-remove", "special-cases", "troubleshooting", "what-ships", "see-also", "sources"]);
  assert(html.includes(`id="choose-${page.name}"`), `${page.route} must render a choice section.`);
  assert(html.includes(`id="enable-${page.name}"`), `${page.route} must render the enable section.`);

  assertSnapshot(page.route, html, entry);
  assert(html.includes("This is not always the"), `${page.route} must state that the listed version is not always the newest.`);
  assert(html.includes(page.command), `${page.route} must use the current Updex enable syntax.`);
  assert(html.includes("refresh_error"), `${page.route} must explain a failed refresh.`);
  assert(html.includes("features check"), `${page.route} must explain read-only update checks.`);
  assert(html.includes("--no-refresh") && html.includes('href="/docs/sysexts/manage/#automatic-updates"'), `${page.route} must distinguish timer staging from interactive refresh and link the automatic updates section.`);
  assert(text.includes("sudo systemctl mask --now updex-update.timer"), `${page.route} must give the host-wide timer opt-out.`);
  assert(!text.includes("sudo updex daemon enable") && !text.includes("switched off. `daemon enable`") && !text.includes("The package ships the timer switched off"), `${page.route} must not repeat the timer commands or say that the timer is off by default.`);
  assert(html.includes('class="copy"'), `${page.route} must render copyable code blocks.`);
  assert(text.includes("%w") && text.includes("%a"), `${page.route} must explain the %w and %a transfer matching.`);
  assert(text.includes("does not prove that setup completed"), `${page.route} must state that a merge does not prove setup completed.`);
  assert(text.includes("unmerges all extensions on the host"), `${page.route} must warn that removal unmerges all extensions.`);
  assert(text.includes("remaining extensions may stay unmerged"), `${page.route} must warn about a failed post-removal refresh.`);
  assert(text.includes("sudo systemd-sysext refresh"), `${page.route} must give the sudo refresh recovery command.`);
  assert(html.includes(`https://github.com/frostyard/snosi/blob/${page.snosi}/mkosi.images/base/mkosi.extra/usr/lib/systemd/system/reload-sysext.service`), `${page.route} must cite reload-sysext.service.`);
  // snosi#1193: the extension sets EXTENSION_RELOAD_MANAGER=1, so a live refresh reloads systemd.
  assert(text.includes("EXTENSION_RELOAD_MANAGER=1"), `${page.route} must state that the extension sets EXTENSION_RELOAD_MANAGER=1.`);
  assert(text.includes("Only the systemd-sysctl replay waits for the next boot"), `${page.route} must limit the deferred sysctl replay to the next boot.`);
  assert(!text.includes("may not have loaded the new units"), `${page.route} must not say that systemd may not have loaded the new units.`);
  assert(!text.includes("(open on 2026-10-30)"), `${page.route} must not cite the open snosi issues.`);
  assert(html.includes("https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/updex/features.go"), `${page.route} must cite updex/features.go.`);
  checkRemovalReloadAndLabRuns(page.route, html, text);
  if (page.route === "/docs/sysexts/incus") {
    assert(html.includes('<code dir="auto">driver: lxc | qemu</code>'), "Incus must render the complete QEMU driver text.");
    assert(html.includes('If only <code dir="auto">lxc</code> is present, the bundled QEMU runtime is not loading.'), "Incus must keep the VM troubleshooting next action.");
    assert(!html.includes("The checked catalog snapshot shows a version ending in"), "Incus must not hard-code the snapshot revision in prose.");
    assert(html.includes("The checked catalog snapshot is generated"), "Incus must state that the snapshot is generated.");
    assert(text.includes("A Base with a different composition"), "Incus must state the Base compatibility limit.");
    assert(text.includes("Build package requests"), "Incus must label the package list as build requests.");
    assert(text.includes("does not promise that every request ships"), "Incus must not imply every request ships.");
    assert(html.includes("repository.frostyard.org/debian/"), "Incus must cite the executable Frostyard APT source.");
    assert(text.includes("Base already ships") && text.includes("holds only what Base does not have"), "Incus must distinguish Base packages from the delta.");
    // snosi#1020: revision 4 drops the Debian QEMU. snosi#1113: revision 5 stops upholding incus-lxcfs.service. snosi#1189: revision 6 adds the reload setting.
    assert(text.includes("SYSEXT_REVISION=6") && !text.includes("can still be revision 3"), "Incus must state that the source builds r6 and must not say the published image can still be r3.");
    assert(text.includes("Since revision 4, the extension ships no Debian QEMU or OVMF") && text.includes("A build guard keeps it so"), "Incus must state that r4 and later ship no Debian QEMU, enforced by a build guard.");
    assert(text.includes("Revision 3 images carried"), "Incus must limit the Debian leftovers to r3 images.");
    assert(text.includes("The setup service pulls in incus-lxcfs.service"), "Incus must state that the setup service pulls in incus-lxcfs.service instead of the target upholding it.");
    assert(text.includes("qemu-kvm") && text.includes("qemu-system-gui") && text.includes("qemu-system-modules-spice") && text.includes("ipxe-qemu"), "Incus must name the r3 Debian leftovers.");
    const incusRequests = text.slice(text.indexOf("Build package requests"), text.indexOf("Version", text.indexOf("Build package requests")));
    assert(incusRequests.includes("librsvg2-common") && !/qemu|ovmf/.test(incusRequests), "Incus must list the r4 build requests without the dropped Debian QEMU packages.");
    assert(!text.includes("QEMU display modules"), "Incus must not claim the extension ships the Debian QEMU display modules.");
    assert(text.includes("/etc/qemu-ifdown , come from Base") || text.includes("come from Base, not from the extension"), "Incus must state that Base owns the QEMU network helpers.");
    assert(text.includes("These Debian leftovers are separate from the bundled"), "Incus must separate delta leftovers from the bundled runtime.");
    assert(!text.includes("remain carried and unused"), "Incus must not repeat the stale blanket carry claim.");
    assert(!text.includes("If the dnsmasq user") && !text.includes("The extension creates the dnsmasq user") && text.includes("comes from Base"), "Incus must say that the dnsmasq user comes from Base, not from the extension (snosi#1111).");
  }
  if (page.route === "/docs/sysexts/tailscale") {
    assert(html.includes("does not authorize the host"), "Tailscale must separate enabling from authorization.");
    assert(html.includes('must be running before <code dir="auto">tailscale up</code>'), "Tailscale must require a working daemon before tailscale up.");
    assert(!html.includes("changes the host's network identity"), "Tailscale must not claim enabling changes the network identity.");
    assert(!html.includes("empty or malformed file"), "Tailscale must not claim an empty environment file prevents startup.");
    assert(text.includes("On a new installation"), "Tailscale must qualify the join path for a new node.");
    assert(text.includes("restored node identity can reconnect without a new authorization") || text.includes("A still-authorized node reconnects without a new authorization"), "Tailscale must state that restored state can reconnect.");
    assert(text.includes("Without that state, the host is a new node"), "Tailscale must keep the new-node path separate.");
    assert(!text.includes("so a later"), "Tailscale must not say restored state needs tailscale up.");
    assert(text.includes("node key expired") && text.includes("administrator removed the node"), "Tailscale must limit re-authorization to the real exceptions.");
    assert(text.includes("remote session through the tailnet can drop immediately"), "Tailscale must warn that a remote session can drop immediately.");
  }

  for (const source of page.sources) {
    assert(html.includes(`https://github.com/frostyard/snosi/blob/${page.snosi}/${source}`), `${page.route} must cite ${source} at snosi ${page.snosi}.`);
  }
  assert(html.includes("https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/specs/cli-reference.md"), `${page.route} must cite the Updex v2.4.1 CLI reference.`);
  assert(html.includes("https://github.com/frostyard/updex/releases/tag/v2.4.1"), `${page.route} must link the Updex v2.4.1 release.`);
  assert(html.includes("Updex v2.4.1 release"), `${page.route} must label the Updex release source.`);
  assert(html.includes("Updex v2.4.1 commit"), `${page.route} must label the Updex commit source.`);
  assert(text.includes("This guide follows Updex v2.4.1"), `${page.route} must state the Updex release it follows.`);
  assert(html.includes("https://github.com/frostyard/updex/pull/445"), `${page.route} must link Updex PR #445.`);
  assert(text.includes("--force"), `${page.route} must explain the --force removal guard.`);
  assert(html.includes("https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/updex/install.go"), `${page.route} must cite updex/install.go.`);
  assert(html.includes("https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/sysext/manager.go"), `${page.route} must cite sysext/manager.go.`);
  assert(!html.includes("d750445daf3fe8c589419749a1ebae9f5eb1eba2"), `${page.route} must not cite the old Updex branch commit.`);
  assert(html.includes(`/var/lib/extensions/${page.name}.raw`), `${page.route} must name the live sysext link.`);
  assert(html.includes(`/var/lib/extensions.d/${page.name}.raw`), `${page.route} must name the removed legacy link.`);
  assert(text.includes("Updex refuses while"), `${page.route} must state that Updex refuses removal of a merged extension without --force.`);
  assert(!text.includes("does not have this check yet"), `${page.route} must not say that the released Updex lacks the removal guard.`);
  assert(!text.includes("Updex v2.0.4 and later have this check") && !text.includes("Updex v2.0.3 and older do not"), `${page.route} must not carry the superseded Updex v2.0.3 and v2.0.4 removal-guard limit.`);
  assert(text.includes("Removing requires --force and a reboot to take effect"), `${page.route} must quote the refusal message for a merged extension.`);
  assert(!text.includes("they remove the extension at once"), `${page.route} must not carry the superseded older-Updex removal text.`);
  assert(!text.includes("updex catalog remove has the same check"), `${page.route} must not claim the catalog remove guard for an image feature.`);
  assert(text.includes("only sets Enabled=false"), `${page.route} must explain plain disable.`);
  assert(text.includes("The next boot merges the version that the link names"), `${page.route} must state that plain disable leaves the link, and the next boot merges the linked version.`);
  assert(text.includes("one row for each enabled feature"), `${page.route} must describe features check.`);
  assert(text.includes("has no row") && text.includes("a missing row does not mean"), `${page.route} must explain the disabled-feature no-row result.`);
  if (page.route === "/docs/sysexts/docker") {
    assert(text.includes("Running containers can stop immediately"), "Docker must warn that removal can stop containers.");
  }
  if (page.route === "/docs/sysexts/incus") {
    assert(text.includes("Running containers and virtual machines can stop immediately"), "Incus must warn that removal can stop workloads.");
  }
}

// The shorter guides link the general lifecycle instead of repeating it.
const commandPages = [
  {
    route: "/docs/sysexts/dev",
    snosi: "b2858ca0222814c395cf8248db98f3e096d57dc9",
    name: "dev",
    enableId: "enable-dev-tools",
    useId: "use-dev-tools",
    sources: [
      "mkosi.images/dev/mkosi.conf",
      "mkosi.images/dev/mkosi.postinst.chroot",
      "mkosi.images/dev/required-paths.txt",
      "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.dev.d/dev.feature",
      "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.dev.d/dev.transfer",
    ],
    statements: [
      "come from the image, not from this extension",
      "repoints every /usr/bin and /usr/sbin link",
      "SVG loader",
    ],
  },
  {
    route: "/docs/sysexts/k3s",
    snosi: "b2858ca0222814c395cf8248db98f3e096d57dc9",
    name: "k3s",
    enableId: "enable-k3s",
    useId: "use-k3s",
    sources: [
      "mkosi.images/k3s/mkosi.conf",
      "mkosi.images/k3s/mkosi.postinst.chroot",
      "mkosi.images/k3s/required-paths.txt",
      "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.k3s.d/k3s.feature",
      "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.k3s.d/k3s.transfer",
    ],
    statements: [
      "Use k3s ctr",
      "starts a standalone server",
      "br_netfilter",
    ],
  },
  {
    route: "/docs/sysexts/nix",
    snosi: "859f45434aa7960d42b1f7ad35e01f12fd4aafb3",
    name: "nix",
    enableId: "enable-nix",
    useId: "use-nix",
    sources: [
      "mkosi.images/nix/mkosi.conf",
      "mkosi.images/nix/mkosi.finalize",
      "mkosi.images/nix/required-paths.txt",
      "mkosi.images/nix/mkosi.extra/usr/lib/sysusers.d/nix.conf",
      "mkosi.images/nix/mkosi.extra/usr/lib/tmpfiles.d/nix-sysext.conf",
      "mkosi.images/nix/mkosi.extra/usr/lib/extension-release.d/extension-release.nix",
      "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.nix.d/nix.feature",
      "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.nix.d/nix.transfer",
    ],
    statements: [
      "nix-users group and adds nobody to it",
      "start a new login session",
      "bound to that mount",
    ],
  },
  {
    route: "/docs/sysexts/vscode",
    snosi: "b2858ca0222814c395cf8248db98f3e096d57dc9",
    name: "vscode",
    enableId: "enable-visual-studio-code",
    useId: "use-visual-studio-code",
    sources: [
      "mkosi.images/vscode/mkosi.conf",
      "mkosi.images/vscode/required-paths.txt",
      "shared/packages/vscode/mkosi.postinst.d/vscode.chroot",
      "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.vscode.d/vscode.feature",
      "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.vscode.d/vscode.transfer",
    ],
    statements: [
      "The build adds inode/directory",
      "no service",
      "gui-base",
    ],
  },
];

for (const page of commandPages) {
  const html = await readRoute(page.route);
  const text = textOf(html);
  const entry = catalogEntry(page);

  assertSections(page.route, html, ["before-you-start", page.enableId, page.useId, "update-and-remove", "troubleshooting", "what-ships", "see-also", "sources"]);

  assertSnapshot(page.route, html, entry);
  assert(html.includes(`>${escapeHtml(entry.name)}</code>`), `${page.route} must render the component name.`);

  assert(html.includes(`sudo updex features enable ${page.name} --now`), `${page.route} must use the current Updex enable syntax.`);
  assert(html.includes('href="/docs/sysexts/manage/"'), `${page.route} must link the general lifecycle guide.`);
  assert(html.includes("refresh_error"), `${page.route} must explain a failed refresh.`);
  assert(text.includes("--force"), `${page.route} must explain the --force removal guard.`);
  assert(text.includes("unmerges all extensions on the host"), `${page.route} must warn that removal unmerges all extensions.`);

  for (const source of page.sources) {
    assert(html.includes(`https://github.com/frostyard/snosi/blob/${page.snosi}/${source}`), `${page.route} must cite ${source} at snosi ${page.snosi}.`);
  }
  assert(html.includes(`https://github.com/frostyard/snosi/blob/${page.snosi}/docs/design/sysexts.md`), `${page.route} must cite the system extension model.`);
  assert(html.includes("https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/specs/cli-reference.md"), `${page.route} must cite the Updex v2.4.1 CLI reference.`);
  assert(html.includes("https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/updex/features.go"), `${page.route} must cite updex/features.go.`);
  assert(text.includes("This guide follows Updex v2.4.1"), `${page.route} must state the Updex release it follows.`);

  for (const statement of page.statements) {
    assert(text.includes(statement), `${page.route} must state "${statement}".`);
  }

  if (page.name === "nix") {
    checkRemovalReloadAndLabRuns(page.route, html, text);
    // snosi#1193: the extension sets the reload setting, and profiles are per-user.
    assert(text.includes("EXTENSION_RELOAD_MANAGER=1"), `${page.route} must state that the extension sets EXTENSION_RELOAD_MANAGER=1.`);
    assert(text.includes("/nix/var/nix/profiles/per-user"), `${page.route} must name the per-user profile path.`);
    assert(!text.includes("/var/lib/nix/profiles"), `${page.route} must not name the old profile path.`);
  }
}

// Check the editorial guides against their own pins, even when Updex advances.
const sysextDirectory = new URL("src/content/docs/docs/sysexts/", buildRoot);
const sysextNames = (await readdir(sysextDirectory)).filter(name => /\.mdx?$/.test(name)).sort();
for (const [route, pin] of pins) {
  if (route === "/docs") continue;
  const html = await readRoute(route);
  checkCurrentUpdex(route, html, null);
  checkVerifiedUpdex(html, pin);
}
// Every sysext and /docs page that cites the catalog snapshot must cite it at
// a full commit in Sources, and /docs/sysexts must also pin the sync script.
await checkExtensionSources({ readRoute });

// Manage cites the README for history. The MDX guides use the CLI reference.
for (const name of sysextNames.filter(name => name.endsWith(".mdx"))) {
  const route = name === "index.mdx" ? "/docs/sysexts" : `/docs/sysexts/${name.slice(0, -4)}`;
  const html = await readRoute(route);
  assert(!html.includes("1843ea8ded298fbde42390a0c8b2842d09a92757"), `${route} must not cite the old Updex v2.1.4 commit.`);
  assert(!/frostyard\/updex\/blob\/[^/"]+\/README\.md/.test(html), `${route} must not link the Updex README: the commands are in docs/specs/cli-reference.md.`);
}

for (const route of new Set([updexGuide, activeUpdexRoute, "/docs/sysexts", "/docs/sysexts/manage", "/docs/sysexts/docker", "/docs/sysexts/incus", "/docs/sysexts/tailscale", "/docs/sysexts/dev", "/docs/sysexts/k3s", "/docs/sysexts/nix", "/docs/sysexts/vscode", "/docs/sysexts/himmelblau"])) {
  const stale = textOf(await readRoute(route));
  assert(!stale.includes("Planned:"), `${route} must not carry a "Planned:" paragraph: Updex v2.1.3 ships rollback, the packaged timer, and the RUNNING and LINKED columns.`);
  assert(!stale.includes("has no rollback command"), `${route} must not say that Updex has no rollback command.`);
  assert(!stale.includes("once a day") && !stale.includes("daily timer"), `${route} must not describe the old daily timer.`);
  assert(!stale.includes("switched off. daemon enable turns it on") && !stale.includes("timer is off by default") && !stale.includes("timer is opt-in"), `${route} must not say that the update timer is off by default: the base image enables updex-update.timer.`);
}

const manage = await readRoute("/docs/sysexts/manage");
const manageText = textOf(manage);
assertSections("/docs/sysexts/manage", manage, [
  "before-you-start",
  "find-an-extension",
  "enable-an-extension",
  "check-that-it-works",
  "update",
  "automatic-updates",
  "roll-back",
  "stop-updates-or-remove",
  "how-extensions-are-built",
  "troubleshooting",
  "see-also",
  "sources",
]);
assertCites("/docs/sysexts/manage", manage, "https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9", [
  "docs/design/sysexts.md",
  "docs/adr/0004-sysext-authoring-rules.md",
  "mkosi.images/base/mkosi.conf",
  "mkosi.images/base/mkosi.extra/usr/lib/systemd/system/reload-sysext.service",
  "mkosi.images/base/mkosi.extra/usr/lib/sysupdate.docker.d/docker.transfer",
  "mkosi.images/docker/mkosi.extra/usr/lib/systemd/system/multi-user.target.d/10-docker.conf",
  "mkosi.images/docker/required-paths.txt",
  "shared/sysext/postoutput/sysext-postoutput.sh",
  "shared/sysext/finalize/sysext-required-paths.sh",
]);
assertCites("/docs/sysexts/manage", manage, "https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6", [
  "README.md",
  "docs/specs/cli-reference.md",
  "docs/adr/0021-link-the-running-suites-images-at-boot-after-a-suite-switch.md",
  "docs/adr/0022-retry-a-failed-suite-switch-run-at-boot.md",
  "docs/design/overview.md",
  "docs/specs/config-reference.md",
  "docs/adr/0007-daemon-stages-never-activates.md",
  "docs/adr/0015-detect-merged-sysexts-from-hierarchy-metadata.md",
  "docs/adr/0016-automatic-sysext-updates-apply-at-next-boot.md",
  "cmd/updex/features_run.go",
  "cmd/updex/daemon.go",
  "updex/features.go",
  "updex/install.go",
  "updex/rollback.go",
  "updex/daemon.go",
  "updex/list.go",
  "manifest/gpg.go",
  "sysext/manager.go",
  "systemd/unit.go",
]);
assert(manageText.includes("This guide follows Updex v2.4.1"), "/docs/sysexts/manage must follow Updex v2.4.1.");
assert(manage.includes("https://github.com/frostyard/updex/releases/tag/v2.4.1"), "/docs/sysexts/manage must link the Updex v2.4.1 release.");
// The v2.3.1 README (updex#510) dropped the sections the guide deep-linked; reference links go to the v2.3.1 specs.
assert(!manage.includes("https://github.com/frostyard/updex/blob/v2.3.0/") && !manage.includes("2b2def7e81b861e4465ef8f5e180693ed6acd1fc"), "/docs/sysexts/manage must not link Updex v2.3.0.");
assert(!/https:\/\/github\.com\/frostyard\/updex\/blob\/[^/"]+\/README\.md#/.test(manage), "/docs/sysexts/manage must not deep-link a README anchor; the v2.3.1 README has no reference sections.");
// Updex v2.3.1 (updex#515, #516, #519; cli-reference "What the vacuum keeps", "Automatic updates"; config-reference "An empty specifier fails loud").
assert(manageText.includes("updex-suite-switch.service") && manageText.includes("Suite switch at boot: true"), "/docs/sysexts/manage must name the suite-switch unit and its daemon status line.");
assert(manageText.includes("keeps the newest one of each") && manageText.includes("systemd older than 258"), "/docs/sysexts/manage must state what the other-suite cleanup keeps, including the systemd < 258 rule.");
assert(manageText.includes("(image &lt;file&gt; of another suite) is active"), "/docs/sysexts/manage must quote the other-suite removal refusal.");
assert(manageText.includes("specifier %w is empty: os-release has no VERSION_ID"), "/docs/sysexts/manage must show the empty-specifier error.");
// snosi preset-reconcile enables a newly preset unit at the first boot of the image that carries it; it runs from the next boot (owner review of frostyard-org#132).
assert(/gets the unit from the\s+second boot of the first image that carries it/.test(manageText), "/docs/sysexts/manage must say that a host that already runs Frostyard gets updex-suite-switch.service from the second boot of the first image that carries it.");
assert(manageText.includes("If the log is empty, the unit was not enabled yet at that boot"), "/docs/sysexts/manage must say what an empty suite-switch log means.");
assert(!/At the first boot of the new suite, the unit links/.test(manageText), "/docs/sysexts/manage must not promise that the suite-switch unit always runs at the first boot of the new suite.");
assert(manageText.includes("A dry run, and a command with a feature name that Updex refuses, write no record") && manageText.includes("the line can show an older run") && updexText.includes("A command with a feature name that Updex refuses writes no record"), "/docs/sysexts/manage and /docs/tools/updex must say which runs write no last-run record, and that Last update can show an older run (cross-review of frostyard-org#118; Updex v2.3.0 updex/features.go run.skip, updex/lastrun.go).");
assert(manageText.includes("then a Last update line when a record exists") && manageText.includes("With the timer installed and no record") && manageText.includes("incus: needs_image (version &lt;version&gt;)") && manageText.includes("named features") && manageText.includes("adds at &lt;time&gt; when its time differs from the time on the Last update line") && !manageText.includes("ends with at &lt;time&gt;"), "/docs/sysexts/manage must give the Last update line without a timer, its version on needs_image, and its class, named features and at fields (owner review of frostyard-org#118; Updex v2.3.0 cmd/updex/daemon.go printLastUpdate, cmd/updex/daemon_status_test.go).");
assert(manageText.includes("Last update: none recorded") && manageText.includes("skipped_unreachable") && updexText.includes("/var/lib/updex/last-run.json"), "/docs/sysexts/manage and /docs/tools/updex must explain the Updex v2.3.0 last-run record and the Last update line.");
assert(manage.includes("https://github.com/frostyard/updex/releases/tag/v2.3.0"), "/docs/sysexts/manage must link the Updex v2.3.0 release.");
assert(manageText.includes("sudo updex features update &lt;name&gt;..."), "/docs/sysexts/manage must give the named-feature update command.");
assert(manageText.includes("updex features check &lt;name&gt;..."), "/docs/sysexts/manage must give the named-feature check command.");
assert(manage.includes("https://github.com/frostyard/updex/pull/481"), "/docs/sysexts/manage must cite the named-feature change.");
assert(manageText.includes("is not enabled; run") && manageText.includes("including the links of features you did not name"), "/docs/sysexts/manage must give a bad-name error and say that the refresh still activates the links of features you did not name.");
assert(manageText.includes("activation did not finish"), "/docs/sysexts/manage must explain the Updex v2.1.3 activation message.");
assert(manage.includes('id="roll-back"'), "/docs/sysexts/manage must render the roll back section.");
assert(manageText.includes("sudo updex features rollback"), "/docs/sysexts/manage must give the rollback command.");
assert(manageText.includes("sudo updex features rollback --clear"), "/docs/sysexts/manage must give the rollback --clear command.");
assert(manageText.includes("/var/lib/updex/rollback/"), "/docs/sysexts/manage must name the rollback record.");
assert(manageText.includes("held by rollback: rejected"), "/docs/sysexts/manage must show the rollback hold message.");
assert(manageText.includes("An image rollback with bootc rollback does not roll back extensions"), "/docs/sysexts/manage must keep the bootc rollback note.");
assert(manageText.includes("not linked: needs image &gt;="), "/docs/sysexts/manage must show the minimum-image message.");
assert(manageText.includes("PENDING REBOOT:") && manageText.includes("RUNNING") && manageText.includes("LINKED"), "/docs/sysexts/manage must explain RUNNING, LINKED, and PENDING REBOOT.");
assert(manageText.includes("another updex operation is running"), "/docs/sysexts/manage must show the operation-lock message.");
assert(manageText.includes("updex-update.timer") && manageText.includes("sudo updex daemon enable"), "/docs/sysexts/manage must name the timer and how to turn it on.");
assert(manageText.includes("sudo systemctl mask --now updex-update.timer"), "/docs/sysexts/manage must give the host-wide opt-out.");
assert(manageText.includes("Every Frostyard image enables updex-update.timer"), "/docs/sysexts/manage must state that the base image enables the update timer.");
assert(manageText.includes("updex: no update source is reachable; skipping this run"), "/docs/sysexts/manage must state that a run with no reachable source is skipped and exits 0.");
assert(manageText.includes("(version &lt;version&gt;) is active. Removing requires --force and a reboot to take effect."), "/docs/sysexts/manage must show the exact removal refusal message.");
assert(manageText.includes("Updex refuses to remove a merged extension without --force"), "/docs/sysexts/manage must state the removal guard.");
assert(manageText.includes("It never activates"), "/docs/sysexts/manage must state that the timer never activates.");
assert(manageText.includes("--no-refresh"), "/docs/sysexts/manage must name the timer's --no-refresh command.");
assert(manageText.includes("Updex unmerges all extensions on the host"), "/docs/sysexts/manage must warn that removal unmerges all extensions.");
assert(manageText.includes("Reboot when the command finishes."), "/docs/sysexts/manage must ask for a reboot after removal.");
assert(manageText.includes("import-pubring.gpg"), "/docs/sysexts/manage must name the systemd keyring it verifies against.");
assert(manageText.includes("required-paths.txt"), "/docs/sysexts/manage must explain the required-path check.");
assert(manageText.includes("sudo updex features enable"), "/docs/sysexts/manage must use the current Updex enable syntax.");
assert(manage.includes("/var/lib/extensions.d/"), "/docs/sysexts/manage must name the staged image directory.");
assert(manage.includes("/etc/sysupdate."), "/docs/sysexts/manage must name the drop-in path.");

await access(new URL("pagefind/pagefind.js", dist));
const pagefindEntry = JSON.parse(await readFile(new URL("pagefind/pagefind-entry.json", dist), "utf8"));
const pagefindEnglish = pagefindEntry.languages?.en;
assert(pagefindEnglish, "The Pagefind index must contain an English language entry.");
const searchableCount = docsRoutes.length + importedRoutes.length - Number(Boolean(selectedUpdex));
assert(pagefindEnglish.page_count === searchableCount, `The Pagefind index must contain ${searchableCount} docs and imported pages.`);
if (selectedUpdex) {
  assert(updex.includes("data-pagefind-body"), `${activeUpdexRoute} must be indexed by Pagefind.`);
  assert(!(await readRoute(updexGuide)).includes("data-pagefind-body"), `${updexGuide} fallback must not duplicate the selected Updex search entry.`);
}

for (const name of ["1password-cli", "1password", "bitwarden", "chatgpt", "claude-desktop", "code-server", "coder", "debdev", "edge", "gitdesktop", "github-copilot", "lemonade", "localsend", "lodge", "maild", "moonlight", "notesd", "obsidian", "paseo", "podman", "porterd", "sunshine", "voxtype"]) {
  const route = `/docs/sysexts/${name}`;
  const text = textOf(await readRoute(route));
  assert(!text.includes("has no rollback command") && !text.includes("planned `updex features rollback`") && !text.includes("planned updex features rollback"), `${route} must not say that Updex has no rollback command: Updex v2.1.3 ships it.`);
  assert(text.includes(`sudo updex features rollback ${name}`), `${route} must give the rollback command.`);
}

// The suite service guides use the current enable syntax and start their units at boot.
for (const name of ["notesd", "maild", "lodge", "porterd"]) {
  const route = `/docs/sysexts/${name}`;
  const text = textOf(await readRoute(route));
  assert(text.includes(`sudo updex features enable ${name} --now`), `${route} must use the current Updex enable syntax.`);
  assert(text.includes("Upholds="), `${route} must explain the Upholds= drop-in that restarts the units.`);
  assert(text.includes("sudo systemd-sysusers"), `${route} must give the sysusers command for a start without a reboot.`);
  assert(!text.includes("RequisiteFeatures"), `${route} must not describe a RequisiteFeatures dependency.`);
}

// No lab run has enabled these two live yet. Remove this guard with the caveat when one does.
for (const name of ["lodge", "porterd"]) {
  const route = `/docs/sysexts/${name}`;
  const text = textOf(await readRoute(route));
  assert(text.includes(`The lab has not yet proven this for ${name}`), `${route} must say that the lab has not yet proven the live enable.`);
}

// maild 0.5.0 adds migration 0020: a rollback to 0.4.1 needs a restore.
{
  const maildText = textOf(await readRoute("/docs/sysexts/maild"));
  assert(maildText.includes("maild 0.5.0 migrates the database of 0.4.1, so a rollback from 0.5.0 to 0.4.1 needs a restore."), "/docs/sysexts/maild must say that a rollback from 0.5.0 to 0.4.1 needs a restore.");
}

// The update sections of the suite guides that back lodge's apps.
for (const [name, marker] of [
  ["lodge", "the database is at version N, newer than this lodge's M"],
  ["porterd", "open thread database:"],
]) {
  const route = `/docs/sysexts/${name}`;
  const html = await readRoute(route);
  const start = html.indexOf('id="update-roll-back-and-remove"');
  const end = html.indexOf('id="what-ships"', start + 1);
  assert(start !== -1, `${route} must render the "update-roll-back-and-remove" section.`);
  assert(end !== -1, `${route} must render the "what-ships" section after it.`);
  assert(end > start, `${route} must render "what-ships" after "update-roll-back-and-remove".`);
  const section = html.slice(start, end);
  const sectionText = textOf(section);
  assert(sectionText.includes("Updex v2.1.3"), `${route} must name Updex v2.1.3 in the update section.`);
  assert(sectionText.includes("systemctl mask --now"), `${route} must mask the units while the state is copied.`);
  assert(sectionText.includes("keeps its old binary until it restarts"), `${route} must say that the running daemon keeps its old binary until it restarts.`);
  assert(sectionText.includes(marker), `${route} must give the failure message "${marker}".`);
  if (name === "lodge") assert(sectionText.includes("lodge 0.2.0 and 0.2.1 add no migration to 0.1.0"), `${route} must say that a rollback from 0.2.1 to 0.1.0 needs no restore.`);
  if (name === "lodge") assert(sectionText.includes("provider keys and sign-ins") && sectionText.includes("lodgectl provider login"), `${route} must say that a restore loses provider keys and can need a new codex sign-in.`);
  if (name === "porterd") assert(sectionText.includes("add routines.last_success:") && sectionText.includes("fill routines.last_success:"), `${route} must list every thread database error.`);
  assert(sectionText.indexOf("older than v2.1.3") !== -1 && sectionText.indexOf("older than v2.1.3") < sectionText.indexOf("To run the new version now"), `${route} must give the older-Updex commands before the restart step.`);
  const beforeRuns = html.indexOf('id="what-runs"');
  assert(beforeRuns !== -1, `${route} must render the "what-runs" section.`);
  const enableText = textOf(html.slice(0, beforeRuns));
  assert(enableText.includes("activation did not finish"), `${route} must explain the "activation did not finish" message in the enable section.`);
  assert(enableText.includes("can be missing: reboot"), `${route} must say that users and groups can be missing until a reboot.`);
}

// frostread is retired: no docs page links its removed guides.
for (const route of checkedDocsRoutes) {
  const html = await readRoute(route);
  for (const href of ["/docs/apps/frostread/", "/docs/sysexts/readd/"]) {
    assert(!html.includes(`href="${href}"`), `${route} must not link the removed guide ${href}.`);
  }
}

// A reader cannot open an internal planning ID (a T, 3 or 4 digits, and an
// optional letter): Sources name a public record instead (frostyard-org#111).
for (const route of checkedDocsRoutes) {
  const ids = textOf(await readRoute(route)).match(/\bT\d{3,4}[a-z]?\b/g);
  assert(!ids, `${route} must not name an internal planning ID (${ids?.join(", ")}); cite a public record.`);
}

// Every sysext guide states the Updex v2.1.3 refresh result and cites the current Updex pin.
const refreshGuideNames = [
  "1password-cli",
  "1password",
  "bitwarden",
  "chatgpt",
  "claude-desktop",
  "code-server",
  "coder",
  "debdev",
  "dev",
  "docker",
  "edge",
  "gitdesktop",
  "github-copilot",
  "himmelblau",
  "incus",
  "k3s",
  "lemonade",
  "localsend",
  "lodge",
  "maild",
  "moonlight",
  "notesd",
  "nix",
  "obsidian",
  "paseo",
  "podman",
  "porterd",
  "sunshine",
  "tailscale",
  "voxtype",
  "vscode",
];
for (const route of refreshGuideNames.map((name) => `/docs/sysexts/${name}`).concat("/docs/sysexts")) {
  const html = await readRoute(route);
  const text = textOf(html);
  assert(!text.includes("Otherwise the merge failed"), `${route} must not say that an unknown merge state means a failed merge.`);
  assert(!text.includes("the download worked but the merge did not"), `${route} must not say that a failed refresh means the merge did not happen.`);
  assert(text.includes("the merge state is unknown: reboot"), `${route} must state that an unknown merge state needs a reboot.`);
  assert(!html.includes("ce3900e5f2eded725ddc5afd8b532992e573200e"), `${route} must not cite the old Updex commit.`);
  assert(!text.includes("Updex v2.1.2"), `${route} must not name Updex v2.1.2.`);
}

// The problem report pages (frostyard-org#74). The schema copy is a byte copy of
// a pinned frostyard/core file, so the page cannot describe a field the schema
// does not have, and the privacy page cannot lose a field it does have.
const schemaPin = JSON.parse(await readFile(new URL("src/data/problem-report-schema-pin.json", buildRoot), "utf8"));
const schemaSource = await readFile(new URL("public/schemas/problem-report/v1.json", buildRoot));
const schemaBuilt = await readFile(new URL("schemas/problem-report/v1.json", dist));
assert(sha256(schemaSource) === schemaPin.sha256, `public/schemas/problem-report/v1.json must be the pinned bytes (sha256 ${schemaPin.sha256}): run npm run sync:problem-schema.`);
assert(sha256(schemaBuilt) === schemaPin.sha256, "The built /schemas/problem-report/v1.json must be the pinned bytes.");
const reportSchema = JSON.parse(schemaBuilt.toString("utf8"));
assert(reportSchema.$id === "https://frostyard.org/schemas/problem-report/v1.json", "The problem report schema copy must keep its $id.");

await Promise.all(["/stats", "/privacy/problem-reports"].map((route) => access(routeFile(route))));

const privacy = await readRoute("/privacy/problem-reports");
// A name counts only inside a <code> element, so that prose words such as
// "count" or "class" cannot stand in for the field of that name.
function hasCode(html, name) {
  return html.split(/<code\b[^>]*>/).slice(1).some((part) => part.startsWith(`${escapeHtml(name)}</code>`));
}
const privacyText = textOf(privacy);
for (const kind of reportSchema.properties.kind.enum) {
  assert(hasCode(privacy, kind), `/privacy/problem-reports/ must name the report kind ${kind} in code.`);
  assert(privacy.includes(`id="kind-${escapeHtml(kind)}"`), `/privacy/problem-reports/ must render the heading id="kind-${kind}".`);
}
// Every field row must sit in the part of the page that belongs to its kind, so
// a field that 2 kinds share cannot hide a missing row (see the module).
const privacyErrors = checkPrivacyPage(privacy, reportSchema);
assert(privacyErrors.length === 0, `/privacy/problem-reports/ is incomplete: ${privacyErrors.join(" ")}`);
// The public bug reports section promises which values a public issue holds and
// which it never holds, so it must keep every one of them (see the module).
const publicBugReportErrors = checkPublicBugReports(privacy);
assert(publicBugReportErrors.length === 0, `/privacy/problem-reports/ breaks a promise of its public bug reports section: ${publicBugReportErrors.join(" ")}`);
assert(privacyText.includes("90 days"), "/privacy/problem-reports/ must state how long a report is kept (90 days).");
// frostyard-org#74 cross-review: crash.exe and app_problem.location are sent,
// so "never sent" must scope file names to the user's files and name both.
assert(!privacyText.includes("No file path, file name"), "/privacy/problem-reports/ must not promise that no file name is sent: crash reports send the program name.");
assert(privacyText.includes("When crash reports start, a crash report will name only the program that crashed and its package.") && privacyText.includes("A Rust app problem names a source file of Frostyard's own code."), "/privacy/problem-reports/ must name the program and source-file exceptions under what is never sent.");
// Owner reviews of frostyard-org#74: the ChairLift and Floe
// controls are released (ChairLift v0.15.0, snosi#1227); the preview is only for "Ask each time";
// counts are per opted-in user; Flatpak crashes stay local; stored arrival
// times, kept tag values, counts after deletion and KV totals are stated.
assert(!privacyText.includes("no released Frostyard software sends reports"), "/privacy/problem-reports/ must not say that no software sends reports (ChairLift v0.15.0, snosi#1227: reporting is released).");
assert(privacyText.includes("list shows the 50 newest reports it sent") && !privacyText.includes("list shows each report"), "/privacy/problem-reports/ must say that the Sent reports list shows only the 50 newest reports (cross-review of frostyard-org#77: pageview.MaxSentRows = 50).");
assert(privacyText.includes("ChairLift keeps the report_id of up to 500 sent reports") && !privacyText.includes("reports from the last 90 days"), "/privacy/problem-reports/ must say that ChairLift keeps up to 500 report_ids, with no rolling 90-day claim: its log trims 90 days before the newest entry, not before today (ChairLift reporting.MaxEntries, State.trim; re-review 1 of frostyard-org#77).");
assert(privacyText.includes("A send run that posts at least 1 report and does not stop early drops the entries older than 90 days") && privacyText.includes("A run that starts after reporting is turned off drops nothing. Only a run already in progress can still finish its cleanup") && !privacyText.includes("After reporting is turned off, no run drops entries") && !privacyText.includes("until the next complete run") && !privacyText.includes("after each send, Floe drops"), "/privacy/problem-reports/ must not promise a Floe sent.jsonl retention that the code does not keep: only a send run that posts at least 1 report and finishes drops entries older than 90 days, and a run that starts after reporting is off drops nothing, while a run in progress can still finish its cleanup (owner re-check of frostyard-org#77; re-review 4).");
assert(!privacyText.includes("come with a future release"), "/privacy/problem-reports/ must not call the controls future (ChairLift v0.15.0, snosi#1227: reporting is released).");
assert(privacy.includes("https://github.com/frostyard/snosi/blob/main/docs/adr/0030-floe-sends-problem-reports-with-admin-consent.md"), "/privacy/problem-reports/ must link snosi ADR-0030 (snosi#1227: Floe sends reports).");
for (const sentence of [
  "ChairLift shows you the exact report before it sends it",
  "it sends without asking",
  "Counts are approximate",
  "a crash of a Flatpak app stays on your computer",
  "The intake and GlitchTip record the time a report arrives",
  "with no link to any report and with no end date",
  "Not sent yet. The format defines crash reports",
  "A deleted report stays in the statistics data points and the weekly totals",
  "Cloudflare Workers KV with no end date",
]) {
  assert(privacyText.includes(sentence), `/privacy/problem-reports/ must state: "${sentence}".`);
}
assert(!privacyText.includes("Flatpak app ID.") && !privacyText.includes("installs that turned reporting on"), "/privacy/problem-reports/ must not claim Flatpak crash reports or install counts.");
// The core spec allows frames of github.com/emersion/go-imap/v2 (frostmail's fork).
assert(privacyText.includes("the go-imap fork that Frostmail uses"), "/privacy/problem-reports/ must name the go-imap fork among the allowed Go frame modules.");
assert(privacy.includes('href="/stats/"'), "/privacy/problem-reports/ must link /stats/.");
assert(privacy.includes('href="/schemas/problem-report/v1.json"'), "/privacy/problem-reports/ must link /schemas/problem-report/v1.json.");

const stats = await readRoute("/stats");
if (textOf(stats).includes("No data yet")) assert(textOf(stats).includes("The first week can be a part week"), "/stats/ must say that the first week can be a part week.");
const statsSnapshot = JSON.parse(await readFile(new URL("src/data/problem-stats.json", buildRoot), "utf8"));
const statsErrors = checkStatsPage(stats, statsSnapshot);
assert(statsErrors.length === 0, `/stats/ does not match the snapshot: ${statsErrors.join(" ")}`);

assert(privacyText.includes("Controller: Frostyard Privacy Admin") && privacy.includes('href="mailto:privacy@frostyard.org"'), "/privacy/problem-reports/ must name the controller and link the contact from src/data/privacy-contact.mjs.");

// LAST: the privacy page needs the controller and the contact in
// src/data/privacy-contact.mjs (frostyard-org#74). Do not remove this assertion to make a build pass.
assert(!privacyText.includes("PLACEHOLDER"), "/privacy/problem-reports/ still has a PLACEHOLDER: set the controller and the contact in src/data/privacy-contact.mjs (frostyard-org#74).");

assert(checkedVerifiedPins.size === pins.size, `Checked ${checkedVerifiedPins.size} verified Updex pins, expected ${pins.size}.`);
const expectedCurrentLocations = selectedUpdex ? ["/docs", "/tools", activeUpdexRoute] : [];
assert(currentUpdexLabels.size === expectedCurrentLocations.length && expectedCurrentLocations.every(route => currentUpdexLabels.has(route)),
  `Checked current Updex labels at ${[...currentUpdexLabels].join(", ") || "no routes"}, expected ${expectedCurrentLocations.join(", ") || "no routes"}.`);
console.log(`Checked ${checkedVerifiedPins.size} verified Updex pins and ${currentUpdexLabels.size} current Updex label locations.`);

console.log(`Checked ${files.length} built pages, ${docsRoutes.length} local docs pages, ${importedRoutes.length} manifest routes, 1 landing page release display, ${appReleaseGuides.length} app release guides, 2 Plan 0011 links, and their internal routes.`);
