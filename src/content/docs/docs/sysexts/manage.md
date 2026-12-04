---
title: Manage system extensions
description: "Find, enable, check, update, roll back, and remove a system extension on a Frostyard bootc image."
follows:
  repo: frostyard/updex
  tag: v2.4.1
---

A system extension is an EROFS image that adds files to `/usr` only. Every
Frostyard bootc image carries a definition for each extension in the catalog,
switched off. The extension itself is not in the image: Updex turns it on and
downloads it. This guide covers the whole lifecycle of one extension: find it,
enable it, check it, update it, roll it back, and remove it.

## Before you start

You need:

- Root access to enable, update, and remove an extension. Checks that change
  nothing run without `sudo`.
- Network access to `https://repository.frostyard.org/ext/`.
- Free space in `/var` for the download and the installed image.

This guide follows Updex v2.4.1. Check your version:

```bash
updex --version
```

The output shows the version. An older Updex can lack a command or print
different messages.

## Find an extension

See what Updex found:

```bash
updex components
updex features list
```

The first table lists each component, the source directory that provides it,
and its feature count. The second lists each feature, its description, its
enabled state, its origin, and its transfers.

Limit a command to one component:

```bash
updex features list --component=docker
```

The table lists only the Docker feature.

The [extension catalog](/docs/sysexts/) lists every published extension. Your
image ships its definitions in `/usr/lib/sysupdate.<name>.d/`, and it can
enable only the features it has files for. If `updex features list` does not show an
extension, your image cannot enable it.

## Enable an extension

Enable a feature for the next update:

```bash
sudo updex features enable <name>
```

Replace `<name>` with a feature name from `updex features list`. The output
says `Feature '<name>' enabled.` and then
`Run 'updex features update' to download extensions.` The command writes one
drop-in, `/etc/sysupdate.<name>.d/<name>.feature.d/00-updex.conf`, which sets
`Enabled=true`. It does not download the image.

Enable it and download it now:

```bash
sudo updex features enable <name> --now
```

The output says `Feature '<name>' enabled.` and lists the downloaded files.
With `--now`, Updex writes the drop-in, downloads the image, checks its SHA256
hash against the signed manifest, creates the link, and refreshes the merge.

The refresh also creates the users, groups, and directories that the extension
declares, before systemd reloads. Its units can then start at once, with no
reboot.

## Check that it works

Check the merge:

```bash
systemd-sysext status
```

The output lists the merged extensions. `<name>` is in the list.

The live link is `/var/lib/extensions/<name>.raw`. It points to the chosen
image file in `/var/lib/extensions.d/`, named
`<name>_<version>_<os>_<arch>.raw`. The transfer file sets
`CurrentSymlink=<name>.raw`, which would put a second link in
`/var/lib/extensions.d/`. Updex deletes that one on install.

If the extension has a service, check it with the unit name from its page:

```bash
systemctl status <name>.service
```

The unit is active. The extension ships a preset that enables the service and a
`multi-user.target.d/10-<name>.conf` drop-in with `Upholds=`. Some extensions
uphold a small setup unit that starts the service, for example
`k3s-sysext-setup.service`, because systemd retries an upheld unit whose start
condition fails. Only a `Type=oneshot` unit with `RemainAfterExit=yes` can carry
a condition and be upheld. The drop-in is new to systemd after the post-merge
`daemon-reload`, so it starts the unit when `multi-user.target` activates. A preset alone would not work: at boot, PID
1 scans unit files before the extension is merged.

At boot, `reload-sysext.service` runs `systemd-sysusers`,
`systemd-tmpfiles --create --graceful`, a `systemd-sysctl` replay of the
inotify, `fs.aio-max-nr`, and `kernel.keys` limits, and `systemctl
daemon-reload` after the merge. A refresh by Updex (`--now`, or
`features update` without `--no-refresh`) also runs `systemd-sysusers`
and `systemd-tmpfiles --create`, but not the `systemd-sysctl` replay: an
extension's kernel limits apply at the next boot. With an Updex older than
v2.1.3, a refresh creates no users or groups, and a unit that needs one
fails until you reboot.

If a unit shows `failed` with `start-limit-hit`, systemd stopped starting it.
Run `sudo systemctl reset-failed <unit>`, then `sudo systemctl start <unit>`,
or reboot.

Frostyard transfers set `Verify=true`. Updex reads `SHA256SUMS` from the
transfer's source and checks the detached signature in `SHA256SUMS.gpg` against
the systemd keyring. Only then does it trust the hashes in that file, and it
checks the downloaded image against its hash. A missing signature or a bad one
stops the command, and no image is installed.

The base image ships the Frostyard repository key at
`/usr/lib/systemd/import-pubring.gpg`. Updex uses the first of these files
that exists: `/etc/systemd/import-pubring.gpg`, then
`/usr/lib/systemd/import-pubring.gpg`. If you create the `/etc` file, it must
also hold the Frostyard key, or every Frostyard download fails verification.

If `enable --now` exits with a refresh error (`refresh_error` in JSON), the
download worked, but the activation did not. If the output says `activation did
not finish`, the extension is merged, but its users and groups can be missing:
reboot. Otherwise Updex cannot tell what is merged. The output then says
`reboot to activate them`: reboot. An Updex older than v2.1.4 says `run
'systemd-sysext refresh' (or reboot)` here. Reboot all the same. Do not refresh by
hand: a `sudo systemd-sysext refresh` merges the extension, but it does not
create the extension's users and groups. After the reboot, check
`systemd-sysext status`.

## Update

See what you can update to. This changes nothing:

```bash
updex features check
```

The table has a row for each enabled feature that has transfers, with the
current version, the running and linked versions, the newest version, and
`UPDATE`. `UPDATE` normally shows `yes` or `no`. It can also show:

- `error`: Updex could not check that component. The command exits non-zero.
  Do not read an error row as `no`.
- `needs image >= <value>`: a staged revision needs a newer base image. See
  [An extension that needs a newer image](#an-extension-that-needs-a-newer-image).
- `held (rejected <version>)` or `held (by rollback of <feature>: <reason>)`: a rollback
  holds the extension. See [Roll back](#roll-back).

The current version is the one that the link
`/var/lib/extensions/<name>.raw` points to. If the newest image is already on
disk but the link names an older one, `UPDATE` normally shows `yes`.

`RUNNING` is the version merged now. `LINKED` is the version that the next
boot merges. `features list` shows both columns too. When they differ, the
output ends with a `PENDING REBOOT:` line: the update is linked and waits for
a reboot.

Install the newest versions:

```bash
sudo updex features update
```

Each row shows the status `downloaded` or `up to date`. Updex downloads and
verifies each new image, switches the link, removes old versions, and refreshes
the merge.

If the newest image is already on disk and only the link names an older one,
Updex downloads nothing. It repoints the link and prints
`Linked staged version <version>`. The row shows `linked`, and the refresh
then activates the version. With `--no-refresh`, or when the refresh fails,
the new version runs after the next reboot. If Updex prints
`refresh skipped: ...`, it could not refresh safely, and the output says why:
a revision needs a newer running image, or Updex cannot check one. The links
stay, and the change takes effect at the next boot. Do not run
`systemd-sysext refresh` by hand: it merges a revision that the running image
may not support, and it does not create the extension's users and groups. With `--json`, each feature result has
`refresh_skipped` with this reason. See [The link and an immediate refresh are
checked against different
images](https://github.com/frostyard/updex/blob/7aea0816be5745d285945eca03ed872661cc2b88/docs/specs/cli-reference.md#the-link-and-an-immediate-refresh-are-checked-against-different-images)
for the refresh rules.

Take the update at the next boot instead of now:

```bash
sudo updex features update --no-refresh
```

Updex downloads, verifies, and links the new version, but does not run
`systemd-sysext refresh`. Nothing changes in the running system. The new
version runs after the next reboot. `--no-refresh` is a global flag: the
timer below uses it too.

Keep old versions:

```bash
sudo updex features update --no-vacuum
```

Without the option, Updex keeps the number of versions that the transfer sets
in `InstancesMax`, which is 2 by default. It also keeps the linked image, the
merged image, and a version that a rollback rejected.

The image file names carry the OS version (`%w`), so each Debian suite has its
own images. From v2.3.1, an update also removes the images of other suites, but
keeps the newest one of each. A switch back can then link it without a
download. With systemd older than 258, as on Debian trixie, every other-suite
image stays while the extension is merged. See [What the vacuum
keeps](https://github.com/frostyard/updex/blob/7aea0816be5745d285945eca03ed872661cc2b88/docs/specs/cli-reference.md#what-the-vacuum-keeps).

Preview an update without a change:

```bash
sudo updex --dry-run features update
```

The output starts with `[DRY RUN]` and shows `would download` where it would
change something.

A refresh swaps `/usr` under the running system, and a service can restart.
Stop or drain workloads first if a restart would hurt them.

### Update or check only some features

Name the enabled features you want to update:

```bash
sudo updex features update <name>...
```

The output has rows only for the features you named.

To check them without changes:

```bash
updex features check <name>...
```

The table shows only those features. Without names, both commands act on every enabled feature.

Updex checks all names first. A bad name stops the command, changes nothing, and exits non-zero. The error names each bad name with one of these messages:

- `feature '<name>' not found`
- `feature '<name>' is not enabled; run 'updex features enable <name>' first`
- `feature '<name>' is masked`

The refresh after the update still activates every link to a version that does not run yet, including the links of features you did not name. Before the refresh, a warning lists those links. To leave them alone, add `--no-refresh`. Then all new versions, including those you named, run after the next boot.

### An extension that needs a newer image

A new revision can need a newer base image. Updex then links nothing for that
feature, keeps the old link, and keeps the downloaded image. The row shows
`not linked: needs image >= <value>`. This is not an error, and the command
exits 0.

Update the image. [Install and update an image](/docs/images/install-update/)
has the steps. The next Updex run links the staged revision. After a queued
`bootc rollback`, Updex checks the revision against the rollback image.
See [Minimum image version](https://github.com/frostyard/updex/blob/7aea0816be5745d285945eca03ed872661cc2b88/docs/design/overview.md#minimum-image-version-adr-0016)
for the rules.

### Automatic updates

Every Frostyard image enables `updex-update.timer`. A new install runs it from
the first boot. A host that already runs Frostyard gets it from the second boot
of the first image that carries the change.

The timer runs `updex features update --no-refresh` every 6 hours, with a
random delay of up to 1 hour. A run missed while the host was off happens at
the next boot. A run downloads, verifies, and links the new version. It never
activates it: the new version runs after the next reboot, and nothing reboots
the host for you. The service skips a run while the host is on battery. A host
without a battery always runs.

No notice tells you that a run linked a new version. The desktop update
notice (`bootc-update-notify`) covers image updates only, so no notice appears
for an extension update. Check for one yourself.

From v2.3.1, every Frostyard image also enables `updex-suite-switch.service`.
After you switch the image to a new Debian suite, for example from trixie to
forky, the links still name the old suite's images, and `systemd-sysext` does
not merge them. At its first run on the new suite, the unit links and merges
the new suite's images, downloading them when needed, so your extensions are
back in that boot. On other boots it does nothing. A failed run tries again 5
minutes later, at most 3 times, and then stays failed until the next boot. Its
log is `journalctl -u updex-suite-switch.service`.

As with the timer, a host that already runs Frostyard gets the unit from the
second boot of the first image that carries it. Boot such an image once before
you switch suites. Otherwise the unit runs from the second boot of the new suite.

Check that the timer is on:

```bash
systemctl is-enabled updex-update.timer
```

The output is `enabled`. To see the next run:

```bash
systemctl list-timers updex-update.timer
```

The table shows the next scheduled run of `updex-update.timer`.

Show the timer and the last run:

```bash
updex daemon status
```

The output looks like this:

```text
Auto-update daemon: installed
  Enabled: true
  Active: true
  Source: packaged
  Unit file: <path>
  Suite switch at boot: true
  Schedule: <OnCalendar>
  Next run: <time>
  Last run: <time> (<result>)
  Last update: <time> <outcome> (refresh <state>)
```

There is one `Unit file` line for each unit. From v2.3.1, `Suite switch at boot`
shows whether `updex-suite-switch.service` is enabled. The line is missing when
the unit does not exist. On a Frostyard image, `Source` is
`packaged` and the unit files are under `/usr/lib/systemd/system/`. A masked
timer shows `Source: etc`, `Masked: yes`, the mask
`/etc/systemd/system/updex-update.timer` as its `Unit file`, `Schedule: -`,
and `Next run: none scheduled`. `<result>` is the result of
`updex-update.service`, for example `success`. With no run recorded since boot, the last line reads
`Last run: none recorded since boot`. With no timer scheduled, `Next run`
reads `none scheduled`. With no timer unit, the output is
`Auto-update daemon: not installed`, then
`Run 'updex daemon enable' to enable automatic updates.`, then a `Last update`
line when a record exists. The run log is in the journal:

```bash
journalctl -u updex-update.service
```

From v2.3.0, `Last update` shows the last record that `updex features update`
wrote, from the timer or from you. It stays after a reboot, and the time is in
UTC. A dry run, and a command with a feature name that Updex refuses, write no
record. A busy run records `skipped_busy`, unless the operation that held the
lock already wrote a newer record. If Updex cannot write the record, it prints
a warning and the update result does not change, so the line can show an older
run. `<outcome>` is `completed`, `failed`, `skipped_busy` (another Updex
operation ran), or `skipped_unreachable` (no update source answered). The timer
exits 0 for the 2 skipped outcomes, so read this line, not the unit's result.
The parentheses can also start with `class <class>`, for a failure outside
every feature, and end with `named features`, for a run that named features.
From v2.3.1, a suite-switch run that finds a link to another suite's image shows
`named features` too.
Each feature that did not update or stay current gets a line below it, with its
outcome, for example `docker: failed (class network)` or
`incus: needs_image (version <version>)`. A feature line from an earlier run
adds `at <time>` when its time differs from the time on the `Last update`
line. With the timer installed and no record, the line reads
`Last update: none recorded`. An Updex older than v2.3.0 shows no `Last update`
line.

From v2.4.0, `updex daemon status` prints a `Warning:` for an enabled, unmasked
feature in the record whose last success is more than 7 days old. It also
warns if the feature failed or was skipped as unreachable and has no recorded
success. A feature that is current, held by rollback, or waiting for a newer
image counts as a successful check. For scripts, `updex --json daemon status`
reports the warnings as `stale_features`.

A run on an offline host, where no update source answers, logs
`updex: no update source is reachable; skipping this run` and exits 0. The unit
stays successful. A run fails when only some sources answer, when a source
answers with an error, or when a download or check fails. The unit then shows
`failed` until the next good run.

After a run links a new version, check it:

```bash
updex features check
```

`LINKED` shows a newer version than `RUNNING`, and the output ends with a line
like this:

```text
PENDING REBOOT: <n> sysext(s) linked to a version that is not running: <name>: <running> -> <linked>
```

Reboot to run the new version. After the reboot, `RUNNING` equals `LINKED` and
the `PENDING REBOOT` line is gone. To look for a broken link, run:

```bash
find /var/lib/extensions -xtype l
```

The command prints nothing when every link works.

Turn the timer off for the whole host. `--now` also stops the timer that runs
now, and the mask survives image updates:

```bash
sudo systemctl mask --now updex-update.timer
```

The mask covers the timer only. After a suite switch,
`updex-suite-switch.service` still links the new suite's images.

`sudo updex daemon disable` also stops the timer. From v2.3.1, it also disables
`updex-suite-switch.service`. The output says
`Auto-update daemon disabled.` An image update can enable the timer again, so
use the mask to keep it off. `updex daemon disable` does not remove a mask.

Turn the timer on again after a mask:

```bash
sudo systemctl unmask updex-update.timer
sudo updex daemon enable
```

With the packaged units, Updex writes no unit file. It enables and starts the
timer. From v2.3.1, it also enables `updex-suite-switch.service`, unless that
unit is masked. The output says `Auto-update daemon enabled.`,
`Using the units shipped by the package; no unit file was written.`,
`Updates run every 6 hours while on AC power and download new versions.`, and
`Reboot required to activate downloaded extensions.` To preview the change,
run `sudo updex --dry-run daemon enable`. Nothing changes.

To stop updates of one extension, run `sudo updex features disable <name>`. See [Automatic
updates](https://github.com/frostyard/updex/blob/7aea0816be5745d285945eca03ed872661cc2b88/docs/specs/cli-reference.md#automatic-updates) for the schedule, the lock, the
suite-switch unit, and the other details.

## Roll back

Go back to the previous version of an extension:

```bash
sudo updex features rollback <name>
```

Updex links the newest staged version that is older than the linked one. The
rollback takes effect at the next boot. To apply it now with a refresh, add
`--now`. To pick the version, add
`--to VERSION`. If the older version is not on disk, the command fails and
changes nothing.

If the `--now` refresh fails, reboot. If the output says `activation did not
finish`, the extensions are merged, but their users and groups can be missing.
Otherwise the output says `reboot to activate it`. Do not refresh by hand.

Updex records the rejected version in `/var/lib/updex/rollback/<name>`. While
the record exists, `updex features update` and the timer leave the extension
alone. The row shows `held by rollback: rejected <version>` or
`held by rollback of <feature>: <reason>`, and the command
exits 0. When a newer version is published, the next update links it and
deletes the record. To let updates link the newest version again now, delete
the record:

```bash
sudo updex features rollback --clear <name>
```

The command changes no link. By default Updex keeps the two newest versions on
disk (`InstancesMax`), plus the linked, the merged, and the rejected version.
`--no-vacuum` keeps all of them. Your data in `/var` stays. See
[Rollback](https://github.com/frostyard/updex/blob/7aea0816be5745d285945eca03ed872661cc2b88/docs/design/overview.md#rollback-adr-0016) for the rules.

An image rollback with `bootc rollback` does not roll back extensions. The
links and the images are in `/var`, which every image version shares, so the
older image merges the same extension versions at its next boot. An extension
is built against the image it was made for. A newer extension can fail on an
older image. If one does, roll the extension back too, stop its updates, or
remove it. While a `bootc rollback` is queued, Updex checks new revisions
against the rollback image, so a revision that needs a newer image stays
unlinked.

## Stop updates or remove

Stop future updates and leave the extension merged:

```bash
sudo updex features disable <name>
```

The output says `Feature '<name>' disabled.` Updex writes `Enabled=false` in
the drop-in. It does not unmerge the extension. The image and the link stay. The
next boot merges the version that the link names. `LINKED` in
`updex features list` shows it. To go back to the version you run now, roll
back first. The output also says `Its extensions stay installed and merged. Run 'updex features disable <name> --now' to remove them.`

Remove the extension now:

```bash
sudo updex features disable <name> --now --force
```

The output says `Feature '<name>' disabled.` and `Extensions unmerged.`, lists
the removed files, and ends with
`Warning: Reboot required for changes to take effect.` Updex unmerges all
extensions on the host, removes the image files and the link, and then merges
the rest again. Reboot when the command finishes.

Updex refuses to remove a merged extension without `--force`:

```text
Extension <name> (version <version>) is active. Removing requires --force and a reboot to take effect.
```

The version is the merged one. On systemd older than 258 it reads `unknown`. If
Updex cannot read the merged state, it also refuses, and names the component
with `merge state unknown`. `<name>` is the transfer name, the same as the
feature name for Frostyard extensions.

From v2.3.1, `disable --now` removes the extension's images of every Debian
suite. It also refuses without `--force` when an image of another suite is
merged:

```text
Extension <name> (image <file> of another suite) is active. Removing requires --force and a reboot to take effect.
```

An extension cannot provide files in `/etc` or `/var`. Your data in `/var` and
your changes in `/etc` stay after a removal.

If the refresh at the end fails, the remaining extensions may stay unmerged.
Run `sudo systemd-sysext refresh`, or reboot. If the output says `activation
did not finish`, they are merged, but their users and groups can be missing:
reboot.

## How extensions are built

An extension is an EROFS overlay (`Format=sysext`, `Overlay=yes`) on its build
base: Base, or for desktop applications gui-base (Base plus the GUI libraries
that every desktop image ships). It holds only what that build base does not
have. A desktop-application extension needs those GUI libraries, so it is
meant for Snow, Snowfield, and Sundog, not Floe.

- The payload is `/usr` only. A package that installs to `/opt` is relocated to
  `/usr/lib/<package>` with `/usr/bin` symlinks, because `/opt` is a bind mount
  to `/var/opt` and a file there would be shadowed.
- Default files for `/etc` stay in `/usr/share/factory/etc`, and `tmpfiles.d`
  copies them into `/etc` at boot, only when the file is missing. A build
  captures only the paths its rules name.
- The file is `<name>_<version>_<os>_<arch>.raw.zst`. `%w` matches your OS
  version and `%a` your architecture. The transfer also accepts `.raw.xz`,
  `.raw.gz`, and `.raw`. Updex stores the image decompressed, as `.raw`. A
  file that an older Updex installed can keep a `.raw.zst` name. Its content
  is decompressed, and it works.
- The version comes from the image's key package (`KEYPACKAGE`). A Debian epoch
  `5:1.2.3` becomes `5+1.2.3` in the file name.
- `SYSEXT_REVISION=N` appends `+rN` to the version, for a content fix at the
  same package version.
- The image is a delta against the build base it was built on. A later Base that
  stops shipping a package the delta left out can break the merged extension.
- Each build checks the paths in `mkosi.images/<name>/required-paths.txt`. A
  build that is missing one fails.
- Each build also fails if the payload has files under `/opt`, a private key,
  or a file that Base owns. It also fails if an `Upholds=` drop-in names a unit
  with a start condition that is not a `RemainAfterExit` oneshot.

## Troubleshooting

| Symptom | Check | Fix |
| --- | --- | --- |
| `updex features list` shows no features | `updex components` | If no component is listed, Updex found no definition files. Check that your image ships `/usr/lib/sysupdate.<name>.d/`. |
| `features check` shows `UPDATE=yes` but `features update` downloads nothing | The output of `features update` says `Linked staged version <version>` | The image was already on disk. Updex repointed the link and refreshed. If the output says `refresh skipped`, or you used `--no-refresh`, reboot to run the new version. |
| You want the old version back | `ls /var/lib/extensions.d/` | Run `sudo updex features rollback <name>`, then reboot. See [Roll back](#roll-back). |
| `features rollback` fails with `version <version> of <name> is not on disk` | `ls /var/lib/extensions.d/` | Updex rolls back only to a staged image. Pick a version from the list with `--to`, or remove the extension. |
| `features update` shows `held by rollback: rejected <version>` or `held by rollback of <feature>: <reason>` | `ls /var/lib/updex/rollback/` | A rollback holds the extension until a newer version is published. To update now, run `sudo updex features rollback --clear <name>`. If the message names another feature, its record holds the extension until that feature updates. To end the hold now, run `sudo updex features rollback --clear <feature>`. |
| `features update` shows `not linked: needs image >= <value>` | `bootc status` | The revision needs a newer base image. Update the image. The next run links it. |
| `another updex operation is running` | Another `updex` command or the timer | Wait, then run the command again. Only one operation that changes state runs at a time. |
| `features check` shows `UPDATE=error` | The command output and the network | Check the network and the published manifest. The command exits non-zero. Do not read the row as up to date. |
| `enable --now` exits non-zero after the download | The output shows `sysext refresh failed` | If the output says `activation did not finish`, reboot. Otherwise reboot too: a refresh by hand does not create the extension's users and groups. Then check `systemd-sysext status`. |
| A service is not active after `enable --now` | `systemctl status <name>.service` and `systemd-sysext status` | If the unit shows `start-limit-hit`, run `sudo systemctl reset-failed <name>.service`, then start it. Otherwise reboot, so that `reload-sysext.service` runs the setup, then check again. |
| `disable --now` refuses with `is active` | The refusal names the extension and its version, or its image of another suite | Add `--force`, then reboot. |
| A signature check fails | The command output | Check the network and the published manifest. The publisher must provide `SHA256SUMS.gpg`. Never turn verification off. |
| Every Frostyard download fails verification | `ls /etc/systemd/import-pubring.gpg` | If the file exists, Updex uses it instead of the image's key. Add the Frostyard key to it, or remove it. |
| `updex-update.service` shows `failed` | `journalctl -u updex-update.service` | A download or check failed, a source answered with an error, or only some sources answered. The unit stays `failed` until the next good run. A run where no source answers is skipped and does not fail. |
| The timer never runs | `updex daemon status` | If it shows `Masked: yes`, run `sudo systemctl unmask updex-update.timer`. If `Enabled` is false, run `sudo updex daemon enable`. |
| An extension is missing after you switch the image to a new Debian suite | `journalctl -u updex-suite-switch.service` | The unit links the new suite's images at the first boot, and tries again at most 3 times. If the log shows no image of the new suite yet, wait until one is published, then reboot. If the log is empty, the unit was not enabled yet at that boot: reboot once more. |
| A `features` command fails with `specifier %w is empty: os-release has no VERSION_ID` | `grep VERSION_ID /etc/os-release` | The host's os-release has no `VERSION_ID`, so Updex cannot pick the images of its suite. From v2.3.1, `features update`, `check`, and `enable --now` stop with this error, and `disable` still works. See [Updex troubleshooting](/docs/tools/updex/#troubleshooting). |

## See also

- [System extension catalog](/docs/sysexts/)
- [Updex](/docs/tools/updex/)
- [Docker system extension](/docs/sysexts/docker/)
- [Incus system extension](/docs/sysexts/incus/)
- [Tailscale system extension](/docs/sysexts/tailscale/)

## Sources

- [Updex v2.4.1 last-run record](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/specs/last-run-record.md) (last success and stale-feature warnings).

Reviewed 2026-11-12; Updex facts reviewed 2026-11-16. snosi commit
[`b2858ca0222814c395cf8248db98f3e096d57dc9`](https://github.com/frostyard/snosi/tree/b2858ca0222814c395cf8248db98f3e096d57dc9);
Updex v2.4.1 commit
[`28f1b87e4102cb3654af51e268d60f49205203d6`](https://github.com/frostyard/updex/tree/28f1b87e4102cb3654af51e268d60f49205203d6).

- [`docs/integration-contracts.md`](https://github.com/frostyard/snosi/blob/90074e6db6cf59ac551db8637126c5feaa512866/docs/integration-contracts.md) (snosi `90074e6db6cf59ac551db8637126c5feaa512866`): `bootc-update-notify` reads `/run/snosi/` files from the image stager.
- [`docs/plans/0001-automatic-sysext-updates.md`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/plans/0001-automatic-sysext-updates.md): Phase 8, the host check.
- Masked timer status: updex [`updex/daemon.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/updex/daemon.go) (`daemonUnitFileInUse` reads `/etc/systemd/system/` first; `DaemonStatus` reads no schedule for a mask) and [`cmd/updex/daemon.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/cmd/updex/daemon.go) (`runDaemonStatus`).
- [`mkosi.images/base/mkosi.extra/usr/lib/systemd/user/bootc-update-notify.path`](https://github.com/frostyard/snosi/blob/90074e6db6cf59ac551db8637126c5feaa512866/mkosi.images/base/mkosi.extra/usr/lib/systemd/user/bootc-update-notify.path) (snosi `90074e6`): the notice watches `/run/snosi/update-staged` only.
- Host check: the Plan 0001 Phase 8 steps ran on `framework`, 2026-10-27 (task record, 2026-10-28).
- [`docs/design/sysexts.md`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/docs/design/sysexts.md)
- [`docs/adr/0004-sysext-authoring-rules.md`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/docs/adr/0004-sysext-authoring-rules.md)
- [`mkosi.images/base/mkosi.conf`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/base/mkosi.conf)
- [`mkosi.images/base/mkosi.extra/usr/lib/systemd/system/reload-sysext.service`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/base/mkosi.extra/usr/lib/systemd/system/reload-sysext.service)
- [`mkosi.images/base/mkosi.extra/usr/lib/sysupdate.docker.d/docker.transfer`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/base/mkosi.extra/usr/lib/sysupdate.docker.d/docker.transfer)
- [`mkosi.images/base/mkosi.extra/usr/lib/sysupdate.docker.d/docker.feature`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/base/mkosi.extra/usr/lib/sysupdate.docker.d/docker.feature)
- [`mkosi.images/docker/mkosi.extra/usr/lib/systemd/system/multi-user.target.d/10-docker.conf`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/docker/mkosi.extra/usr/lib/systemd/system/multi-user.target.d/10-docker.conf)
- [`mkosi.images/docker/mkosi.extra/usr/lib/systemd/system-preset/20-docker.preset`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/docker/mkosi.extra/usr/lib/systemd/system-preset/20-docker.preset)
- [`mkosi.images/docker/required-paths.txt`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/docker/required-paths.txt)
- [`shared/sysext/postoutput/sysext-postoutput.sh`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/shared/sysext/postoutput/sysext-postoutput.sh)
- [`shared/sysext/finalize/sysext-required-paths.sh`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/shared/sysext/finalize/sysext-required-paths.sh)
- [`README.md`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/README.md) and [`docs/specs/cli-reference.md`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/specs/cli-reference.md) (the command reference moved there in v2.3.1)
- [`docs/design/overview.md`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/design/overview.md)
- [`docs/specs/config-reference.md`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/specs/config-reference.md)
- [`docs/adr/0007-daemon-stages-never-activates.md`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/adr/0007-daemon-stages-never-activates.md)
- [`docs/adr/0015-detect-merged-sysexts-from-hierarchy-metadata.md`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/adr/0015-detect-merged-sysexts-from-hierarchy-metadata.md)
- [`mkosi.images/base/mkosi.extra/usr/lib/systemd/system-preset/05-updex.preset`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/base/mkosi.extra/usr/lib/systemd/system-preset/05-updex.preset)
- [`docs/adr/0018-skip-an-update-run-when-every-source-is-unreachable.md`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/adr/0018-skip-an-update-run-when-every-source-is-unreachable.md)
- [`docs/adr/0019-apply-merged-sysusers-and-tmpfiles-on-a-live-refresh.md`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/adr/0019-apply-merged-sysusers-and-tmpfiles-on-a-live-refresh.md)
- [`sysext/runner.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/sysext/runner.go) (`ErrActivationIncomplete`: `extensions merged, but activation did not finish`)
- [`updex/imagegate.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/updex/imagegate.go) (`refreshGate`) and [`docs/design/overview.md`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/design/overview.md#refresh-gate-the-running-image-adr-0016) (Refresh gate)
- [updex#481](https://github.com/frostyard/updex/pull/481): v2.2.0 adds feature names to `features update` and `features check`.
- [Updex v2.2.0 release](https://github.com/frostyard/updex/releases/tag/v2.2.0)
- The last-run record: [updex#488](https://github.com/frostyard/updex/pull/488), [updex#502](https://github.com/frostyard/updex/pull/502), [`docs/specs/last-run-record.md`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/specs/last-run-record.md) (the outcomes), and `printLastUpdate` in `cmd/updex/daemon.go` (the `Last update` line, `none recorded`, one line per feature that did not update or stay current).
- [updex#480](https://github.com/frostyard/updex/pull/480): in v2.1.4, `enable --now` and `rollback --now` advise a reboot after a failed refresh, and `disable --now` keeps the refresh advice (fixes [updex#479](https://github.com/frostyard/updex/issues/479)).
- [Lucilla's review, frostyard-org#63](https://github.com/frostyard/frostyard-org/pull/63#issuecomment-6519217746): reboot, not a refresh by hand, after an `enable --now` refresh failure.
- [`shared/sysext/finalize/sysext-upholds-guard.sh`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/shared/sysext/finalize/sysext-upholds-guard.sh)
- [`docs/adr/0016-automatic-sysext-updates-apply-at-next-boot.md`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/adr/0016-automatic-sysext-updates-apply-at-next-boot.md)
- [`cmd/updex/components.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/cmd/updex/components.go)
- [`cmd/updex/features.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/cmd/updex/features.go)
- [`cmd/updex/features_run.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/cmd/updex/features_run.go)
- [`cmd/updex/daemon.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/cmd/updex/daemon.go)
- [`updex/features.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/updex/features.go)
- [`updex/install.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/updex/install.go)
- [`updex/rollback.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/updex/rollback.go)
- [`updex/daemon.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/updex/daemon.go)
- [`updex/list.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/updex/list.go)
- [`manifest/gpg.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/manifest/gpg.go)
- [`sysext/manager.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/sysext/manager.go)
- [`systemd/unit.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/systemd/unit.go)
- [Updex v2.3.0 release](https://github.com/frostyard/updex/releases/tag/v2.3.0)
- [Updex v2.4.1 release](https://github.com/frostyard/updex/releases/tag/v2.4.1) (2026-12-01)
- [updex#510](https://github.com/frostyard/updex/pull/510): v2.3.1 shortens the README and moves the command reference to `docs/specs/cli-reference.md`.
- [updex#515](https://github.com/frostyard/updex/pull/515): the vacuum keeps the newest image of each other suite; `disable --now` removes the images of every suite and needs `--force` when one of another suite is merged; systemd older than 258 keeps every other-suite image (cli-reference "What the vacuum keeps").
- [updex#516](https://github.com/frostyard/updex/pull/516) and [updex#519](https://github.com/frostyard/updex/pull/519): `updex-suite-switch.service` and its retries; the empty-specifier error ([`docs/specs/config-reference.md`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/specs/config-reference.md), "An empty specifier fails loud").
- [`docs/adr/0021-link-the-running-suites-images-at-boot-after-a-suite-switch.md`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/adr/0021-link-the-running-suites-images-at-boot-after-a-suite-switch.md) and [`docs/adr/0022-retry-a-failed-suite-switch-run-at-boot.md`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/docs/adr/0022-retry-a-failed-suite-switch-run-at-boot.md)
- `Suite switch at boot`: `runDaemonStatus` in [`cmd/updex/daemon.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/cmd/updex/daemon.go); `daemon enable` and `daemon disable` enable and disable the unit: `enablePackagedDaemon` in [`updex/daemon.go`](https://github.com/frostyard/updex/blob/28f1b87e4102cb3654af51e268d60f49205203d6/updex/daemon.go).
- snosi commit [`26aa1de41fd08299a9e0422d42a73f9822d7c799`](https://github.com/frostyard/snosi/tree/26aa1de41fd08299a9e0422d42a73f9822d7c799): [`mkosi.images/base/mkosi.extra/usr/lib/systemd/system-preset/05-updex.preset`](https://github.com/frostyard/snosi/blob/26aa1de41fd08299a9e0422d42a73f9822d7c799/mkosi.images/base/mkosi.extra/usr/lib/systemd/system-preset/05-updex.preset) enables `updex-suite-switch.service`. On a host that already runs Frostyard, [`mkosi.images/base/mkosi.extra/usr/libexec/preset-reconcile`](https://github.com/frostyard/snosi/blob/26aa1de41fd08299a9e0422d42a73f9822d7c799/mkosi.images/base/mkosi.extra/usr/libexec/preset-reconcile) enables a newly preset unit at the first boot of the image that carries it, and the unit takes effect at the next boot.
- [Lucilla's review, frostyard-org#132](https://github.com/frostyard/frostyard-org/pull/132#issuecomment-6934024962): the suite-switch unit runs from the second boot of the first image that carries it.
- [`mkosi.images/gui-base/mkosi.conf`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/gui-base/mkosi.conf)
- [`mkosi.images/vscode/mkosi.conf`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/mkosi.images/vscode/mkosi.conf)
- [`shared/sysext/finalize/sysext-usr-only.sh`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/shared/sysext/finalize/sysext-usr-only.sh)
- [`shared/sysext/finalize/sysext-no-private-keys.sh`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/shared/sysext/finalize/sysext-no-private-keys.sh)
- [`shared/sysext/finalize/sysext-no-base-owned.sh`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/shared/sysext/finalize/sysext-no-base-owned.sh)
- [`shared/sysext/base-owned-paths.txt`](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/shared/sysext/base-owned-paths.txt)
- [Updex PR #128: decompressed target file names](https://github.com/frostyard/updex/pull/128)
- [Murbella's review: extensions after `bootc rollback` (frostyard-org#27)](https://github.com/frostyard/frostyard-org/pull/27#pullrequestreview-5630385504)
