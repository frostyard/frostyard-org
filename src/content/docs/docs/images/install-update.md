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
of three or more hops and a two-week soak on real hardware are not tested
yet. Move one machine first, and keep its backup for longer.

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

### Snow's boot menu appears, but you cannot sign in after a power cut

If Snow's boot menu lists both builds but the new one leaves you at a black
screen or without your account, restart. In Snow's boot menu, choose the build
that you were using before the update. Check the build number. Do not choose by
position alone. If you cannot tell which build it is, stop.

If the old build starts and you can sign in and see your files, follow
[Roll back](#roll-back) from that build. `Next boot: current deployment`
is expected here because you are already running the old build. After the
reboot, check that Snow starts on the old build by itself and that your files
are there. If
`snosi-update-status` reports `published image equals the rollback deployment`,
leave the failed build alone. Do not run `bootc rollback` again to return to it.

### Snow does not start after a power cut

Use this only if power failed while Snow restarted or shut down to apply an
update and the computer now drops back to its firmware instead of showing
Snow's boot menu. If you can start Snow from its boot menu, do not use this
repair. It is not for a disk that has disappeared, a disk passphrase prompt,
or a Secure Boot error.

This rebuilds the EFI System Partition, the small partition with the startup
files. It does not reinstall Snow. Use these steps only for unencrypted
trixie Snow on Btrfs with Secure Boot off. Stop if you share the disk with
another operating system, have more than one internal disk, see disk read
errors, or cannot identify the Snow you last signed in to. Do not guess or
try the install wizard.

The repair was tested in a VM with the installer attached as a CD and an
emulated backup USB. It was not tried on forky, encrypted disks, ext4, with
Secure Boot on, or on real hardware. A cut during the repair was not tested
and can leave the startup partition incomplete. Keep the backup even if the
repair fails.

#### Start the installer and identify both drives

Set aside a second USB drive with a GPT partition table, a FAT32 partition,
and at least 5 GiB free on that partition. If you need to prepare it, back up
its files and use a disk utility on another computer to create a GPT table and
one FAT32 partition. That erases the drive you select. Check its model,
serial and size first. Do not select the installer USB.

On that computer, copy only the long code block under [Check the damage,
save a copy, and rebuild the menu](#check-the-damage-save-a-copy-and-rebuild-the-menu).
Save it as plain text named `snow-repair.sh` at the top of the second USB
partition, not on the installer drive. Use Unix (LF) line endings.

Unplug other external drives. Start from a [checked installer USB drive](#download-and-check-firn).
On the Welcome screen, press **Ctrl+Alt+F2** and log in as `root` with no
password. The local text console uses English (US). Leave the installer
wizard on Welcome.

Run this once before and once after inserting the second USB drive. Do not
format either drive from the installer.

```bash
lsblk -o PATH,TYPE,SIZE,MODEL,SERIAL,TRAN,FSTYPE,PARTTYPE,PARTUUID,MOUNTPOINTS
```

Find the second USB by what appeared in the second list. It must say `usb`
on the disk row. Match the internal disk by model, serial and size. On that
disk look for two partitions: a 2 GiB `vfat` partition with type
`c12a7328-f81f-11d2-ba4b-00a0c93ec93b` and the Snow system partition, marked
`btrfs`. None of these partitions should have a mount point. If the disk or USB
is unclear, stop. Write down the `PARTUUID` of the EFI partition and the
`PARTUUID` of the partition on the **second USB**. Do not use a label or the
USB drive you booted from. Leave both drives connected until the repair ends.

Replace `REPLACE-ME` with the **second USB** partition ID. This copies the
script from that drive without writing to it.

```bash
(
  set -e
  usb=/dev/disk/by-partuuid/REPLACE-ME
  m=$(mktemp -d /run/snow-guide-usb.XXXXXX)
  trap 'rmdir "$m"' EXIT
  mount -t vfat -o ro,nosuid,nodev,noexec "$usb" "$m"
  trap 'umount "$m" && rmdir "$m"' EXIT
  cp "$m/snow-repair.sh" /run/snow-repair.sh
  umount "$m"
  trap - EXIT
  rmdir "$m"
  echo 'Script copied; USB unmounted.'
)
```

Continue only if you see `Script copied; USB unmounted.` If you mistyped the
USB partition ID, check it and run the whole copy block again. Stop on any
other error.

#### Check the damage, save a copy, and rebuild the menu

Run `bash /run/snow-repair.sh` from the same console. At its first two
prompts, enter the partition IDs you wrote down. At the boot list, enter the
boot ID of the last boot before the cut when you signed in and saw your
files. Each journal lists dates and times in UTC, newest last. If
you cannot match a row to that boot, press Enter to stop. Enter your Snow
account name when asked. Snow can have more than one boot journal after the
black-screen fault. If the same boot ID appears in more than one journal,
the script stops instead of picking one.

The script checks for a damaged `loader/entries` folder. It stops if the
folder looks intact or if the checks do not match. It checks a full copy of
the startup partition on the second USB before asking to write to the internal
disk. At the final prompt, check the disk and the Snow build. Type the EFI
partition ID again only if both match; press Enter to cancel.

Save this code in `snow-repair.sh` as described above.

```bash
(
  set -euo pipefail
  export LC_ALL=C
  umask 077
  stop() { printf 'Stopped: %s\n' "$*" >&2; exit 1; }
  ask() { printf '%s: ' "$1" >&2; IFS= read -r REPLY </dev/tty; }
  part() {
    [[ $1 =~ ^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$ ]] || return 1
    local dev
    dev=$(lsblk -nrpo PATH,PARTUUID | awk -v id="$1" '$2 == id {print $1}')
    [[ -b $dev && $(lsblk -dnro TYPE "$dev") == part ]] || return 1
    printf '%s\n' "$dev"
  }
  unused() { [[ -z $(lsblk -nrpo MOUNTPOINTS "$1" | tr -d '[:space:]') ]]; }
  [[ $EUID == 0 && $(hostname) == snosi-installer ]] || stop 'use the installer console'
  sb=$(mokutil --sb-state) || stop 'cannot check Secure Boot'
  grep -Fxq 'SecureBoot disabled' <<<"$sb" || stop 'turning off Secure Boot is not part of this repair'
  ask 'Internal EFI partition PARTUUID'; id=$REPLY
  ask 'Second USB partition PARTUUID'; usb_id=$REPLY
  esp=$(part "$id") || stop 'EFI partition ID is missing or not unique'
  usb=$(part "$usb_id") || stop 'USB partition ID is missing or not unique'
  disk=/dev/$(lsblk -dnro PKNAME "$esp")
  usb_disk=/dev/$(lsblk -dnro PKNAME "$usb")
  [[ $disk != "$usb_disk" && $(lsblk -dnro TRAN "$usb_disk") == usb ]] || stop 'need a separate USB drive'
  mapfile -t internal < <(lsblk -dnrpo PATH,TYPE,TRAN | awk '$2 == "disk" && $3 != "usb" {print $1}')
  [[ ${#internal[@]} == 1 && ${internal[0]} == "$disk" ]] || stop 'expected one internal disk'
  mapfile -t layout < <(lsblk -nrpo PATH,TYPE "$disk" | awk '$2 == "part" {print $1}')
  [[ ${#layout[@]} == 2 && ${layout[0]} == "$esp" ]] || stop 'not the two-partition Snow layout'
  root=${layout[1]}
  [[ $(blkid -ps TYPE -o value "$root") == btrfs ]] || stop 'need unencrypted Btrfs Snow'
  unused "$disk" && unused "$usb_disk" || stop 'a drive is in use'
  [[ $(lsblk -dnro PARTTYPE "$esp") == c12a7328-f81f-11d2-ba4b-00a0c93ec93b ]] || stop 'not an EFI System Partition'
  [[ $(blkid -ps TYPE -o value "$esp") == vfat && $(blkid -ps LABEL -o value "$esp") == EFI-SYSTEM ]] || stop 'not the Snow EFI file system'
  [[ $(lsblk -dnro PTTYPE "$usb_disk") == gpt && $(blkid -ps TYPE -o value "$usb") == vfat && $(blkid -ps VERSION -o value "$usb") == FAT32 ]] || stop 'need a GPT USB drive with a FAT32 backup partition'
  bytes=$(blockdev --getsize64 "$esp")
  [[ $bytes == 2147483648 && $(blockdev --getss "$esp") == 512 ]] || stop 'unexpected EFI partition size or sector size'
  volume=$(blkid -ps UUID -o value "$esp" | tr -d -)
  [[ $volume =~ ^[0-9A-Fa-f]{8}$ ]]

  w=$(mktemp -d /run/snow-repair.XXXXXX)
  mkdir "$w"/{efi,root,usb,new}
  backup_started=0 backup_checked=0 write_started=0
  shopt -s dotglob nullglob
  cleanup() {
    result=$?
    for m in new usb root efi; do
      if mountpoint -q "$w/$m"; then umount "$w/$m" || result=1; fi
    done
    if (( result != 0 )); then
      if (( write_started )); then
        printf 'The internal EFI write may be incomplete. Do not retry.\n' >&2
      else
        printf 'No internal EFI write was started.\n' >&2
      fi
      if (( backup_checked )); then
        printf 'Keep the checked original image on the second USB.\n' >&2
      elif (( backup_started )); then
        printf 'The USB copy was not verified. Do not use it to restore.\n' >&2
      else
        printf 'No backup copy was started.\n' >&2
      fi
    fi
    exit "$result"
  }
  trap cleanup EXIT
  check=0
  fsck.fat -n "$esp" >"$w/fat" 2>&1 || check=$?
  cat "$w/fat"
  [[ $check == 1 ]] || stop 'expected the known EFI file system damage'
  awk '
    $0 == "/loader/entries" {
      getline
      if ($0 ~ /^  Contains a free cluster \([0-9]+\)\. Assuming EOF\.$/) found++
      else unexpected=1
      next
    }
    /^(fsck\.fat |There are differences between boot sector and its backup\.$|This is mostly harmless\. Differences:|  [0-9]+:[[:xdigit:]]+\/[[:xdigit:]]+$|  Not automatically fixing this\.$|Reclaimed [0-9]+ unused clusters? \([0-9]+ bytes\)\.$|Dirty bit is set\.| Automatically removing dirty bit\.$|Free cluster summary wrong \(|  Auto-correcting\.$|Leaving filesystem unchanged\.$|$)/ {next}
    /^\/dev\/[^:]+: [0-9]+ files, [0-9]+\/[0-9]+ clusters$/ {next}
    {unexpected=1}
    END {exit !(found == 1 && !unexpected)}
  ' "$w/fat" || stop 'not just the known menu damage'
  mount -t vfat -o ro,nosuid,nodev,noexec "$esp" "$w/efi"
  [[ -d $w/efi/EFI/Linux/bootc && -d $w/efi/loader && ! -e $w/efi/loader/entries.staged ]]
  for entry in "$w/efi"/* "$w/efi/EFI"/* "$w/efi/EFI/Linux"/*; do
    case ${entry#"$w/efi/"} in
      EFI|loader|snosi-secure-boot-key.cer|EFI/BOOT|EFI/systemd|EFI/Linux|EFI/Linux/bootc) ;;
      *) stop 'unexpected files on the EFI partition' ;;
    esac
  done

  mount -t btrfs -o ro,rescue=nologreplay,nosuid,nodev,noexec "$root" "$w/root"
  sys=$w/root
  if [[ -d $sys/@/state/deploy && ! -e $sys/state ]]; then sys=$sys/@; fi
  deployments=("$sys"/state/deploy/*/)
  [[ ${#deployments[@]} -ge 2 ]] || stop 'expected at least two installed deployments'
  log=$(realpath -e "${deployments[0]}var/log/journal")
  [[ $log == "$sys"/* ]] || stop 'the journal is outside the Snow system'
  for d in "${deployments[@]}"; do
    [[ ! -L ${d%/} && $log == "$(realpath -e "${d}var/log/journal")" ]] || stop 'the deployments do not share one journal location'
  done

  journals=("$log"/*/)
  [[ ${#journals[@]} -ge 1 ]] || stop 'no installed boot journal'
  declare -A boots=()
  for journal in "${journals[@]}"; do
    [[ ! -L ${journal%/} ]] || stop 'unexpected journal link'
    list=$(journalctl --directory="$journal" --list-boots --no-pager) || stop 'cannot read a boot journal'
    printf '%s\n' "$list"
    while IFS= read -r recorded; do
      [[ $recorded =~ ^[0-9a-f]{32}$ ]] || continue
      if [[ -v boots[$recorded] ]]; then
        boots[$recorded]=
      else
        boots[$recorded]=$journal
      fi
    done < <(printf '%s\n' "$list" | awk '$1 ~ /^-?[0-9]+$/ {print $2}')
  done
  ask 'Last boot ID you signed in to before the cut'; boot=$REPLY
  [[ $boot =~ ^[0-9a-f]{32}$ && -n ${boots[$boot]:-} ]] || stop 'the boot ID is missing or ambiguous in the journal'
  cmdline=$(journalctl --directory="${boots[$boot]}" "_BOOT_ID=$boot" _TRANSPORT=kernel \
    --grep='^Command line:' -o cat --no-pager) || stop 'cannot read the recorded boot command line'
  [[ $cmdline == 'Command line: '* && $cmdline != *$'\n'* ]] || stop 'expected one recorded boot command line'
  mapfile -t ids < <(printf '%s\n' "$cmdline" | awk '{for (i=3; i<=NF; i++) if ($i ~ /^composefs=/) print substr($i,11)}')
  [[ ${#ids[@]} == 1 ]] || stop 'cannot match that boot to a single Snow deployment'
  old=${ids[0]#\?}
  [[ $old =~ ^[0-9a-f]{128}$ ]] || stop 'unexpected Snow deployment ID'
  deploy=$sys/state/deploy/$old
  uki=EFI/Linux/bootc/bootc_composefs-$old.efi
  [[ -d $deploy && ! -L $deploy && -f $deploy/$old.origin && -s $w/efi/$uki ]] || stop 'deployment or startup file is missing'
  ask 'Your Snow account name'; account=$REPLY
  [[ -n $account ]] && awk -F: -v u="$account" '$1 == u && $3 >= 1000 && $3 < 60000 {ok=1} END {exit !ok}' "$deploy/etc/passwd" || stop 'account not found in that deployment'
  objcopy -O binary -j .osrel "$w/efi/$uki" "$w/osrel.raw"
  tr -d '\000\r' <"$w/osrel.raw" >"$w/osrel"
  grep -Exq 'ID=(snow|"snow")' "$w/osrel" || stop 'the startup file is not Snow'
  version=$(sed -nE 's/^VERSION_ID="?(13)"?$/\1/p' "$w/osrel")
  build=$(sed -nE 's/^IMAGE_VERSION="?([0-9]{14})"?$/\1/p' "$w/osrel")
  [[ $version == 13 && $build =~ ^[0-9]{14}$ ]] || stop 'need a published trixie Snow build'

  lsblk -o PATH,SIZE,MODEL,SERIAL,TRAN,PARTUUID "$disk" "$usb_disk"
  ask 'Type the second USB partition PARTUUID to save the backup there'
  [[ $REPLY == "$usb_id" && $(part "$usb_id") == "$usb" ]] || stop 'backup canceled'
  mount -t vfat -o rw,nosuid,nodev,noexec,umask=077 "$usb" "$w/usb"
  free=$(df -B1 --output=avail "$w/usb" | awk 'NR == 2 {print $1}')
  [[ $free =~ ^[0-9]+$ ]] && (( free >= 5 * 1024 * 1024 * 1024 )) || stop 'need at least 5 GiB free on the second USB'
  folder=$(mktemp -d "$w/usb/snow-repair.XXXXXX")
  backup=${folder##*/}
  lsblk -o PATH,SIZE,MODEL,SERIAL,TRAN,PTUUID,PARTUUID "$disk" >"$folder/target.txt"
  backup_started=1
  dd if="$esp" of="$folder/original.img" bs=4M conv=fsync status=progress
  [[ $(stat -c %s "$folder/original.img") == "$bytes" ]]
  hash=$(sha256sum "$esp"); hash=${hash%% *}
  printf '%s  original.img\n' "$hash" >"$folder/original.sha256"
  sync -f "$folder"
  umount "$w/usb"
  mount -t vfat -o ro,nosuid,nodev,noexec "$usb" "$w/usb"
  (cd "$folder"; sha256sum -c original.sha256)
  backup_checked=1
  printf 'Backup checked in %s on the second USB.\n' "$backup"
  umount "$w/usb"

  mount -t vfat -o rw,nosuid,nodev,noexec,umask=077 "$usb" "$w/usb"
  image=$folder/repaired.img
  truncate -s "$bytes" "$image"
  mkfs.fat -F 32 -i "$volume" -n EFI-SYSTEM "$image"
  mount -t vfat -o loop,nosuid,nodev,noexec "$image" "$w/new"
  for entry in "$w/efi"/*; do
    if [[ ${entry##*/} != loader ]]; then cp -R -- "$entry" "$w/new/"; fi
  done
  mkdir -p "$w/new/loader/entries"
  for entry in "$w/efi/loader"/*; do
    if [[ ${entry##*/} != entries ]]; then cp -R -- "$entry" "$w/new/loader/"; fi
  done
  diff -qr --exclude=entries "$w/efi" "$w/new"
  printf 'title Snow Linux (build %s) %s\nversion %s\nuki /%s\nsort-key bootc-snow-0\n' \
    "$build" "$version" "$version" "$uki" >"$w/new/loader/entries/bootc_snow-$version-1.conf"
  umount "$w/new"
  fsck.fat -n "$image"
  [[ $(stat -c %s "$image") == "$bytes" ]]
  (cd "$folder"; sha256sum repaired.img >repaired.sha256)
  sync -f "$folder"
  umount "$w/usb"
  mount -t vfat -o ro,nosuid,nodev,noexec "$usb" "$w/usb"
  (cd "$folder"; sha256sum -c original.sha256 repaired.sha256)
  umount "$w/efi"

  lsblk -o PATH,SIZE,MODEL,SERIAL,TRAN,PTUUID,PARTUUID "$disk"
  printf 'Only boot entry: Snow build %s. Backup: %s.\n' "$build" "$backup"
  ask 'Type the internal EFI partition PARTUUID to replace only that partition'
  [[ $REPLY == "$id" && $(part "$id") == "$esp" ]] || stop 'repair canceled'
  unused "$esp" || stop 'the EFI partition is in use'
  [[ $(blockdev --getsize64 "$esp") == "$bytes" ]]
  current=$(sha256sum "$esp"); [[ ${current%% *} == "$hash" ]] || stop 'the EFI partition changed'
  write_started=1
  dd if="$image" of="$esp" bs=4M conv=nocreat,notrunc,fsync status=progress
  written=$(dd if="$esp" bs=4M iflag=direct status=none | sha256sum)
  expected=$(cat "$folder/repaired.sha256")
  [[ ${written%% *} == "${expected%% *}" ]] || stop 'readback did not match; keep the USB copy'
  fsck.fat -n "$esp"
  umount "$w/usb"
  umount "$w/root"
  printf 'Repair checked. Keep the backup USB.\n'
)
```

Continue only if you see `Repair checked. Keep the backup USB.` If the script
stops before the final confirmation, it has not written to the internal disk.
If it stops or power fails after you confirm the write, do not start over or
reinstall. Keep both USB drives, including the `original.img` and
`repaired.img` files, and get help. Keep the backup private.

#### Start the old Snow and check for updates

Shut down with `poweroff`. Remove both USB drives when the computer is off.
Start it. Sign in, open your files, and check that the booted build is the
one you chose:

```bash
sudo bootc status
sudo snosi-update-status --check
```

If Snow does not start, you cannot sign in, or your files are missing, stop.
Keep the backup. If the old build and files are there, use
[Update now by hand](#update-now-by-hand) to check for and stage an update,
or leave the hourly updater to do it. Keep the computer on power while it
updates and restarts. If the updater fails repeatedly after a cut download,
see [Recover after an interrupted update download](#recover-after-an-interrupted-update-download).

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
