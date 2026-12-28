import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const images = new URL("../../src/content/docs/docs/images/", import.meta.url);
const guide = readFileSync(new URL("install-update.md", images), "utf8");

function blocksIn(heading, language = "bash") {
  const section = guide.split(`\n## ${heading}\n`)[1]?.split("\n## ")[0];
  assert.ok(section, `missing section: ${heading}`);
  return [...section.matchAll(/^([ ]*)```(\w+)\n([\s\S]*?)^\1```$/gm)]
    .filter(([, , info]) => info === language)
    .map(([, indent, , block]) => block.split("\n")
      .map(line => line.startsWith(indent) ? line.slice(indent.length) : line).join("\n"));
}

// Let the shell run the copied commands, but make only awk and sha256sum
// available as external programs. The other commands are shell fixtures.
const stubs = String.raw`
awk_bin=$(type -P awk) || exit 125
sum_bin=$(type -P sha256sum) || exit 125
PATH=$PWD
awk() { "$awk_bin" "$@"; }
sha256sum() { "$sum_bin" "$@"; }
curl() { [[ $FIRN_CASE != bad-download ]]; }
gpg() {
  local fingerprint=F37282A35CB6BDFEBFC8FE775A2EAC5C8216FD68
  if [[ $FIRN_CASE == wrong-fingerprint ]]; then
    fingerprint=0000000000000000000000000000000000000000
  fi
  printf 'pub:::::::::\nfpr:::::::::%s:\nsub:::::::::\nfpr:::::::::1111111111111111111111111111111111111111:\n' "$fingerprint"
  if [[ $FIRN_CASE == extra-primary-key ]]; then
    printf 'pub:::::::::\nfpr:::::::::2222222222222222222222222222222222222222:\n'
  fi
}
gpgv() {
  printf 'signature checked\n'
  [[ $FIRN_CASE != bad-signature ]]
}
test() {
  if [[ $1 == -b ]]; then
    [[ $2 == "$FIRN_DISK" && $FIRN_CASE != no-device ]]
  else
    builtin test "$@"
  fi
}
lsblk() {
  if [[ $1 == -dn ]]; then
    if [[ $FIRN_CASE == partition ]]; then printf 'part\n'; else printf 'disk\n'; fi
  else
    [[ $FIRN_CASE != inspection-fails ]] || return 1
    printf 'disk inspected\n'
  fi
}
sudo() {
  printf 'mock write\n'
  [[ $1 == dd && $2 == if=snosi-installer.iso && $3 == "of=$FIRN_DISK" ]]
}
sync() { :; }
`;

function run(block, scenario, confirmed = "") {
  const dir = mkdtempSync(join(tmpdir(), "firn-install-blocks-"));
  try {
    const disk = join(dir, "fake-device");
    const reply = join(dir, "reply");
    const payload = "fixture ISO bytes\n";
    const digest = createHash("sha256").update(payload).digest("hex");
    if (scenario !== "no-iso") {
      writeFileSync(join(dir, "snosi-installer.iso"), scenario === "wrong-checksum" ? "changed" : payload);
    }
    writeFileSync(join(dir, "SHA256SUMS"), `${digest}  snosi-installer_20261228000000_x86-64.iso\n`);
    writeFileSync(reply, `${confirmed === "exact" ? disk : confirmed}\n`);
    // Supply the reply through a file instead of requiring CI to have a tty.
    const fixture = block.replace(/^(\s*DISK=)\S+/m, '$1"$FIRN_DISK"')
      .replace("</dev/tty", '<"$FIRN_REPLY"');
    const result = spawnSync("bash", ["--noprofile", "--norc", "-s"], {
      cwd: dir,
      input: stubs + fixture,
      env: { PATH: process.env.PATH, LC_ALL: "C", FIRN_CASE: scenario, FIRN_DISK: disk, FIRN_REPLY: reply },
      encoding: "utf8",
      timeout: 5000,
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    assert.notEqual(result.status, 125, "fixtures require awk and sha256sum");
    return { status: result.status, out: result.stdout + result.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

for (const scenario of ["good", "bad-download", "wrong-fingerprint", "extra-primary-key", "bad-signature", "wrong-checksum"]) {
  test(`Firn verification: ${scenario}`, () => {
    const block = blocksIn("Download and check Firn").join("\n");
    const { status, out } = run(block, scenario);
    if (scenario === "good") {
      assert.equal(status, 0, out);
      assert.match(out, /signature checked\nsnosi-installer\.iso: OK\n/);
    } else {
      assert.doesNotMatch(out, /snosi-installer\.iso: OK/, out);
      assert.notEqual(status, 0, out);
      if (["wrong-fingerprint", "extra-primary-key", "bad-download"].includes(scenario)) {
        assert.doesNotMatch(out, /signature checked/, out);
      }
    }
  });
}

for (const scenario of ["matches", "different-bytes", "missing-iso"]) {
  test(`Firn Windows checksum: ${scenario}`, (t) => {
    const blocks = blocksIn("Prepare the USB drive from Windows", "powershell");
    assert.equal(blocks.length, 1, "expected one PowerShell checksum block in the guide");
    const dir = mkdtempSync(join(tmpdir(), "firn-windows-checksum-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const script = join(dir, "checksum.ps1");
    writeFileSync(script, blocks[0]);
    const published = "fixture ISO bytes\n";
    const downloaded = scenario === "different-bytes" ? "changed ISO bytes\n" : published;
    if (scenario !== "missing-iso") writeFileSync(join(dir, "snosi-installer.iso"), downloaded);
    const result = spawnSync("pwsh", ["-NoLogo", "-NoProfile", "-NonInteractive", "-File", script], {
      cwd: dir, encoding: "utf8", timeout: 15_000,
      env: { ...process.env, POWERSHELL_TELEMETRY_OPTOUT: "1" },
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    const output = result.stdout.trim().toLowerCase();
    if (scenario === "missing-iso") {
      assert.notEqual(result.status, 0);
      assert.equal(output, "", "a failed command must not print a checksum");
    } else {
      assert.equal(result.status, 0, result.stderr);
      assert.equal(output, createHash("sha256").update(downloaded).digest("hex"));
      const expected = createHash("sha256").update(published).digest("hex");
      assert.equal(output === expected, scenario === "matches");
    }
  });
}

for (const [scenario, reply] of [
  ["confirm", "exact"], ["empty-reply", ""], ["wrong-reply", "/dev/other"],
  ["no-iso", "exact"], ["no-device", "exact"], ["partition", "exact"], ["inspection-fails", "exact"],
]) {
  test(`Firn USB write: ${scenario}`, () => {
    const block = blocksIn("Write and boot the installer").find(code => code.includes("sudo dd"));
    assert.ok(block, "missing write block");
    const { status, out } = run(block, scenario, reply);
    if (scenario === "confirm") {
      assert.equal(status, 0, out);
      assert.match(out, /disk inspected\n[^\n]*to cancel: mock write\n/);
    } else {
      assert.doesNotMatch(out, /mock write/, out);
      assert.notEqual(status, 0, out);
    }
  });
}


test("Firn write block defaults to a placeholder, not a disk", () => {
  const block = blocksIn("Write and boot the installer").find(code => code.includes("sudo dd"));
  assert.ok(block, "missing write block");
  const defaults = [...block.matchAll(/^[ 	]*DISK=(\S+)/gm)].map(([, value]) => value);
  assert.deepEqual(defaults, ["/dev/REPLACE-ME"]);
});
