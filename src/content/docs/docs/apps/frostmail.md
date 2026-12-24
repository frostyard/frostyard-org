---
title: Frostmail
description: Read, search, and send mail with contacts, calendars, and tasks. Install the Frostmail desktop client from the Frostyard Flatpak remote.
follows:
  repo: frostyard/frostmail
  tag: v0.13.0
---

Frostmail is a Linux desktop mail client with contacts, calendars, and tasks.

## Status

Frostmail is pre-release. The latest release is v0.13.0. The Linux Flatpak
starts the Frostmail desktop client in a Wails window by default. It includes
`maild` for local sync and `mailctl` for the command line.

The Frostyard Flatpak remote serves version 0.13.0. This release still carries
the older NSGo client: run
`flatpak run --env=FROSTMAIL_UI=nsgo org.frostyard.Frostmail` to start it. The
MyGo client was removed in v0.11.0.

## Install

On Linux, follow the [Frostyard Flatpak install steps](https://github.com/frostyard/flatpak-index/blob/main/README.md#install)
for `org.frostyard.Frostmail`, including the per-user Flathub setup for the
runtime. Launch Frostmail from your app menu or run
`flatpak run org.frostyard.Frostmail`.

The Frostmail client opens. If you have no account set up, Frostmail shows a
welcome screen. For sign-in, see [Accounts and providers](https://github.com/frostyard/frostmail/blob/main/docs/design/accounts.md#sign-in).

For a source build, see [Desktop setup](https://github.com/frostyard/frostmail/blob/main/docs/design/desktop.md#installing-for-one-user).

## Documentation

- [Frostmail project](https://github.com/frostyard/frostmail): features and project documentation.
- [Release history](https://github.com/frostyard/frostmail/releases): what changed in each version.
- [The Flatpak's own maild](https://github.com/frostyard/frostmail/blob/main/docs/design/desktop.md#the-flatpaks-own-maild): local storage and moving from a host daemon.
- [Frostmail privacy policy](/privacy): what data Frostmail uses and how to remove it.

## Limits

- Back up `~/.var/app/org.frostyard.Frostmail/` before you install a newer
  Flatpak. An older `maild` refuses to open a database with a newer schema.
- Gmail OAuth needs [your own Google client](https://github.com/frostyard/frostmail/blob/main/docs/design/accounts.md#setting-up-a-personal-google-client).
  Microsoft work and school accounts are not supported.

## See also

- [Frostnotes](/docs/apps/frostnotes/)
- [nsl](/docs/tools/nsl/)

## Sources

- [Frostmail v0.13.0](https://github.com/frostyard/frostmail/releases/tag/v0.13.0), published 2026-12-03. See the [README at the release commit](https://github.com/frostyard/frostmail/blob/96deba4c135561962a204653b0138ba0728d9ac4/README.md).
- [Frostyard Flatpak catalog](https://frostyard.github.io/flatpak-index/index/static): `org.frostyard.Frostmail` version `0.13.0` as checked on 2026-12-03 after the [promotion run](https://github.com/frostyard/frostmail/actions/runs/47100934231) and the [index publish](https://github.com/frostyard/flatpak-index/actions/runs/47100987925). The published Flatpak (OCI digest `sha256:7286f20e51d3e64a898105910aafed57efd6b5bff981aa985ba1ffce7ea1edac`) was built from the v0.13.0 release commit, which is the tag's peeled commit `96deba4c135561962a204653b0138ba0728d9ac4`. Its [launcher](https://github.com/frostyard/frostmail/blob/96deba4c135561962a204653b0138ba0728d9ac4/packaging/flatpak/frostmail.sh) starts the Wails client by default and starts the NSGo client when `FROSTMAIL_UI=nsgo` is set.
