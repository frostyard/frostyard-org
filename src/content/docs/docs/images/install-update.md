---
title: Install, update, and roll back
description: Install a Frostyard image with Firn, check and apply updates, roll back, and move from an nbc or A/B install.
---

This guide is the one procedure for every Frostyard image. Use it to install
with Firn, to check that updates arrive, to update by hand, to roll back, and
to leave an old nbc or A/B install. What each image ships stays on its own
page.

:::caution[Secure Boot is not production-ready yet]
Firn can install with Secure Boot on, but Frostyard does not yet claim
production Secure Boot support, signed updates, or signed rollback. Snow,
Floe, and Sundog have passed fresh installs in a lab VM, but that is not
hardware qualification. A normal Firn install does not make Secure Boot
production-ready. An existing install cannot convert to the secure layout in
place.
:::

## Choose an image

The Snow installer offers four images: [Snow](/docs/images/snow/),
[Snowfield](/docs/images/snowfield/), [Sundog](/docs/images/sundog/), and
[Floe](/docs/images/floe/). Each page says what the image is for and what it
ships. [Base](/docs/images/base/) is the shared foundation, not a choice. The
[documentation index](/docs/) lists everything else.

## Download and check Firn

Firn needs UEFI and erases the disk you pick. Use a target disk of at least
30 GiB, and a larger one if you can: applications, containers, Flatpaks,
homes, and updates all use disk space. The installer runs from RAM. Allow
at least 6 GiB of memory. Back up what you need, and read the backup from
another machine before you boot the installer.

If you are preparing the USB drive on Windows, follow the
[Windows steps](#prepare-the-usb-drive-from-windows).

Download and check the ISO in one block. The `native` in the URL is an old
folder name. It does not mean an A/B install.

```bash
(
  set -e
  base=https://repository.frostyard.org/isos/native/v1

  curl -fL "$base/snosi-installer-latest-x86-64.iso" -o snosi-installer.iso
  curl -fL "$base/SHA256SUMS" -o SHA256SUMS
  curl -fL "$base/SHA256SUMS.gpg" -o SHA256SUMS.gpg
  curl -fL \
    https://raw.githubusercontent.com/frostyard/snosi/main/shared/native-ab/keys/import-pubring.gpg \
    -o snosi-native-update-pubring.gpg

  keys="$(gpg --batch --show-keys --with-colons --fingerprint snosi-native-update-pubring.gpg)"
  fingerprint="$(
    printf '%s\n' "$keys" | awk -F: '
      $1 == "pub" { primary = 1 }
      $1 == "fpr" && primary { print $10; primary = 0 }
    '
  )"
  if [ "$fingerprint" != F37282A35CB6BDFEBFC8FE775A2EAC5C8216FD68 ]; then
    printf '%s\n' 'Wrong signing key fingerprint. Do not use this ISO.' >&2
    exit 1
  fi

  gpgv --keyring ./snosi-native-update-pubring.gpg SHA256SUMS.gpg SHA256SUMS
  expected="$(
    awk '$2 ~ /^snosi-installer_[0-9]{14}_x86-64\.iso$/ { print $1; exit }' SHA256SUMS
  )"
  if [ -z "$expected" ]; then
    printf '%s\n' 'No installer checksum found. Do not use this ISO.' >&2
    exit 1
  fi

  printf '%s  %s\n' "$expected" snosi-installer.iso | sha256sum -c -
)
```

Continue only if the block ends with `snosi-installer.iso: OK`. If any
command fails, do not write the ISO. Run the whole block again to download
and check fresh files.

## Write and boot the installer

Use a disk-imaging tool's Restore Disk Image operation, or write the ISO from
a Linux terminal. The target is the whole USB device, such as `/dev/sdb`, not
a partition such as `/dev/sdb1`.

1. Insert the USB drive and find it by size, model, and serial:

   ```bash
   lsblk -o NAME,PATH,SIZE,MODEL,SERIAL,TRAN,MOUNTPOINTS
   ```

   Your USB drive is in the list. Unmount every mounted partition on it.

2. Write the ISO from a terminal. Replace `/dev/REPLACE-ME` with the path to
   your USB drive. This permanently erases the selected disk. At the prompt,
   check that the size, model, and serial match your USB drive and that none
   of its partitions are mounted. Type the displayed device path only if
   those checks pass. Otherwise, press Enter to cancel. Do not reconnect
   drives between checking and writing.

   ```bash
   (
     set -e
     ISO=snosi-installer.iso
     DISK=/dev/REPLACE-ME  # replace with the whole USB device

     if ! test -f "$ISO" || ! test -b "$DISK"; then
       printf '%s\n' 'Need the ISO file and a block device. Nothing written.' >&2
       exit 1
     fi
     device_type="$(lsblk -dn -o TYPE -- "$DISK")"
     if [ "$device_type" != disk ]; then
       printf '%s\n' 'Select a whole disk, not a partition. Nothing written.' >&2
       exit 1
     fi

     lsblk -o NAME,PATH,SIZE,MODEL,SERIAL,TRAN,MOUNTPOINTS -- "$DISK"
     printf 'Type %s to erase it, or press Enter to cancel: ' "$DISK"
     if ! IFS= read -r confirmed </dev/tty || [ "$confirmed" != "$DISK" ]; then
       printf '%s\n' 'Canceled. Nothing written.' >&2
       exit 1
     fi

     sudo dd if="$ISO" of="$DISK" bs=4M status=progress conv=fsync
     sync
   )
   ```

   `dd` ends with a byte count. Wait for the command to finish before you
   remove the drive.

### Boot from the USB drive

Plug the USB drive into the machine you want to install on. Start or restart
it and open the firmware's one-time boot menu. Pick the UEFI entry for the
USB drive, not the disk you will install onto.

The boot menu waits 5 seconds, then starts **Install snosi (graphical)**.
Pick **Install snosi (console)** if you want the terminal wizard. Firn also
falls back to the terminal wizard when the machine has no usable display.

## Prepare the USB drive from Windows

1. Save the [Firn ISO](https://repository.frostyard.org/isos/native/v1/snosi-installer-latest-x86-64.iso)
   and [SHA256SUMS](https://repository.frostyard.org/isos/native/v1/SHA256SUMS).
   Open `SHA256SUMS` in Notepad.
2. Open PowerShell in the folder with the ISO. Replace the example filename
   with the name of the downloaded ISO and run:

   ```powershell
   $iso = '.\snosi-installer.iso'
   (Get-FileHash -LiteralPath $iso -Algorithm SHA256 -ErrorAction Stop).Hash
   ```

   Compare the result with the first value on the installer ISO line in
   `SHA256SUMS`. Letter case does not matter. If the command fails, the line is
   missing, or the values differ, stop and download both files again. A match
   checks the checksum only. To check the signature, use the
   [signature and checksum steps](#download-and-check-firn) from a Linux terminal.
3. Insert a USB drive you can erase. In [balenaEtcher for Windows](https://etcher.io/#download-etcher),
   choose **Flash from file** and open the ISO. Choose **Select target** and
   check the drive name and size before selecting your USB drive.
4. Choose **Flash!** to erase and write that drive. Wait for Etcher to finish.
   If Windows asks to format the drive, choose **Cancel**. Do not format it.
5. [Boot from the USB drive](#boot-from-the-usb-drive).

## Install with Firn

Firn runs on the local display. The terminal wizard also runs on the serial
console (`ttyS0`), so you can install a headless machine over serial. Run only
one installation at a time.

On **Welcome**, choose your
[keyboard layout for sign-in](/docs/tools/firn/#choose-a-keyboard-layout).

The installer downloads the system image. Plug in an Ethernet cable with
internet access, or connect to Wi-Fi before you continue.

On the graphical installer's **Welcome** page, Firn checks the connection.
If you're offline, it checks again on its own. Select **Check again** to retry
now. This does not check whether the image you choose can be downloaded.

To join Wi-Fi in the local terminal installer, choose your keyboard layout
on **Welcome**. If you see a **Network** step, choose **Open Wi-Fi**. Select
your network and use the layout you chose if asked for a password. Quit the
Wi-Fi tool to return to the installer.

In the graphical installer, choose your keyboard layout on **Welcome**.
Use the steps below to run the `firn-wifi` command shown there. On older
media without **Open Wi-Fi** or a `firn-wifi` command, use `nmtui` instead.

1. Press **Ctrl+Alt+F2** to open a local text console. Log in as `root`.
   The text console uses English (US) until `firn-wifi` loads your chosen layout.
2. If **Welcome** showed a `firn-wifi` command, run it as shown. Select your
   network and use your chosen layout if asked for a password. If the layout
   does not load, retry or plug in Ethernet.

   On older media, run `nmtui`. Choose **Activate a connection** and select
   your network. Use English (US) if asked for a password.
3. Once connected, quit the Wi-Fi tool and run `chvt 1` to return to the installer.

The Wi-Fi helper on `snosi-installer_20261230173602` supports English (US),
English (UK), German, German (no dead keys), and French.

The serial console on this ISO runs the installer and does not offer a shell.

Once you are connected, install with Firn:

1. Pick the image you chose.
2. Pick the target disk. Firn lists each disk by path, model, serial, size,
   and transport. It refuses the installer drive, mounted or ambiguous disks,
   and disks too small for the image.
3. Pick the filesystem. Set the hostname, locale, and time zone.
   On the graphical installer's **Region** page, type a city name in
   **Time zone** and pick a match.
4. Choose your encryption and Secure Boot settings. If the graphical installer
   finds a TPM 2.0, it selects encryption with the TPM to open the disk at
   startup. Without a TPM, choose **Passphrase** if you want encryption. Type
   the disk passphrase and one-time
   MokManager password using English (US). For the account password, use the
   layout Firn shows on **Account**. Add SSH keys if you want them. On Snow,
   Snowfield, and Sundog, Firn offers an optional **core app set** of system
   Flatpaks for tasks like opening PDFs, viewing photos, and playing videos.
   Floe has no core app set.
5. Read the recipe Firn shows. Type the exact path of the target disk to
   confirm the erase. A wrong path stops the install before anything is
   written. The Snow installer checks the image against the Frostyard Cosign
   key before it writes the disk.
6. If the Snow installer shows a recovery key, [save it before you continue](#save-your-recovery-key).
   Wait for the install to finish.
7. Reboot and remove the installer USB drive.

### Save your recovery key

The Snow installer gives you a recovery key if you choose to have the TPM
open the disk without a fallback passphrase. Keep the key where you can reach
it without this computer.

On the current ISO, the install pauses while you save the key. In the console
installer, write down all four groups in order and press **Enter**. If an older
graphical installer only asks you to confirm, write down the whole key and
follow its prompt.

In the current graphical installer:

- **Save to USB…**: Choose a separate, unmounted FAT32 or exFAT drive.
  **USB copy checked** means the installer read the file back and it matched.
  Remove the drive, then select **Continue installation**. Keep
  `firn-recovery-key.txt` private: it holds the key in plain text.
- **Show QR code**: Scan it with a private offline scanner and save the key text.
- Or write down all four groups of eight letters in order.

For a scanned or written copy, select **Check my copy**. Type the two groups
the screen asks for from your saved copy, then select **Continue installation**.

### Enter the recovery key at boot

If the TPM cannot open the disk, type the key you saved for this disk at the
disk passphrase prompt, not at the Secure Boot enrollment or sign-in screen.
On installs from the current ISO, that prompt uses English (US) even if you
chose another sign-in layout.

Type the whole key in lowercase, without spaces or hyphens. The current ISO
gives you 32 letters. If you saved a 64-character hex key on older media,
keep using that key. Updates do not change it.

### Enroll the MOK

If Firn staged a request to enroll snosi's key, the blue MokManager menu
opens without a countdown at the next boot. Answer it right away: if you
wait, the machine can restart on its own and lose the request. If you see a
countdown after installing from older media, press a key before it ends.
Choose **Enroll MOK** only if you expect an enrollment.

1. Choose **Enroll MOK**.
2. Choose **Continue**, then **Yes**.
3. Enter the one-time MOK password you set in Firn, using the English (US) layout.
4. Choose **Reboot**.

If you miss the menu and see "Verification failed: (0x1A) Security Violation",
[recover the enrollment](#recover-from-a-missed-mok-enrollment).

### Recover from a missed MOK enrollment

You do not need to install again or turn off Secure Boot.

On current installer media, Firn saves `snosi-secure-boot-key.cer` on the EFI
System Partition when it prepares the Secure Boot chain for enrollment.
You can enroll it without the installer USB drive or the one-time password:

1. At "Security Violation", select **OK**. Press a key if you see a countdown.
   If asked for an existing MokManager password, enter it.
2. Select **Enroll key from disk**, then **EFI-SYSTEM**, then
   `snosi-secure-boot-key.cer`.
3. Select **View key 0**. The file name alone is not enough: compare the
   fingerprint with snosi's:

   ```text
   E6 E0 44 C0 19 2C 2B DA A5 D9 A0 CB 7D 57 25 14 49 7B 49 49
   ```

4. If it does not match, stop. Do not enroll the key. If it matches, press a
   key to go back and select **Continue**, **Yes**, then **Reboot**.

#### Use a verified installer USB drive

If you used an older installer or the key file is missing, start from a
USB drive written from an [ISO you verified](#download-and-check-firn).

1. Press **Ctrl+Alt+F2** and log in as `root`. There is no password.
2. Run these commands. `mokutil --import` asks for a new one-time password.

   ```bash
   openssl x509 -in /usr/lib/snosi/mok.crt -outform DER -out /tmp/snosi.cer
   mokutil --import /tmp/snosi.cer
   mokutil --timeout -1
   poweroff
   ```

3. Remove the USB drive and start the machine. [Enroll the MOK](#enroll-the-mok)
   with the new password.

## After installation

Log in as the user you created. Check the system:

```bash
systemctl is-system-running
sudo bootc status
sudo snosi-update-status --check
systemctl list-timers bootc-update-stage.timer
```

- `systemctl is-system-running` prints `running`. It prints `degraded` when a
  unit failed: run `systemctl --failed`.
- `bootc status` names the image the machine follows. If it names none, see
  [Troubleshooting](#troubleshooting).
- `snosi-update-status --check` prints a `Registry:` line. It ends with
  `this machine is current` when no newer image is published.
- The timer is listed with its next run.

## How updates arrive

Every image runs `bootc-update-stage.timer`. It fires every hour, with a random
delay of up to 15 minutes. A run that the machine missed while it was off
starts at the next boot. Each run does this:

1. Checks the image the machine follows and downloads it as needed.
2. Stops if the pulled image is already running or already staged.
3. Stops if the pulled image is the one you rolled back from. See
   [Roll back](#roll-back).
4. Stages the new version with bootc, and checks that bootc staged the image
   it pulled.

The staged version starts at your next normal reboot. The stager does not
force a reboot. Keep about twice the image size free in `/var`, because the
pull lands there first.

Check the state:

```bash
sudo snosi-update-status
sudo snosi-update-status --pkg-diff
journalctl -u bootc-update-stage.service
```

`snosi-update-status` needs root. Its output starts like this:

```text
Running:    snosi <version>
Following:  <image>
Last check: up to date (<time>)
```

The `Running:` line has your version, and `Following:` has the image you
installed. The `Last check:` line is one of:

| You see | It means |
| --- | --- |
| `up to date` | The running image is the published one. |
| `update to <version> staged` | A new version is staged. A `Staged:` line follows and ends with `reboot to apply`. |
| `published image equals the rollback deployment` | You rolled back, and no newer image is published yet. |
| `FAILED` | The last run failed. Read the journal command above. |
| `none recorded this boot` | The timer has not run since the boot. |

`--pkg-diff` lists the Debian package changes between the running and the
staged image. `--check` also queries the registry and compares versions.

You may also see these messages:

- On a login to a headless machine, the message of the day says
  that an update was staged or warns that the last check failed.
- On a desktop, a notification titled `System update ready` appears once for
  each staged update.

The check result lives in `/run/snosi`, so a reboot clears it until the next
run.

### System extension updates

Enabled extensions update on their own: a new version is staged and starts at the next boot. See [Automatic updates](/docs/sysexts/manage/#automatic-updates). To stop the automatic updates on a machine, run:

```bash
sudo systemctl mask --now updex-update.timer
```

## Update now by hand

Run the stager yourself instead of waiting for the timer:

```bash
sudo systemctl start bootc-update-stage.service
sudo snosi-update-status
```

The first command returns when the pull and the staging are done. The second
shows `update to <version> staged` and a `Staged:` line. If it shows
`up to date`, there is nothing new.

Do not run `bootc upgrade` by hand. Use the stager to check for and stage
updates.

Then apply the update:

```bash
sudo systemctl reboot
```

After the reboot, `sudo bootc status` shows the new version as the booted
deployment.

## Roll back

Roll back to the previous version:

```bash
sudo bootc rollback
sudo systemctl reboot
```

After the reboot, `sudo bootc status` shows the previous version as the booted
deployment. Your data in `/var` (homes, Podman, the journal) is shared by all
versions, so a rollback keeps what you wrote after the update.

The updater does not stage the version you rolled back from again. The next
hourly run records `published image equals the rollback deployment` in
`snosi-update-status`. The updater stages the next published image as usual.

`bootc rollback` does not change your system extensions. They stay in `/var`
and merge again on the older image. `bootc rollback` creates no extension
rollback hold. Enabled extensions keep their normal updates, subject to their
own rollback holds and to the image requirement. An extension
built for a newer image can fail on an older one. If it does, roll it back,
stop its updates, or remove it, as in
[Roll back an extension](/docs/sysexts/manage/#roll-back).

## Move from an nbc or A/B install

Old nbc and native A/B installs got no new images or updates after
2026-09-30. An nbc host cannot convert to bootc in place: it has no bootc
deployment to adopt. You back up, install fresh with Firn, and restore.

The bootc install and single-hop updates are tested in QEMU/KVM. Update chains
of three or more hops, power loss during an update, and a two-week soak on
real hardware are not tested yet. Move one machine first, and keep its backup
for longer.

### Find out what you have

Run these on the host:

```bash
bootc status --format json | jq .spec.image
grep -o 'composefs=[^ ]*' /proc/cmdline
```

- A bootc install prints the image reference, and the second command prints
  a `composefs=` value.
- An nbc install prints `null`, and the second command prints nothing.

An old image can also show an end-of-life notice at login. If you have a
bootc install, you have nothing to move: stop here.

### Back up first

The reinstall erases the target disk. Save these to storage that is not the
target disk:

| What | Where | Note |
| --- | --- | --- |
| Your `/etc` changes | Archive `/etc`, or diff it against `/usr/etc` | On the new system, restore only the changes: hostname, NetworkManager profiles, your own config files. Do not copy the old `/etc` over the new one. |
| Machine identity (optional) | `/etc/ssh/ssh_host_*`, `/etc/machine-id` | Keep them only if you need the same SSH host keys or machine ID. Otherwise the first boot makes new ones. |
| Homes and app data | `/var/home`, and the data directories your services use | `/home` is a bind to `/var/home`. |
| Podman | Named volumes (`podman volume export`), the image list, Quadlet and systemd units | Images can be pulled again. Volumes cannot. |
| Tailscale | `/var/lib/tailscale` | With it, the node keeps its identity. Without it, run `tailscale up` and authorize the node again. |
| Himmelblau and Entra | `/var/lib/himmelblau`, and `/etc/himmelblau` if you changed it | Without them, join Entra again and enroll cached credentials again. |
| Enabled system extensions | `ls /etc/sysupdate.*` | Extensions start switched off. Write down which ones you enabled. |
| Other changes | Crontabs, timers you added, anything you installed by hand | A hand-installed package does not survive. Put it in a system extension or reinstall it. |

Read the backup from another machine before you go on.

Nothing on the host changes until the installer writes the disk, so you can
power off before that and lose nothing. After the write starts, there is no
way back to the old system on that disk. If you cannot accept that, image the
disk first, or install onto a replacement disk and keep the old disk.

### Reinstall and restore

1. Follow [Download and check Firn](#download-and-check-firn) through
   [Install with Firn](#install-with-firn). Pick a current image. Older
   variants such as `snowloaded` are not offered.
2. Restore the data in `/var`: homes into `/var/home`, Podman volumes, and
   app data. Keep the owners and UIDs the same as the users you created at
   install.
3. Restore your `/etc` changes only. Use `hostnamectl set-hostname`, `nmcli`,
   or a drop-in file in preference to a copied directory.
4. Restore `/var/lib/tailscale`, or run `tailscale up`. Restore or rejoin
   Himmelblau.
5. Enable your system extensions again with [Updex](/docs/tools/updex/). Then
   check them with `systemd-sysext status`.
6. Recreate your Podman workloads from the volumes and unit files, and pull the
   images.

Check that the host is migrated:

```bash
sudo bootc status
systemctl is-system-running
systemctl --failed
systemctl list-timers bootc-update-stage.timer
journalctl -u bootc-update-stage.service
```

`bootc status` shows an image reference, not `null`. `is-system-running`
prints `running`, and `--failed` lists 0 units. The timer shows a next run.
After its first run, the journal says the update was pulled or that there is
nothing to stage.

Last, check your workloads: login and home contents, Tailscale, Entra sign-in,
Podman services, and the merged extensions.

## Troubleshooting

If startup asks for the disk passphrase you set in the Snow installer, press the
same keys you pressed in its English (US) layout. If you typed the passphrase
on a different layout over serial, SSH, or on a separate desktop, type the same
characters using English (US) at startup. If you saved a recovery key for
this disk, you can [enter it at the same prompt](#enter-the-recovery-key-at-boot).

If your first Snow sign-in with the German keyboard layout rejects an account
password you set on older media, enter the characters that a US keyboard would
produce from the keys you pressed in the graphical installer. On the German
sign-in screen, type `y` where you pressed `z`, `z` where you pressed `y`, and
use the German key for each symbol the US layout produced. With the standard
German layout, press Space after `^` or a backtick to enter that character.
See [account password recovery](/docs/tools/firn/#account-password-refused-after-an-older-install).

| Symptom | Check | Fix |
| --- | --- | --- |
| `bootc status --format json \| jq .spec.image` prints `null` | The host is not managed by bootc. It is an old nbc or native A/B install. | See [Move from an nbc or A/B install](#move-from-an-nbc-or-ab-install). |
| The fingerprint, the signature, or the checksum fails | The download is damaged or is not the published one | Stop. Do not write the ISO. Download the files again. |
| `snosi-update-status` shows `Last check: FAILED` | `journalctl -u bootc-update-stage.service` | Check the network and free space in `/var`, then [update by hand](#update-now-by-hand). If updates keep failing after a download was cut off, see [Recover after an interrupted update download](#recover-after-an-interrupted-update-download). |
| Staging fails for lack of space | Free space in `/var` against the image size | Free space or grow the disk. Keep about twice the image size free. |
| No update is staged | `systemctl list-timers bootc-update-stage.timer` | Wait for the next hourly run, or [update by hand](#update-now-by-hand). |
| `snosi-update-status` shows `published image equals the rollback deployment` | You rolled back, and no newer image is published | Nothing to fix. The updater waits for the next published image. |
| Startup stops at `Security Violation` after you missed the key menu | Secure Boot is on and the key was not enrolled | [Recover from a missed MOK enrollment](#recover-from-a-missed-mok-enrollment). |

### Recover after an interrupted update download

A cut-off download can damage the Podman storage that older Snow systems use
for updates. Later update attempts can keep failing. `sudo snosi-update-status`
shows `Last check: FAILED`. On a headless system, the login message can show
`WARNING: the last OS update check FAILED`.

Check the update journal:

```bash
sudo journalctl -u bootc-update-stage.service
```

Look for repeated Podman errors about image storage during the download. A
failed check by itself does not mean you need this repair.

The repair checks the same Podman storage used by containers you run as root.
It can remove damaged images that no container uses. It leaves containers and
the images they use in place. Do not add `--force`.

```bash
sudo podman system check --repair
```

Run the next command even if the repair reports errors. The update can still
stage when a container keeps the repair from removing a damaged image.

```bash
sudo systemctl start bootc-update-stage.service
sudo snosi-update-status
```

Look for a `Staged:` line ending in `reboot to apply`. Restart to apply the
update.

## See also

- [Install a Frostyard image](/install)
- [Firn: reinstall from a recipe](/docs/tools/firn/)
- [Snow](/docs/images/snow/)
- [Snowfield](/docs/images/snowfield/)
- [Sundog](/docs/images/sundog/)
- [Floe](/docs/images/floe/)
- [Base](/docs/images/base/)
- [Updex](/docs/tools/updex/)
- [nbc to bootc migration runbook](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/docs/nbc-to-bootc-migration.md)
- [Bootc Secure Operations runbook](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/docs/bootc-secure-operations.md)

## Sources

Current memory guidance: [live installer requirements](https://github.com/frostyard/snosi/blob/34295c570e3ae2b43b24e62a713613b8bf165c0f/shared/firn-installer/README.md#boot-menu-graphical-or-console).

Reviewed 2026-10-27 against snosi commit
[`b2858ca0222814c395cf8248db98f3e096d57dc9`](https://github.com/frostyard/snosi/tree/b2858ca0222814c395cf8248db98f3e096d57dc9)
(tag `2026-10-26.7`).

- [`README.md`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/README.md)
- [Firn after booting from USB](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/docs/installing.md#install-with-firn)
- [Snow and Snowfield core app set (`flatpaks/snow.json`)](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/flatpaks/snow.json)
- [Sundog core app set (`flatpaks/sundog.json`)](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/flatpaks/sundog.json)
- [Core app sets by image (`flatpaks/core-flatpaks.py`)](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/flatpaks/core-flatpaks.py#L50-L58)
- [`docs/nbc-to-bootc-migration.md`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/docs/nbc-to-bootc-migration.md)
- [`docs/2026-07-03-bootc-migration-record.md`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/docs/2026-07-03-bootc-migration-record.md)
- [`docs/bootc-secure-operations.md`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/docs/bootc-secure-operations.md)
- [`docs/adr/0015-retire-native-ab-images-and-nbc-installs.md`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/docs/adr/0015-retire-native-ab-images-and-nbc-installs.md)
- [`docs/adr/0018-remove-native-ab-and-nbc-lanes.md`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/docs/adr/0018-remove-native-ab-and-nbc-lanes.md)
- [`shared/native-ab/keys/import-pubring.gpg`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/shared/native-ab/keys/import-pubring.gpg)
- [`mkosi.images/base/mkosi.extra/usr/libexec/bootc-update-stage`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/base/mkosi.extra/usr/libexec/bootc-update-stage)
- [`mkosi.images/base/mkosi.extra/usr/lib/systemd/system/bootc-update-stage.service`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/base/mkosi.extra/usr/lib/systemd/system/bootc-update-stage.service)
- [`mkosi.images/base/mkosi.extra/usr/lib/systemd/system/bootc-update-stage.timer`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/base/mkosi.extra/usr/lib/systemd/system/bootc-update-stage.timer)
- [`mkosi.images/base/mkosi.extra/usr/lib/systemd/system-preset/04-bootc-update.preset`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/base/mkosi.extra/usr/lib/systemd/system-preset/04-bootc-update.preset)
- [`mkosi.images/base/mkosi.extra/usr/bin/snosi-update-status`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/base/mkosi.extra/usr/bin/snosi-update-status)
- [`mkosi.images/base/mkosi.extra/usr/libexec/bootc-update-notify`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/base/mkosi.extra/usr/libexec/bootc-update-notify)
- [`mkosi.images/base/mkosi.extra/etc/update-motd.d/86-bootc-update-staged`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/base/mkosi.extra/etc/update-motd.d/86-bootc-update-staged)
- [snosi `docs/design/sysexts.md`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/docs/design/sysexts.md)
- [Updex ADR-0016](https://github.com/frostyard/updex/blob/ce3900e5f2eded725ddc5afd8b532992e573200e/docs/adr/0016-automatic-sysext-updates-apply-at-next-boot.md)
- [Murbella's review: extensions after `bootc rollback` (frostyard-org#27)](https://github.com/frostyard/frostyard-org/pull/27#pullrequestreview-5630385504)

For interrupted update downloads:

- [snosi #1632: failure after a cut-off download and the repair commands](https://github.com/frostyard/snosi/pull/1632)
- [Podman repair options](https://github.com/containers/podman/blob/v5.4.2/docs/source/markdown/podman-system-check.1.md)

For the current installer:

- [ISO build `snosi-installer_20261230173602`](https://github.com/frostyard/snosi/actions/runs/52803892943): [Firn v0.15.1 packages](https://github.com/frostyard/snosi/blob/e3f1a3a6f6340e57eb8199aebb064bb73b16f9d9/shared/firn-installer/mkosi.conf#L209-L219), [shared image picker](https://github.com/frostyard/snosi/blob/e3f1a3a6f6340e57eb8199aebb064bb73b16f9d9/shared/firn-installer/catalog.json), [default boot entry](https://github.com/frostyard/snosi/blob/e3f1a3a6f6340e57eb8199aebb064bb73b16f9d9/shared/firn-installer/tools/build-iso.sh#L215-L228).
- Wi-Fi on this build: [Firn after booting from USB](https://github.com/frostyard/snosi/blob/e3f1a3a6f6340e57eb8199aebb064bb73b16f9d9/docs/installing.md#install-with-firn) and [the helper's accepted layouts](https://github.com/frostyard/snosi/blob/e3f1a3a6f6340e57eb8199aebb064bb73b16f9d9/shared/firn-installer/tree/usr/bin/firn-wifi#L7-L10).
- [Graphical installer and recovery-key checks](https://github.com/frostyard/firn/blob/e44fc9798d6164d51528d2cb3ab7324e4b488b11/site/content/guides/graphical-installer.md#confirm-and-finish)
- [Encryption choices](https://github.com/frostyard/firn/blob/e44fc9798d6164d51528d2cb3ab7324e4b488b11/gui/internal/installer/pages.go#L462-L484)
- [Key formats and console prompt](https://github.com/frostyard/firn/blob/e44fc9798d6164d51528d2cb3ab7324e4b488b11/site/content/guides/disks-and-encryption.md#keep-the-recovery-material)
- [Startup keyboard layout](https://github.com/frostyard/snosi/blob/3224baaf207044759e6fe37e7f1f2d1bf60edb5c/shared/firn-installer/README.md#keyboard-layouts-on-the-live-iso)
- [Secure Boot and missed enrollment](https://github.com/frostyard/firn/blob/e44fc9798d6164d51528d2cb3ab7324e4b488b11/site/content/guides/secure-boot.md#recover-from-a-missed-enrollment)

Also checked:

- [Firn’s core app set prompt](https://github.com/frostyard/firn/blob/0a848058ce59dd72e5d2cd56aa9ae965e7a85010/internal/tui/wizard_pages.go#L479-L494)
- [shim’s MokManager reboot menu (`MokManager.c`)](https://github.com/rhboot/shim/blob/5914984a1ffeab841f482c791426d7ca9935a5e6/MokManager.c#L2310-L2314)
