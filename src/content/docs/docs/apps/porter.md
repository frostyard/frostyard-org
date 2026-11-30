---
title: Porter
description: "Porter is the owner's assistant inside lodge: a chat panel that reads your apps and drafts but never sends. Pre-release: the only package is a `.deb` of the daemon for lodge."
follows:
  repo: frostyard/porter
  tag: v0.4.1
---

Porter is a personal assistant that runs inside [lodge](/docs/apps/lodge/).
You talk to it in a chat panel beside whatever app you are in. You need it if
you run lodge and want an assistant that works across your apps.

- It reads your mail, calendar, tasks, and notes through their MCP endpoints.
- It drafts, and never sends. You send.
- It keeps its memory and its scheduled prompts (routines) as notes in your
  vault.
- It thinks through lodge's inference layer.
- It keeps one continuous thread.

Porter has no desktop app, and none is planned. No Porter Flatpak ships. Porter
works only behind lodge: you need lodge, Tailscale, and the other apps on
lodge.

## Status

Porter is pre-release. The latest release is v0.4.1. Each release attaches
one package, `frostyard-porterd_X.Y.Z_amd64.deb`, for lodge's host. On a
Frostyard image, the [porterd system extension](/docs/sysexts/porterd/)
installs it. Chat and routines are built and run on lodge's host, as lodge's
`porter` app. The extension can trail the release. From v0.2.0, you can run a routine at once from the Routines list in Activity. A run now has the rights and output of a scheduled run, and it does not move the routine's schedule. See [Run now](https://github.com/frostyard/porter/blob/main/docs/specs/routines.md#run-now). From v0.3.0, Porter's rail button in lodge shows how many capture and approval cards wait for you. The GitHub manager
phase is parked until a GitHub manager app exists in lodge.

## Install

Porter runs as lodge's `porter` app, on lodge's host. You need
[lodge](/docs/apps/lodge/), an inference alias that lodge routes to a model,
and the apps Porter reads. Download `frostyard-porterd_0.4.1_amd64.deb` from
the [v0.4.1 release](https://github.com/frostyard/porter/releases/tag/v0.4.1).
On lodge's own host, install the `.deb` by hand with `dpkg -i`. The
[packaging README](https://github.com/frostyard/porter/blob/main/packaging/README.md)
has the steps. The package installs `/usr/bin/porterd`, its units, and the web
bundle that lodge serves. The
[operational notes](https://github.com/frostyard/porter/blob/main/docs/design/overview.md#operational-notes)
cover the configuration, the tokens, and the agent socket. Step 5 of lodge's
[packaging README](https://github.com/frostyard/lodge/blob/main/packaging/README.md)
covers agents on lodge's host.

## Update and roll back

### Before you update to v0.4.0

Follow these steps if you upgrade from a release older than v0.4.0 to v0.4.0
or later.

Porter stopped reading feeds in v0.4.0. frostread (the lodge app `read`) is
retired and its repository is archived. If you used Read with Porter, remove
`"read"` from the `apps` list in `/etc/porter/porter.json`. The default list is
`notes` and `mail`. An explicit list does not change on upgrade. Edit any
routine that asks for feeds or a Reading section. Porter has no replacement
feed tool, so use a separate feed reader. If Read still appears in lodge,
[remove frostread](/docs/apps/lodge/#remove-frostread).

### Install the update

On a Frostyard image, Updex updates and rolls back the porterd system
extension.
[Update, roll back, and remove](/docs/sysexts/porterd/#update-roll-back-and-remove)
has the steps, with the backup to take first. The release `.deb` is built for
that extension, and it is not in the Frostyard APT repository. To check a
download, run
`gh attestation verify frostyard-porterd_0.4.1_amd64.deb --repo frostyard/porter`.

On lodge's own host, which is installed by hand, follow
[Update](https://github.com/frostyard/porter/blob/main/packaging/README.md#update) and
[Roll back](https://github.com/frostyard/porter/blob/main/packaging/README.md#roll-back)
in the packaging README. The Update steps check the package and take a
rollback archive before the new `.deb` goes in.

## Documentation

- [README](https://github.com/frostyard/porter/blob/main/README.md): what Porter is and what is built.
- [Design overview](https://github.com/frostyard/porter/blob/main/docs/design/overview.md): how Porter works and what it reaches.
- [Operational notes](https://github.com/frostyard/porter/blob/main/docs/design/overview.md#operational-notes): configuration, tokens, dependencies, and logs.
- [Packaging](https://github.com/frostyard/porter/blob/main/packaging/README.md): the `.deb`, update, roll back, and the system extension.
- [Limits](https://github.com/frostyard/porter/blob/main/README.md#limits): what Porter does not do, and what can go wrong.
- [Routines](https://github.com/frostyard/porter/blob/main/docs/specs/routines.md): how to write a routine.
- [ADR-0004](https://github.com/frostyard/porter/blob/main/docs/adr/0004-porter-drafts-and-the-owner-sends.md): Porter drafts and the owner sends.
- [ADR-0005](https://github.com/frostyard/porter/blob/main/docs/adr/0005-memory-and-routines-live-in-the-vault.md): memory and routines live in the vault.
- [ADR-0006](https://github.com/frostyard/porter/blob/main/docs/adr/0006-one-continuous-thread.md): one continuous thread.
- [ADR-0008](https://github.com/frostyard/porter/blob/main/docs/adr/0008-porter-no-longer-reads-frostread.md): Porter no longer reads frostread.
- [Roadmap](https://github.com/frostyard/porter/blob/main/docs/plans/0001-roadmap.md): what is built and what comes next.

## See also

- [lodge](/docs/apps/lodge/)
- [Frostnotes](/docs/apps/frostnotes/)
- [Frostmail](/docs/apps/frostmail/)
- [nsl](/docs/tools/nsl/)

## Sources

Reviewed 2026-11-29.

- [Porter v0.4.1 release](https://github.com/frostyard/porter/releases/tag/v0.4.1): the amd64 `.deb`, [packaging](https://github.com/frostyard/porter/blob/v0.4.1/packaging/README.md), and [configuration defaults](https://github.com/frostyard/porter/blob/v0.4.1/internal/config/config.go).
- [Porter v0.4.0 release](https://github.com/frostyard/porter/releases/tag/v0.4.0): Read removal, lodge/kit v0.5.0 and web dependency updates. See also the [archived frostread repository](https://github.com/frostyard/frostread).
- Porter v0.3.0 commit [`1f7185ff82a8d06097f31d20ef0e910a75008aef`](https://github.com/frostyard/porter/tree/1f7185ff82a8d06097f31d20ef0e910a75008aef), released 2026-11-11. Its [release](https://github.com/frostyard/porter/releases/tag/v0.3.0) attaches only `frostyard-porterd_0.3.0_amd64.deb`. It adds the rail badge ([porter#33](https://github.com/frostyard/porter/pull/33); [`docs/design/overview.md`](https://github.com/frostyard/porter/blob/1f7185ff82a8d06097f31d20ef0e910a75008aef/docs/design/overview.md), The rail badge) and moves lodge's host to the release `.deb` ([porter#26](https://github.com/frostyard/porter/pull/26); [`packaging/README.md`](https://github.com/frostyard/porter/blob/1f7185ff82a8d06097f31d20ef0e910a75008aef/packaging/README.md), Update and Roll back). [`README.md`](https://github.com/frostyard/porter/blob/1f7185ff82a8d06097f31d20ef0e910a75008aef/README.md) (Limits).
- Porter v0.2.0 commit [`99ab9a393596b13e096a5c111a3c4f7ac7ac0429`](https://github.com/frostyard/porter/tree/99ab9a393596b13e096a5c111a3c4f7ac7ac0429), released 2026-11-03. Its [release](https://github.com/frostyard/porter/releases/tag/v0.2.0) attaches only `frostyard-porterd_0.2.0_amd64.deb`. It adds the run now ([porter#25](https://github.com/frostyard/porter/pull/25)).
- [`README.md`](https://github.com/frostyard/porter/blob/99ab9a393596b13e096a5c111a3c4f7ac7ac0429/README.md)
- [`docs/design/overview.md`](https://github.com/frostyard/porter/blob/99ab9a393596b13e096a5c111a3c4f7ac7ac0429/docs/design/overview.md), [`docs/plans/0001-roadmap.md`](https://github.com/frostyard/porter/blob/99ab9a393596b13e096a5c111a3c4f7ac7ac0429/docs/plans/0001-roadmap.md), [`docs/specs/routines.md`](https://github.com/frostyard/porter/blob/99ab9a393596b13e096a5c111a3c4f7ac7ac0429/docs/specs/routines.md)
- [`docs/adr/0004-porter-drafts-and-the-owner-sends.md`](https://github.com/frostyard/porter/blob/99ab9a393596b13e096a5c111a3c4f7ac7ac0429/docs/adr/0004-porter-drafts-and-the-owner-sends.md), [`docs/adr/0005-memory-and-routines-live-in-the-vault.md`](https://github.com/frostyard/porter/blob/99ab9a393596b13e096a5c111a3c4f7ac7ac0429/docs/adr/0005-memory-and-routines-live-in-the-vault.md), [`docs/adr/0006-one-continuous-thread.md`](https://github.com/frostyard/porter/blob/99ab9a393596b13e096a5c111a3c4f7ac7ac0429/docs/adr/0006-one-continuous-thread.md)
- frostread is retired: [porter#51](https://github.com/frostyard/porter/pull/51), merged 2026-11-15 (merge commit [`301c35f8aa8092923f41d9b6da765a1c362572ad`](https://github.com/frostyard/porter/tree/301c35f8aa8092923f41d9b6da765a1c362572ad)): [`docs/adr/0008-porter-no-longer-reads-frostread.md`](https://github.com/frostyard/porter/blob/301c35f8aa8092923f41d9b6da765a1c362572ad/docs/adr/0008-porter-no-longer-reads-frostread.md) (Accepted).
- lodge commit [`bd6fa7b391d08ce0de44d80a875e4a386e415985`](https://github.com/frostyard/lodge/tree/bd6fa7b391d08ce0de44d80a875e4a386e415985): [`packaging/README.md`](https://github.com/frostyard/lodge/blob/bd6fa7b391d08ce0de44d80a875e4a386e415985/packaging/README.md)
- Suite rule: core [`docs/adr/0062-make-desktop-suite-apps-standalone-flatpaks-with-opt-in-lodge.md`](https://github.com/frostyard/core/blob/4d340b939fccab2ecb7f0be5dbf9e7ab7c03963c/docs/adr/0062-make-desktop-suite-apps-standalone-flatpaks-with-opt-in-lodge.md) (Accepted 2026-10-27) at `4d340b939fccab2ecb7f0be5dbf9e7ab7c03963c`.
- snosi PR [snosi#1173](https://github.com/frostyard/snosi/pull/1173), merged 2026-10-28, adds the lodge, readd, and porterd extensions.
- snosi PR [snosi#1175](https://github.com/frostyard/snosi/pull/1175), merged 2026-10-28, pins porterd 0.1.1. `https://repository.frostyard.org/ext/porterd/SHA256SUMS`, checked 2026-11-15, lists 0.1.0, 0.1.1, 0.2.0, and 0.3.0.
- core commit [`cd2720e0c55d08f3ba8f28a3b55dd5796a5c425a`](https://github.com/frostyard/core/tree/cd2720e0c55d08f3ba8f28a3b55dd5796a5c425a): [`docs/plans/0010-suite-packaging.md`](https://github.com/frostyard/core/blob/cd2720e0c55d08f3ba8f28a3b55dd5796a5c425a/docs/plans/0010-suite-packaging.md) (Phase 2: the `.deb` is not registered with apt-publisher)
- [`packaging/nfpm.yaml`](https://github.com/frostyard/porter/blob/99ab9a393596b13e096a5c111a3c4f7ac7ac0429/packaging/nfpm.yaml) (the description says "Built for Snosi's sysext")
