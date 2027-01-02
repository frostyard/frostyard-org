---
title: Frostmail
description: Read, search, and send mail with contacts, calendars, and tasks. Install the Frostmail desktop client from the Frostyard Flatpak remote.
follows:
  repo: frostyard/frostmail
  tag: v0.14.0
---

Frostmail is a Linux desktop mail client with contacts, calendars, and tasks.

## Status

Frostmail is pre-release. The latest release is v0.14.0. Wails is the only
desktop client in the Linux Flatpak. The Flatpak includes `maild` for local
sync and `mailctl` for the command line.

The Frostyard Flatpak remote serves version 0.14.0. This release removes the
NSGo client and ignores `FROSTMAIL_UI=nsgo`. The MyGo client was removed in
v0.11.0.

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
- Frostmail v0.14.0 no longer connects to the old Lodge web shell. If you have
  a saved Lodge host address, Frostmail stops before opening local mail.
  To switch to local mail, move the `app.json` file named in the warning aside,
  then reopen Frostmail.
  This does not copy mail or settings from Lodge. Back up anything that only
  exists on the host before taking it offline.
- Gmail OAuth needs [your own Google client](https://github.com/frostyard/frostmail/blob/main/docs/design/accounts.md#setting-up-a-personal-google-client).
  Microsoft work and school accounts are not supported.

## See also

- [nsl](/docs/tools/nsl/)

## Sources

- [Frostmail v0.14.0](https://github.com/frostyard/frostmail/releases/tag/v0.14.0), published 2026-12-28. See the [README](https://github.com/frostyard/frostmail/blob/c39faa897f722459735588e10ada43bb08f924e4/README.md), [Flatpak launcher](https://github.com/frostyard/frostmail/blob/c39faa897f722459735588e10ada43bb08f924e4/packaging/flatpak/frostmail.sh) and [check for a saved Lodge address](https://github.com/frostyard/frostmail/blob/c39faa897f722459735588e10ada43bb08f924e4/internal/config/appconfig.go) at the release commit.
- [Frostyard Flatpak catalog](https://frostyard.github.io/flatpak-index/index/static): `org.frostyard.Frostmail` version `0.14.0`, checked on 2026-12-29 after the [promotion run](https://github.com/frostyard/frostmail/actions/runs/52413913978) and [index publish](https://github.com/frostyard/flatpak-index/actions/runs/52413962210). The published Flatpak (OCI digest `sha256:6a798f2d622aef83abb96db05fa6406eae62f8248e9d420eff8300dfd17b7e8a`) was built from the [v0.14.0-rc.1 candidate](https://github.com/frostyard/frostmail/actions/runs/52370900079) at the same commit as v0.14.0.
