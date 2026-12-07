import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const repository = "https://repository.frostyard.org/ext/";

// A published index as the live repository serves it: active extensions, the
// retired readd, and the retired pilothouse, one name per line with stray
// whitespace on some lines.
const index = "1password\r\nnotesd\r\n readd \r\n docker\r\npilothouse\r\npodman\r\n";
const sums = {
  "1password": [
    "abc  1password_8.12.44+r1_amd64.raw.zst",
    "def  1password_8.12.48+r3_amd64.raw.zst",
    "",
  ].join("\n"),
  notesd: "aaa  notesd_0.4.0_amd64.raw.zst\n",
  docker: "123  docker_5+29.9.3-1~debian.13~trixie+r1_amd64.raw.zst\n",
  podman: [
    "456  podman_5.4.2+ds1-2+b2+r1_amd64.raw.zst",
    "789  podman_5.8.10+ds1-1+r1_amd64.raw.zst",
    "",
  ].join("\n"),
};

// Run the real generator in a disposable copy, so the tracked snapshot is
// never rewritten.
async function generate(t, feed) {
  const root = await mkdtemp(join(tmpdir(), "sync-extensions-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = join(root, "scripts", "sync-extensions.mjs");
  await mkdir(join(root, "scripts", "lib"), { recursive: true });
  for (const name of ["extension-versions.mjs", "sync-extensions.mjs", "lib/extension-catalog.mjs"]) {
    await copyFile(new URL(`../${name}`, import.meta.url), join(root, "scripts", name));
  }
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url === `${repository}index`) return new Response(feed);
    const name = String(url).slice(repository.length).replace(/\/SHA256SUMS$/, "");
    const body = sums[name];
    return body === undefined ? new Response(null, { status: 404 }) : new Response(body);
  });
  await import(pathToFileURL(script).href);
  return JSON.parse(await readFile(join(root, "src", "data", "extensions.json"), "utf8"));
}

test("sync omits retired readd and pilothouse while retaining the active extensions", async (t) => {
  const snapshot = await generate(t, index);
  const names = snapshot.extensions.map((entry) => entry.name);
  assert.deepEqual(names, ["1password", "notesd", "docker", "podman"]);
  assert.ok(!names.includes("readd"), "sync must omit the retired readd extension.");
  assert.ok(!names.includes("pilothouse"), "sync must omit the retired pilothouse extension.");
  assert.deepEqual(snapshot.extensions, [
    { name: "1password", label: "1Password desktop", version: "8.12.48+r3" },
    { name: "notesd", label: "Frostnotes notesd", version: "0.4.0" },
    { name: "docker", label: "Docker CE", version: "5+29.9.3-1~debian.13~trixie+r1" },
    { name: "podman", label: "Podman + Distrobox", version: "5.8.10+ds1-1+r1" },
  ]);
  assert.equal(snapshot.source, `${repository}index`);
});

test("sync keeps an unlabelled active extension with its own name and no version", async (t) => {
  const snapshot = await generate(t, "readd\npilothouse\nnotesd\nt3code\n");
  assert.deepEqual(snapshot.extensions, [
    { name: "notesd", label: "Frostnotes notesd", version: "0.4.0" },
    { name: "t3code", label: "t3code", version: null },
  ]);
});
