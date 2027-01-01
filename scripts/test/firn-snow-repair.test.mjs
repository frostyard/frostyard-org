import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const guide = readFileSync(new URL("../../src/content/docs/docs/images/install-update.md", import.meta.url), "utf8");
const block = guide.split("\n#### Check the damage, save a copy, and rebuild the menu\n")[1]
  ?.match(/^```bash\n([\s\S]*?)^```$/m)?.[1];
const efiId = "a0000000-0000-0000-0000-000000000001";
const usbId = "a0000000-0000-0000-0000-000000000002";
const old = "a".repeat(128);
const staged = "b".repeat(128);
const earlier = "0".repeat(128);
const boot = "a".repeat(32);
const unrecordedBoot = "b".repeat(32);
const original = Buffer.alloc(4096, 1);
const repaired = Buffer.alloc(4096);

const stubs = String.raw`
# Permit only the regular-file tools used by the block. Call the real dd
# with the guide's flags, but only on files under the fixture directory.
for tool in awk cat cp dd diff grep mkdir mktemp mv realpath rmdir sed sha256sum stat tr truncate; do
  toolpath=$(type -P "$tool") || exit 125
  /bin/ln -s "$toolpath" "$F/bin/$tool" || exit 125
done
PATH=$F/bin
hostname() { echo snosi-installer; }
mokutil() {
  if [[ $CASE == secure-boot ]]; then echo 'SecureBoot enabled'; else echo 'SecureBoot disabled'; fi
}
df() { if [[ $CASE == low-space ]]; then printf 'Avail\n4096\n'; else printf 'Avail\n5368709120\n'; fi; }
lsblk() {
  case "$1 $2" in
    '-nrpo PATH,PARTUUID')
      printf '%s %s\n' "$F/esp" "$ESP_ID" "$F/usb" "$USB_ID"
      if [[ $CASE == duplicate-partuuid ]]; then printf '%s %s\n' "$F/other-esp" "$ESP_ID"; fi ;;
    '-dnro PKNAME') if [[ $3 == "$F/esp" ]]; then echo disk; else echo usb-disk; fi ;;
    '-dnro TRAN') echo usb ;;
    '-dnro TYPE') echo part ;;
    '-dnro PTTYPE') if [[ $CASE == mbr-usb ]]; then echo dos; else echo gpt; fi ;;
    '-dnro PARTTYPE') echo c12a7328-f81f-11d2-ba4b-00a0c93ec93b ;;
    '-dnrpo PATH,TYPE,TRAN')
      printf '%s disk\n%s disk usb\n' "$F/disk" "$F/usb-disk"
      if [[ $CASE == extra-disk ]]; then printf '%s disk\n' "$F/other-disk"; fi ;;
    '-nrpo PATH,TYPE') printf '%s part\n' "$F/esp" "$F/root" ;;
    *) : ;;
  esac
}
blkid() {
  case "$2" in
    TYPE)
      if [[ $5 != "$F/root" ]]; then echo vfat;
      elif [[ $CASE == encrypted ]]; then echo crypto_LUKS;
      elif [[ $CASE == ext4 ]]; then echo ext4;
      else echo btrfs; fi ;;
    LABEL) echo EFI-SYSTEM ;;
    UUID) echo 1111-2222 ;;
    VERSION) echo FAT32 ;;
  esac
}
blockdev() { if [[ $1 == --getss ]]; then echo 512; else echo 4096; fi; }
fsck.fat() {
  if [[ $2 != "$F/esp" || $CASE == healthy || -f $F/wrote-esp ]]; then return 0; fi
  printf '/loader/entries\n  Contains a free cluster (8). Assuming EOF.\n'
  if [[ $CASE == other-damage ]]; then printf '/EFI/Linux\n  Contains a free cluster (9). Assuming EOF.\n'; fi
  return 1
}
declare -A volumes=()
mount() {
  local dst=${"$"}{*: -1} src=${"$"}{*: -2:1} volume
  case $src in
    "$F/esp") volume=efi ;;
    "$F/root") volume=rootfs ;;
    "$F/usb") volume=usbfs ;;
    "$F"/*/repaired.img) volume=new ;;
    *) return 125 ;;
  esac
  [[ $dst == "$F"/run.*/* ]] || return 125
  rmdir "$dst" && mv "$F/$volume" "$dst" && volumes[$dst]=$volume
}
mountpoint() { [[ -v volumes[$2] ]]; }
umount() {
  local volume=${"$"}{volumes[$1]}
  if [[ $CASE == bad-backup && $volume == usbfs ]]; then
    for save in "$1"/*/original.img; do printf 'bad copy\n' > "$save"; done
  fi
  mv "$1" "$F/$volume" && mkdir "$1" && unset 'volumes[$1]'
}
journalctl() {
  local good_journal=id
  if [[ $CASE == two-journals ]]; then good_journal=second; fi
  if [[ $* == *--list-boots* ]]; then
    if [[ $1 == */"$good_journal"/ || $CASE == ambiguous-journal ]]; then echo "0 $BOOT";
    else echo '0 dddddddddddddddddddddddddddddddd'; fi
  elif [[ $1 == */"$good_journal"/ && $* == *"_BOOT_ID=$BOOT"* ]]; then
    case $CASE in
      ambiguous-cmdline) echo "Command line: rw composefs=?$OLD composefs=?$STAGED quiet" ;;
      orphan) echo "Command line: rw composefs=?$EARLIER quiet" ;;
      *) echo "Command line: rw composefs=?$OLD quiet" ;;
    esac
  else return 1; fi
}
objcopy() {
  local version=13
  if [[ $CASE == forky ]]; then version=14; fi
  printf 'ID="snow"\nVERSION_ID="%s"\nIMAGE_VERSION="20261223164626"\n' "$version" > "${"$"}{*: -1}"
}
mkfs.fat() { :; }
sync() { :; }
dd() {
  local arg
  for arg; do
    case $arg in
      if="$F"/*) ;;
      of="$F/esp") : > "$F/wrote-esp" ;;
      of="$F"/*) ;;
      if=*|of=*) return 125 ;;
    esac
  done
  "$F/bin/dd" "$@"
}
exec 9< "$F/replies"
`;

for (const scenario of [
  "repair", "three-deployments", "two-journals", "healthy", "extra-disk", "duplicate-partuuid",
  "other-damage", "bad-backup", "cancel", "unrecorded", "ambiguous-journal", "ambiguous-cmdline", "orphan",
  "secure-boot", "encrypted", "ext4", "forky", "mbr-usb", "low-space",
]) {
  test(`Snow repair copy block: ${scenario}`, (t) => {
    assert.ok(block, "missing Snow repair copy block");
    const dir = mkdtempSync(join(tmpdir(), "firn-snow-repair-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const esp = join(dir, "esp");
    const uki = `EFI/Linux/bootc/bootc_composefs-${old}.efi`;
    writeFileSync(esp, original);
    writeFileSync(join(dir, "usb"), "");
    for (const folder of ["bin", "new", "usbfs", "efi/EFI/Linux/bootc", "efi/loader/entries", "rootfs/state/os/default/var/log/journal/id"]) {
      mkdirSync(join(dir, folder), { recursive: true });
    }
    if (["two-journals", "ambiguous-journal"].includes(scenario)) {
      mkdirSync(join(dir, "rootfs/state/os/default/var/log/journal/second"));
    }
    writeFileSync(join(dir, "efi/loader/entries/new.conf"), "do not carry this over");
    const ids = [old, staged];
    if (["three-deployments", "unrecorded"].includes(scenario)) ids.push(earlier);
    for (const id of ids) {
      writeFileSync(join(dir, `efi/EFI/Linux/bootc/bootc_composefs-${id}.efi`), `UKI for ${id}`);
      const deploy = join(dir, "rootfs/state/deploy", id);
      mkdirSync(join(deploy, "etc"), { recursive: true });
      symlinkSync("../../os/default/var", join(deploy, "var"));
      writeFileSync(join(deploy, `${id}.origin`), "");
      writeFileSync(join(deploy, "etc/passwd"), "tester:x:1000:1000::/home/tester:/bin/bash\n");
    }
    writeFileSync(join(dir, "replies"), [efiId, usbId, scenario === "unrecorded" ? unrecordedBoot : boot, "tester", usbId, scenario === "cancel" ? "" : efiId, ""].join("\n"));
    // Redirect the terminal and the device namespaces, and scale the fixture
    // down to a single 4 KiB block. Leave the checks and dd options intact.
    const script = block.replaceAll("</dev/tty", "<&9")
      .replace("$EUID == 0 && ", "")
      .replace("-b $dev", "-f $dev")
      .replaceAll("/dev/$(lsblk -dnro PKNAME", '"$F"/$(lsblk -dnro PKNAME')
      .replace("/run/snow-repair.XXXXXX", '"$F"/run.XXXXXX')
      .replace("2147483648", "4096");
    const { status, signal, error, stdout, stderr } = spawnSync("bash", ["--noprofile", "--norc", "-s"], {
      input: stubs + script, env: { PATH: process.env.PATH, F: dir, CASE: scenario, ESP_ID: efiId, USB_ID: usbId, BOOT: boot, OLD: old, STAGED: staged, EARLIER: earlier },
      timeout: 5000, encoding: "utf8",
    });
    assert.ifError(error);
    assert.equal(signal, null);
    const out = stdout + stderr;
    assert.notEqual(status, 125, out);
    if (["repair", "three-deployments", "two-journals"].includes(scenario)) {
      assert.equal(status, 0, out);
      assert.match(out, /original\.img: OK[\s\S]*repaired\.img: OK[\s\S]*Repair checked\./);
      assert.deepEqual(readFileSync(esp), repaired);
      const entries = join(dir, "new/loader/entries");
      assert.deepEqual(readdirSync(entries), ["bootc_snow-13-1.conf"]);
      assert.match(readFileSync(join(entries, "bootc_snow-13-1.conf"), "utf8"), new RegExp(`^uki /${uki}$`, "m"));
    } else {
      assert.notEqual(status, 0, out);
      assert.throws(() => readFileSync(join(dir, "wrote-esp")), { code: "ENOENT" });
      assert.deepEqual(readFileSync(esp), original);
      assert.match(out, {
        healthy: /expected the known EFI file system damage/,
        "extra-disk": /expected one internal disk/,
        "duplicate-partuuid": /EFI partition ID is missing or not unique/,
        "other-damage": /not just the known menu damage/,
        "bad-backup": /original\.img: FAILED/,
        cancel: /repair canceled/,
        unrecorded: /boot ID is missing or ambiguous in the journal/,
        "ambiguous-journal": /boot ID is missing or ambiguous in the journal/,
        "ambiguous-cmdline": /cannot match that boot to a single Snow deployment/,
        orphan: /deployment or startup file is missing/,
        "secure-boot": /turning off Secure Boot is not part of this repair/,
        encrypted: /need unencrypted Btrfs Snow/,
        ext4: /need unencrypted Btrfs Snow/,
        forky: /need a published trixie Snow build/,
        "mbr-usb": /need a GPT USB drive/,
        "low-space": /need at least 5 GiB free/,
      }[scenario]);
      if (["healthy", "unrecorded", "ambiguous-journal", "low-space"].includes(scenario)) {
        assert.match(out, /No internal EFI write was started\.\nNo backup copy was started\./);
      }
      if (scenario === "bad-backup") assert.match(out, /The USB copy was not verified/);
      if (scenario === "cancel") assert.match(out, /No internal EFI write was started\.\nKeep the checked original image/);
    }
  });
}
