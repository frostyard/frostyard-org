---
title: Snow Manager (ChairLift)
description: "Use Snow Manager to update your system image, features, Flatpak apps, Homebrew packages and device firmware in one window."
follows:
  repo: frostyard/chairlift
  tag: v0.22.0
---

Use Snow Manager to update your Frostyard desktop, manage apps and features, and read the problems recorded on your computer. This guide follows release v0.22.0, the first release named Snow Manager. Earlier releases appear as ChairLift in your application menu.

## Which images have it

Snow, Snowfield, and Sundog install the `frostyard-chairlift` package. Floe does not.

## Open it

Open Snow Manager (ChairLift before v0.22.0) from your application menu, or run it in a terminal:

```bash
chairlift
```

The window has a command palette, a rail of pages, a console for commands and their output, and a status bar. Some actions use a service or open another app rather than running a command in the console.

The window uses Frostyard's light or dark theme to match your desktop. It follows the desktop's text size and high-contrast setting, but not its accent color.

| Key | What it does |
| --- | --- |
| `Alt+number` | Open the visible pages in rail order. Hidden pages leave no gaps. |
| `Ctrl+K` | Open the command palette |
| `Ctrl+J` | Show or hide the console |
| `Ctrl+R` | Check for updates |
| `Ctrl+?` | List the shortcuts |
| `F1` | Open Help |
| `Ctrl+Q` | Quit |

Before v0.13.0, `Ctrl+Q` did nothing.

Snow Manager queues changes one at a time. It asks you to confirm before removing an app, toggling a feature, or installing firmware. An update can start as soon as you click.

To try the update controls without installing or changing packages, run:

```bash
chairlift --dry-run
```

The console and status messages show previews. A dry run can still check for updates and open other apps.

## What each page does

| Page | What you do there |
| --- | --- |
| Overview | See the running system image, live processor and memory use, and recent changes. The system monitor button tries GNOME System Monitor, then KDE System Monitor by default. It starts the first installed app visible in the desktop menu. Set `health_group.app_id` to one desktop ID or an ordered list. With no matching app, the button does not show. |
| Updates | Update the system image, features, Flatpak apps, Homebrew packages, and device firmware. |
| What's new | Read the running system image's release notes, when available. |
| Apps | Manage installed apps and packages. Install a Brewfile from Bundles or search Homebrew in Find more. In **Not installed**, pick missing apps from the image's core list or the first-login starter list when those lists are available. |
| Features | Turn system features on or off and update them. |
| Problems | From v0.14.0. Read problems recorded on this computer, including [Snow system checks](/docs/images/snow/#problems) when available. Copy details or dismiss a problem. From v0.15.0, you can also send problem reports, after you turn reporting on. See [Problem reports](/privacy/problem-reports/). |
| Maintenance | Clean up Homebrew, remove unused Flatpak runtimes, or run a configured maintenance script. |

For Flatpak apps outside the core and starter lists, open the software center from Apps. The default is Bazaar. From v0.22.0, the Apps page also names the ways to add software on this computer and can link to the Features page and the Frostyard software guide.

Open the Help dialog from the main menu or command palette, or press `F1`. It links to the website and issue tracker by default. A community link appears only if one is configured.

If you opted into automatic problem reports, `chairlift --send-pending-reports` sends permitted pending reports without opening a window. It sends nothing, and says why, for example when reporting is off, set to **Ask each time**, or disabled in the configuration. It exits with status 1 on a configuration or send error.

## First-login setup

The setup opens once for each account. Snow and Snowfield start it at login. Sundog does not. The setup lets you choose a light or dark style, opt into reporting if offered, and install starter apps from Flathub for your account. If Flathub is not reachable, you can finish without the apps and come back to **Apps → Not installed** later.

To preview the setup, run:

```bash
chairlift --first-run --dry-run
```

It opens the window without installing apps, changing your desktop style, or marking the setup done.

To skip the setup without opening it, run this as your own account:

```bash
chairlift-first-run --mark-done
```

This records completion in both `~/.config/chairlift/first-run.done` and `~/.config/snow-first-setup.done`. Either marker is enough to skip setup at login. If you set `XDG_CONFIG_HOME`, look there instead of `~/.config`.

To hide the app step, disable `first_run_apps_group` under `first_run_page` ([Hide a group or a page](#hide-a-group-or-a-page)). The default app list is `/usr/share/snow/first-run/apps.json`; `apps_path` lets you point to another file.

## Everyday tasks

### Stage a system update

1. Open Updates.
2. On the system image card, press **Check and download** to look for a newer image and stage it if available.
3. Authenticate when asked. When the new image is staged, restart to boot into it. Snow Manager does not restart the computer for you. Overview can show a `Restart to finish` headline for a staged image.

Snow updates its system image through bootc. Starting with ChairLift v0.21.0, the app stages system updates only on bootc installations. ChairLift v0.21.0 uses `/usr/libexec/bootc-update-stage`. From v0.22.0, Snow Manager uses Snow’s SystemImage service when available. It can use the helper only on an older image without the service socket or its systemd unit and with the helper installed.

### Update Homebrew and Flatpak

1. Open Updates.
2. On the Homebrew card, press **Update metadata**. Then press **Upgrade** on the package you want to update.
3. On the Flatpak card, press **Update** on the app you want to update.

When a card has more than one update that can run without a confirmation, it also offers **Update all**.

**Update everything** starts a run across the available sources. It skips held items and firmware. A pinned formula or a package from an untrusted tap is held. See [Trust a Homebrew tap](#trust-a-homebrew-tap).

If a Flatpak remote cannot be checked, the card can still show updates from other remotes. For example, it can say `2 updates available; the system installation could not be checked`. When neither installation gives a usable result, the card says `Could not check for updates` and keeps the last known list.

From v0.17.1, the Flatpak card no longer offers an update for an app from an OCI remote when the installed image is already the newest.

### Install a firmware update

Open Updates and pick one device on the firmware card. The card appears when `fwupdmgr` is installed and the group is enabled. A held device stays in the list with its reason and a disabled **Install…** button.

Confirm the install. Follow the warning in the dialog: do not turn off or unplug the computer during the update, and keep the power connected. If authentication is needed, fwupd asks for it. Snow Manager checks the device's result after the install and tells you if you need to restart or shut down. It does not do either for you.

To hide the card, disable `firmware_updates_group` under `updates_page`.

### Turn a feature on or off

1. Open Features.
2. Flip the switch on the feature and confirm your choice.
3. Authenticate when asked.

Snow Manager uses Updex's service for feature changes. Updating needs Updex 2.5.0 or later; turning features on or off needs 2.6.0 or later. Both operations need systemd 262 or later. In ChairLift v0.21.0, enabling a feature saves the setting. Use **Update features** afterward to apply it. From v0.22.0, Snow Manager asks Updex to apply extension changes as part of enabling the feature, with one authentication. That can also apply other pending extension changes. For what a feature does, see [Updex](/docs/tools/updex/) and [Manage system extensions](/docs/sysexts/manage/).

### Update features

Open Features and press **Update features**, or use the Features card on Updates. Authenticate when asked. One run updates all enabled features. If the run succeeds, every feature updated or was already current, and at least one updated, the toast says `Features updated.` In a mixed result it names the features that are waiting, held or failed, and the features that updated, under `Updated:`. Updates can take effect immediately. Restart if the result says that a restart is needed.

In a live run that succeeds, each feature that updated leaves the update list even if the next check fails. A failed run does not remove items on the strength of that run alone. A dry run keeps the list as it was.

A feature that is waiting for a newer OS image lists the required image next to each component: `needs image >= VERSION`. Stage a system update and restart before you try updating the feature again. If an image is already staged, the check can still report a wait until you boot into it. See [An extension that needs a newer image](/docs/sysexts/manage/#an-extension-that-needs-a-newer-image).

A feature held by a rollback stays at an older revision until an eligible update is available or you clear the hold. See [Roll back](/docs/sysexts/manage/#roll-back).

### Trust a Homebrew tap

Homebrew 6 holds packages from untrusted taps. In Snow Manager v0.22.0, open Updates and find the banner on the Homebrew card. Press the button that names the package (for example, **Trust nsl**) or gives a count (for example, **Trust 2 packages**). Review the list and confirm. This trusts only the listed packages, not the whole tap. Trust is per user and needs no password. In ChairLift v0.21.0, the button says **Trust tap** instead, and the app can hold the packages again at the next check.

## Hide a group or a page

Snow Manager uses the first configuration file it finds. It checks `/etc/chairlift/config.yml`, then `/usr/share/chairlift/config.yml`, then the development fallback `config.yml`.

Put your changes in `/etc/chairlift/config.yml`. A package update can replace the file in `/usr/share`. For example, to hide Find more on Apps:

```yaml
applications_page:
  brew_search_group:
    enabled: false
```

Restart the app. Find more is gone from Apps. When you turn off every group on a page, that page disappears from the rail. Overview stays visible even with its groups off. See the [configuration reference](https://github.com/frostyard/chairlift/blob/a8e36639045c13c7f603a0ca172f5a848d0e5273/CONFIG.md) for the full list.

## Update and roll back

On Snow, Snowfield, and Sundog, Snow Manager updates and rolls back with the system image. See [Stage a system update](#stage-a-system-update) and [Roll back](/docs/images/install-update/#roll-back). Snow Manager has no rollback control of its own. Its deployment chain can show the rollback image when the system reports it.

For a package you installed yourself, update it with APT if you configured the repository. If you installed from a release download, follow the steps below again with the newer release. To go back to an older package, check the older release download the same way, then run `sudo apt install --allow-downgrades "./$package"` in the download directory. Use a release compatible with the Updex and system libraries on your machine.

## Install on another system

The window needs GTK 4.14 or later and Pango. It can draw without a GPU. From ChairLift v0.21.0, the project publishes Debian packages for `amd64` and `arm64`, but no longer builds RPM or APK packages. On a different distribution, see the [Homebrew and source install options](https://github.com/frostyard/chairlift/blob/v0.22.0/docs/index.md#installation).

On Debian 13 (`trixie`) or Debian 14 (`forky`), [add the Frostyard APT repository](/docs/tools/apt-repository/). On Debian 14, use `Suites: forky` instead of `Suites: trixie`. Then install the package:

```bash
sudo apt install frostyard-chairlift
```

The package depends on `pkexec` and `frostyard-updex` 2.6.1 or later. Actions that need authorization also need a PolicyKit authentication agent in your desktop session.

For a specific release, download your `frostyard-chairlift_<version>_<arch>.deb` and `checksums.txt` from the same [release](https://github.com/frostyard/chairlift/releases). In the download directory, set `package` to the downloaded filename and run:

```bash
package='<downloaded-package-filename>'
grep -F "  $package" checksums.txt | sha256sum --check - && sudo apt install "./$package"
```

The check prints the filename followed by `OK` before installing. Afterward, `dpkg-query -W frostyard-chairlift` shows the installed version.

Do not install `frostyard-chairlift-system-integration` alongside the full package. It supplies configuration and PolicyKit policy for a separately installed app and conflicts with the full package. It does not supply a system image updater. If a source's tool is missing on your system, the source can be hidden or shown as unavailable.

## Troubleshooting

| Symptom | Check or fix |
| --- | --- |
| A `Configuration error` toast stays on screen | Quit with `Ctrl+Q`, fix the [active configuration file](#hide-a-group-or-a-page), then run `chairlift` in a terminal. Snow Manager does not fall back to another file after an error. |
| A page is missing from the rail | Check whether every group on that page is disabled in the active configuration. Turn a group on and restart. |
| No system image card on Updates | Check that `bootc_updates_group` is enabled and that the system booted into a bootc deployment. In ChairLift v0.21.0, check that `/usr/libexec/bootc-update-stage` is present. From v0.22.0, Snow’s SystemImage service can provide staging instead. |
| A feature change says the service is unavailable | Check the [Updex and systemd requirements](#turn-a-feature-on-or-off). Installing the package alone does not make the service available. |
| The feature toast says `activation did not finish` | The extensions were merged, but activation did not finish. Restart to finish. |
| A Homebrew upgrade fails and mentions an untrusted tap | See [Trust a Homebrew tap](#trust-a-homebrew-tap). |
| The Flatpak card says an installation `could not be checked` | List the remotes with `flatpak remotes --user` or `flatpak remotes --system`. Check one remote with `flatpak remote-ls --updates --app --user REMOTE` (or `--system`). Try again when the remote answers. |
| Updates has no Flatpak card | Run `flatpak --version`. If Flatpak is missing, install it, then restart Snow Manager. If Flatpak is installed, check that `flatpak_updates_group` under `updates_page` is enabled. |

## See also

- [Updex](/docs/tools/updex/)
- [Manage system extensions](/docs/sysexts/manage/)
- [Snow](/docs/images/snow/)
- [Snow Manager user documentation](https://github.com/frostyard/chairlift/blob/v0.22.0/docs/index.md)

## Sources

Reviewed 2026-12-30.

- [Snow Manager v0.22.0](https://github.com/frostyard/chairlift/releases/tag/v0.22.0) (2026-12-30), [`a8e36639045c13c7f603a0ca172f5a848d0e5273`](https://github.com/frostyard/chairlift/tree/a8e36639045c13c7f603a0ca172f5a848d0e5273): [`README.md`](https://github.com/frostyard/chairlift/blob/a8e36639045c13c7f603a0ca172f5a848d0e5273/README.md), [user guide](https://github.com/frostyard/chairlift/blob/a8e36639045c13c7f603a0ca172f5a848d0e5273/docs/index.md), [configuration reference](https://github.com/frostyard/chairlift/blob/a8e36639045c13c7f603a0ca172f5a848d0e5273/docs/reference.md), [first-run design](https://github.com/frostyard/chairlift/blob/a8e36639045c13c7f603a0ca172f5a848d0e5273/docs/design/overview.md#first-run-mode), [package manager design](https://github.com/frostyard/chairlift/blob/a8e36639045c13c7f603a0ca172f5a848d0e5273/docs/design/package-managers.md), and [release packages](https://github.com/frostyard/chairlift/blob/a8e36639045c13c7f603a0ca172f5a848d0e5273/.goreleaser.yaml). See the [system monitor defaults](https://github.com/frostyard/chairlift/blob/a8e36639045c13c7f603a0ca172f5a848d0e5273/internal/views/overview.go#L185-L214), [theme](https://github.com/frostyard/chairlift/blob/a8e36639045c13c7f603a0ca172f5a848d0e5273/docs/design/frostui.md) and [`go.mod`](https://github.com/frostyard/chairlift/blob/a8e36639045c13c7f603a0ca172f5a848d0e5273/go.mod). The flags are registered in [`cmd/chairlift/main.go`](https://github.com/frostyard/chairlift/blob/a8e36639045c13c7f603a0ca172f5a848d0e5273/cmd/chairlift/main.go) and [`cmd/chairlift-first-run/main.go`](https://github.com/frostyard/chairlift/blob/a8e36639045c13c7f603a0ca172f5a848d0e5273/cmd/chairlift-first-run/main.go). See the [desktop name](https://github.com/frostyard/chairlift/blob/a8e36639045c13c7f603a0ca172f5a848d0e5273/internal/launchmode/options.go#L5) and [system image staging](https://github.com/frostyard/chairlift/blob/a8e36639045c13c7f603a0ca172f5a848d0e5273/internal/bootc/stage.go).
- [ChairLift v0.21.0](https://github.com/frostyard/chairlift/releases/tag/v0.21.0) (2026-12-28): [system image staging](https://github.com/frostyard/chairlift/blob/e5af38e555485eb2eab74d700045afea836eabcc/internal/bootc/stage.go), [Homebrew trust](https://github.com/frostyard/chairlift/blob/e5af38e555485eb2eab74d700045afea836eabcc/docs/design/package-managers.md) and [release packages](https://github.com/frostyard/chairlift/blob/e5af38e555485eb2eab74d700045afea836eabcc/.goreleaser.yaml). The native A/B path was removed in [`fa6118b`](https://github.com/frostyard/chairlift/commit/fa6118b) (2026-12-27).
- Historical review: ChairLift release v0.17.1 commit [`3f77c74692dc10d9ee4b536eb13afa87c09a2964`](https://github.com/frostyard/chairlift/tree/3f77c74692dc10d9ee4b536eb13afa87c09a2964), released 2026-11-12 ([release](https://github.com/frostyard/chairlift/releases/tag/v0.17.1)): [`README.md`](https://github.com/frostyard/chairlift/blob/3f77c74692dc10d9ee4b536eb13afa87c09a2964/README.md), [`docs/index.md`](https://github.com/frostyard/chairlift/blob/3f77c74692dc10d9ee4b536eb13afa87c09a2964/docs/index.md), [`docs/reference.md`](https://github.com/frostyard/chairlift/blob/3f77c74692dc10d9ee4b536eb13afa87c09a2964/docs/reference.md), [`CONFIG.md`](https://github.com/frostyard/chairlift/blob/3f77c74692dc10d9ee4b536eb13afa87c09a2964/CONFIG.md), [`config.yml`](https://github.com/frostyard/chairlift/blob/3f77c74692dc10d9ee4b536eb13afa87c09a2964/config.yml), [`docs/design/overview.md`](https://github.com/frostyard/chairlift/blob/3f77c74692dc10d9ee4b536eb13afa87c09a2964/docs/design/overview.md), [`docs/design/package-managers.md`](https://github.com/frostyard/chairlift/blob/3f77c74692dc10d9ee4b536eb13afa87c09a2964/docs/design/package-managers.md), [`docs/design/frostui.md`](https://github.com/frostyard/chairlift/blob/3f77c74692dc10d9ee4b536eb13afa87c09a2964/docs/design/frostui.md), [`.goreleaser.yaml`](https://github.com/frostyard/chairlift/blob/3f77c74692dc10d9ee4b536eb13afa87c09a2964/.goreleaser.yaml), [`go.mod`](https://github.com/frostyard/chairlift/blob/3f77c74692dc10d9ee4b536eb13afa87c09a2964/go.mod). The Frostyard APT index [`Packages`](https://repository.frostyard.org/debian/dists/trixie/main/binary-amd64/Packages) for trixie on amd64, checked 2026-11-12, lists `frostyard-chairlift` 0.17.1.
- The command-center window, its six pages, its keys and its console: ChairLift release v0.16.0 commit [`1cf6c02252aa9d36e0b4d8aca892502cf39844c4`](https://github.com/frostyard/chairlift/tree/1cf6c02252aa9d36e0b4d8aca892502cf39844c4): [`docs/adr/0017-mygo-command-center-window.md`](https://github.com/frostyard/chairlift/blob/1cf6c02252aa9d36e0b4d8aca892502cf39844c4/docs/adr/0017-mygo-command-center-window.md), [`internal/views/system.go`](https://github.com/frostyard/chairlift/blob/1cf6c02252aa9d36e0b4d8aca892502cf39844c4/internal/views/system.go), [`internal/views/pageview/pageview.go`](https://github.com/frostyard/chairlift/blob/1cf6c02252aa9d36e0b4d8aca892502cf39844c4/internal/views/pageview/pageview.go), [`internal/views/actionmsg/actionmsg.go`](https://github.com/frostyard/chairlift/blob/1cf6c02252aa9d36e0b4d8aca892502cf39844c4/internal/views/actionmsg/actionmsg.go), [`internal/views/flatpakstatus/flatpakstatus.go`](https://github.com/frostyard/chairlift/blob/1cf6c02252aa9d36e0b4d8aca892502cf39844c4/internal/views/flatpakstatus/flatpakstatus.go), [`internal/homebrew/trust.go`](https://github.com/frostyard/chairlift/blob/1cf6c02252aa9d36e0b4d8aca892502cf39844c4/internal/homebrew/trust.go).
- Problem reporting: ChairLift release v0.15.0 commit [`e3e434a2843512c99538c08070bafd1c965eb7f8`](https://github.com/frostyard/chairlift/tree/e3e434a2843512c99538c08070bafd1c965eb7f8), released 2026-11-05 ([release](https://github.com/frostyard/chairlift/releases/tag/v0.15.0)); [chairlift#267](https://github.com/frostyard/chairlift/pull/267): [`docs/adr/0015-problems-page-and-opt-in-reporting.md`](https://github.com/frostyard/chairlift/blob/e3e434a2843512c99538c08070bafd1c965eb7f8/docs/adr/0015-problems-page-and-opt-in-reporting.md), [`docs/specs/problem-reporting.md`](https://github.com/frostyard/chairlift/blob/e3e434a2843512c99538c08070bafd1c965eb7f8/docs/specs/problem-reporting.md).
- The Problems page: ChairLift release v0.14.0 commit [`54124831081796ffdadd4e10644fdc20719bf723`](https://github.com/frostyard/chairlift/tree/54124831081796ffdadd4e10644fdc20719bf723), released 2026-11-05 ([release](https://github.com/frostyard/chairlift/releases/tag/v0.14.0)); [chairlift#266](https://github.com/frostyard/chairlift/pull/266): [`README.md`](https://github.com/frostyard/chairlift/blob/54124831081796ffdadd4e10644fdc20719bf723/README.md), [`docs/adr/0015-problems-page-and-opt-in-reporting.md`](https://github.com/frostyard/chairlift/blob/54124831081796ffdadd4e10644fdc20719bf723/docs/adr/0015-problems-page-and-opt-in-reporting.md), [`docs/specs/problems-page.md`](https://github.com/frostyard/chairlift/blob/54124831081796ffdadd4e10644fdc20719bf723/docs/specs/problems-page.md), [`CONFIG.md`](https://github.com/frostyard/chairlift/blob/54124831081796ffdadd4e10644fdc20719bf723/CONFIG.md).
- [`docs/adr/0014-first-run-mode.md`](https://github.com/frostyard/chairlift/blob/7aada596112fb0ed833a5ed99b7c62c5f4411b4c/docs/adr/0014-first-run-mode.md) (the first-login setup), [`docs/design/package-managers.md`](https://github.com/frostyard/chairlift/blob/7aada596112fb0ed833a5ed99b7c62c5f4411b4c/docs/design/package-managers.md) (each Flatpak remote is checked on its own).
- [`docs/adr/0012-firmware-updates-use-fwupds-own-polkit.md`](https://github.com/frostyard/chairlift/blob/64245bc9852c4171e9b55b46048d8cf64e7a0f47/docs/adr/0012-firmware-updates-use-fwupds-own-polkit.md) (fwupd authenticates the install), [`docs/adr/0013-firmware-updates-are-on-by-default.md`](https://github.com/frostyard/chairlift/blob/64245bc9852c4171e9b55b46048d8cf64e7a0f47/docs/adr/0013-firmware-updates-are-on-by-default.md).
- Image packages: [Snow](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/shared/packages/snow/mkosi.conf) and [Sundog](https://github.com/frostyard/snosi/blob/b2858ca0222814c395cf8248db98f3e096d57dc9/shared/packages/sundog/mkosi.conf).
- Snow and Snowfield's login trigger: [snosi ADR-0028](https://github.com/frostyard/snosi/blob/770f9a3c82c4bb7348f6c477fce08febf25554af/docs/adr/0028-first-login-runs-chairlift-first-run.md).
