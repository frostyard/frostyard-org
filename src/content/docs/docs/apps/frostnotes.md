---
title: Frostnotes
description: Keep plain Markdown notes in your own folder. Use the Frostnotes Flatpak to index and optionally sync them through a hub you host.
follows:
  repo: frostyard/frostnotes
  tag: v0.9.0
---

Keep your Markdown notes in a folder you own and edit them with Obsidian or
another editor. Frostnotes indexes your notes and can sync them through a hub
you host. You do not need a hub for local use.

## Status

**Frostnotes is retiring.** This guide stays available for existing installs.

Frostnotes is pre-release. The latest release is v0.9.0. The Linux Flatpak
includes `notesd` and `notesctl`. It has no desktop window or app-grid entry.

The release attaches `frostyard-notesd_0.9.0_amd64.deb` for a lodge host. It
contains `notesd`, `notesctl`, systemd units, user setup, and the React web app
for Notes in lodge. The `.deb` does not install a desktop editor.

On Frostyard images, the [notesd system extension](/docs/sysexts/notesd/) is
the separate server package. The system extension carries its own version.
Check the [catalog](/docs/sysexts/) for published extension versions.

The hub moved behind lodge on 2026-10-26. Notes inside lodge is done: the hub
runs as lodge's Notes app. The 7-day sync trial's daily checks were not recorded,
so the trial is not verified in full. See the [Notes in lodge plan](https://github.com/frostyard/frostnotes/blob/main/docs/plans/0006-m4-notes-inside-lodge.md).

## Install

Follow the [Frostyard Flatpak install steps](https://github.com/frostyard/flatpak-index/blob/main/README.md#install)
for `org.frostyard.Frostnotes`, including the per-user Flathub setup for the
runtime. Run `flatpak run org.frostyard.Frostnotes` from a terminal to start
`notesd`. Your desktop may ask once to let Frostnotes run in the background.
The launcher waits up to 10 minutes for an answer, then prints `notesctl status`
output in the terminal.

Use `flatpak run --command=notesctl org.frostyard.Frostnotes status` to check
the daemon and its vaults. See [Flatpak setup](https://github.com/frostyard/frostnotes/blob/main/docs/design/app.md#the-flatpak)
to register a folder, pair with a hub, or change background startup.

If you are updating from a release with a window, `flatpak update` keeps
your vaults, hub pairing, and background setting. The window goes away, and
`--mygo` now exits with an error.

The Flatpak does not read data from a host `notesd` installation. If you are
moving from one, follow [Moving from a host notesd](https://github.com/frostyard/frostnotes/blob/main/docs/design/app.md#operational-notes)
in order. The Flatpak joins the hub as a new device.

### Install the hub on lodge's host

Frostnotes v0.8.0 shipped a WebAssembly editor for Notes in lodge. The app
frame policy in lodge v0.6.1 blocks WebAssembly, so that editor does not load
there. lodge v0.7.0 added the permission, and v0.7.1 keeps it. On a host that
still runs lodge v0.6.1, keep `notesd` below v0.8.0. The v0.8.0 editor has
not been run on a published lodge release. Its packaged preview used a
development gateway.

The v0.9.0 package returns to the React web app. An upgrade to v0.9.0
has not been tested with a published lodge release. For how a hub works, see
[The hub behind lodge](https://github.com/frostyard/frostnotes/blob/main/docs/design/hub.md).

## Documentation

- [Frostnotes project](https://github.com/frostyard/frostnotes) and [release history](https://github.com/frostyard/frostnotes/releases).
- [Development](https://github.com/frostyard/frostnotes/blob/main/docs/development.md): build the daemon, CLI, or web app from source.
- [Vaults and versions](https://github.com/frostyard/frostnotes/blob/main/docs/design/vault.md#versions): how writes are saved and how to restore a version.
- [Pairing and sessions](https://github.com/frostyard/frostnotes/blob/main/docs/design/sync.md#pairing-and-sessions): how devices connect to a hub.
- [Obsidian Bases subset](https://github.com/frostyard/frostnotes/blob/main/docs/specs/bases.md) and [MCP queries](https://github.com/frostyard/frostnotes/blob/main/docs/specs/mcp.md#queries): query notes from the CLI or an agent.

## Limits

- There is no graph view or base view in the apps yet. Queries support only
  the documented Obsidian Bases subset.
- `notesd` indexes notes over 10 MB by name only.
- Back up `~/.var/app/org.frostyard.Frostnotes/` before you install a newer
  Flatpak. For a build from source, back up `$XDG_DATA_HOME/frostnotes`.
  An older `notesd` refuses to open a database with a newer schema. For
  example, v0.6.0 cannot open the database after v0.7.0 has run.

## See also

- [Frostmail](/docs/apps/frostmail/)
- [nsl](/docs/tools/nsl/)

## Sources

- [Frostnotes v0.9.0 release](https://github.com/frostyard/frostnotes/releases/tag/v0.9.0), published 2026-11-26, and [README at the release commit](https://github.com/frostyard/frostnotes/blob/b5c482ba0d91122cacce0523a7dad04a4fa9b863/README.md).
- [Frostyard Flatpak catalog](https://frostyard.github.io/flatpak-index/index/static): `org.frostyard.Frostnotes` v0.9.0, OCI digest `sha256:a296e87b2a04c2128699bf34afa38ac68b92da684003a35bfae02091523547c2`. The [launcher](https://github.com/frostyard/frostnotes/blob/b5c482ba0d91122cacce0523a7dad04a4fa9b863/packaging/flatpak/frostnotes.sh) starts `notesd` and prints its status.
- [Server .deb](https://github.com/frostyard/frostnotes/releases/download/v0.9.0/frostyard-notesd_0.9.0_amd64.deb): SHA-256 `20ccddf20c81e81109d2561e0652fa67579036ba2e4b6c95da41d4d35eeab988`. Both packages attest to the same release commit. [Frostnotes #293](https://github.com/frostyard/frostnotes/pull/293) restores the React web app.
- The v0.8.0 warning concerns that release's [WebAssembly editor](https://github.com/frostyard/frostnotes/releases/tag/v0.8.0) and the [lodge v0.6.1 app-frame policy](https://github.com/frostyard/lodge/blob/6217d07b950f1a44517495711a56493fed766976/internal/gateway/headers.go#L65-L78). [Lodge #116](https://github.com/frostyard/lodge/pull/116) adds WebAssembly support, first shipped in [lodge v0.7.0](https://github.com/frostyard/lodge/releases/tag/v0.7.0). [`internal/gateway/headers.go` at v0.7.0](https://github.com/frostyard/lodge/blob/4a5449fdff5f7af05fc89f57d7ccbd85b06b1692/internal/gateway/headers.go#L74) and [at v0.7.1](https://github.com/frostyard/lodge/blob/28297995251ced9883c6c2fb6763d1506f516685/internal/gateway/headers.go#L74) carry `'wasm-unsafe-eval'`.
- v0.9.0 adds no database migration. [`0007_sync_pushes_refused.sql` is still the newest migration](https://github.com/frostyard/frostnotes/tree/b5c482ba0d91122cacce0523a7dad04a4fa9b863/internal/store/migrations). See [the v0.7.0 migration](https://github.com/frostyard/frostnotes/blob/83fb2a5ff5c3adf4e60048ab7a5ff7d0e49600b4/internal/store/migrations/0007_sync_pushes_refused.sql) and [the newer-schema check in v0.9.0](https://github.com/frostyard/frostnotes/blob/b5c482ba0d91122cacce0523a7dad04a4fa9b863/internal/store/store.go).
