---
title: Firn
description: "Choose a sign-in keyboard layout, reinstall from a saved Firn recipe, and move an old bootc recipe to version 2."
follows:
  repo: frostyard/firn
  tag: v0.15.0
---

Firn is the Frostyard installer. It installs a bootc image from one TOML file,
the recipe. The terminal wizard and the graphical installer both write a
recipe, and you can run the same install again from it without a wizard. This
guide follows Firn v0.15.0. The Firn version on the Snow installer ISO depends
on the build you download. See the full
[Firn documentation](https://frostyard.github.io/firn/).

For a first install, follow
[Install, update, and roll back](/docs/images/install-update/).

From v0.12.0, the graphical installer draws in the Frostyard look, light or
dark. It follows the desktop's text size and high-contrast setting, but not its
accent color. The commands and recipes on this page do not change. See
[The graphical installer](https://frostyard.github.io/firn/guides/graphical-installer/).

On installer media that include `firn-gui` v0.13.0 or later, you can run
`firn-gui --kiosk` for kiosk mode. Close and `Ctrl+Q` do nothing. Use **Use
the console installer** to leave the window; the end screen also offers
**Power off** and **Restart**. See
[Kiosk mode](https://frostyard.github.io/firn/guides/graphical-installer/#kiosk-mode)
for the controls and their safety limits.

## Choose a keyboard layout

On Snow installer media with keyboard switching, choose the layout you want
for sign-in. The graphical installer and the local console installer switch
to it for the account password and show which layout to use. If the installer
cannot use the chosen layout, it tells you and falls back to English (US)
for account entry and sign-in. Changing the layout clears passwords you
already entered.

With switching available, the local console installer offers English (US),
English (UK), German, German (no dead keys), and French. Use characters you
can type directly for the account password. Dead-key combinations can differ
between the console and graphical sign-in.

Over SSH, over serial, or on a separate live desktop, you can still choose the
sign-in layout. Activate it on your computer before you type the account
password. Firn cannot switch your computer's keyboard for you.

On the Snow installer ISO, the local installer uses English (US) for the disk
passphrase and MokManager password. Those prompts also use English (US) at
startup, whatever you chose for sign-in. If your computer controls the keyboard,
switch to English (US) for those fields or use characters you can type on that
layout at startup.

## Account password refused after an older install

Older Snow installer media could leave the keyboard in English (US) while
you typed the account password, even if you chose a different sign-in layout.
Use this workaround only if you set the password on those older media and
cannot sign in with the chosen layout.

If the sign-in screen offers English (US), select it and press the same keys
you pressed during installation. Otherwise, use the active layout to type the
characters those keys produce on an English (US) keyboard. See the
[German sign-in example](/docs/images/install-update/#troubleshooting) for Y/Z
and dead keys. After signing in, change the account password using the layout
you normally use. This does not change the disk passphrase or the one-time
MokManager password.

For a new install, use the current Snow ISO. An existing installer USB drive
does not gain keyboard switching when a new Firn package is released.

## Keep the recipe

After you confirm an install in a wizard, Firn saves the recipe you reviewed
as `recipe.toml` in a private directory below `/run/firn`. If the installer
shows a `firn install --confirm` command at the end, write it down. It gives
you the target disk and the full path of the saved recipe.

The saved recipe and its password files stay there only until the installer
environment reboots. To keep the recipe, copy it and any files it refers to
into private storage before rebooting.

If you set a disk passphrase, a MOK password, or an account password, the
recipe refers to its file by `passphrase_file`, `mok_password_file`, or
`password_file`. Before reusing the recipe, make sure each referenced file
exists at the named path, or update the path. Each password file must be a
regular file that is not readable by everyone.

## Reinstall from a recipe

Boot the installer ISO and open a root console on the machine you will install.

1. Check the recipe against the schema and this machine:

   ```bash
   firn validate recipe.toml
   ```

   Firn fails on any error in the recipe. It does not touch a disk.

2. Run the preflight:

   ```bash
   firn install --dry-run recipe.toml
   ```

   The preflight changes no disk and needs no confirmation. `-n` is the
   short form of `--dry-run`.

3. Install. The value of `--confirm` must match `[target].disk` in the recipe
   exactly:

   ```bash
   firn install --confirm /dev/nvme0n1 recipe.toml
   ```

   Replace `/dev/nvme0n1` with the disk your recipe names. Firn erases that
   disk. If the recipe makes a recovery key, Firn prints it on stderr without
   pausing. Save the full key off the target disk before you close the console.

Firn runs one install at a time. If another install runs on the machine, Firn
does not start and touches nothing.

A recipe can name the disk by a `/dev/disk/by-id/` path. Then give
`--confirm` the same path, as the recipe writes it.

To install another machine, or to change a choice, edit the recipe. The
[recipe reference](https://frostyard.github.io/firn/reference/recipe/)
lists every field, and
[Headless install with a recipe](https://frostyard.github.io/firn/guides/headless-install/)
has the full steps.

Firn detects Secure Boot, a TPM, and UEFI on its own. In a VM, or when the
detection is wrong, set them with `--secure-boot`, `--tpm`, and `--uefi`. Each
takes `auto`, `on`, or `off`. For a script, add `--json-progress`: Firn then
writes each progress event as one JSON line, as
[Progress events](https://frostyard.github.io/firn/reference/progress/)
describes. When a recipe makes a recovery key, read the `key` field of the
`recovery_key` event on stdout. In either mode, save the key as one string
with no separators. Firn v0.15.0 and v0.15.1 emit 32 lowercase modhex letters.
If your script also runs older releases, accept 64 lowercase hex characters
too. Keep the key out of ordinary logs.

## Version 1 recipes stop working on 2026-12-30

Each recipe sets its schema in a `version` field. The wizard writes
`version = 2`.
From 2026-12-30 00:00 UTC, Firn rejects a bootc recipe with `version = 1`
before it changes a disk, with this error:

```text
bootc recipe version 1 is no longer accepted on and after 2026-12-30; validate the bootc fields, then change only version to 2; no conversion was performed
```

Firn never converts a recipe for you. To reuse a saved version 1 recipe:

1. Check that the recipe has `family = "bootc"` under `[image]`. Firn does not
   install A/B recipes. Do not convert one to bootc.
2. Change only `version = 1` to `version = 2`.
3. On the installer medium you will use, validate the recipe:

   ```bash
   firn validate recipe.toml
   ```

   Fix any error it reports. Check that every file the recipe names exists
   on that medium.

The cutoff is built into Firn. No setting or environment variable moves it.
Firn v0.11.0 and later have this cutoff. Earlier bootc installers without
it still accept version 1. Firn releases before v0.6.0 cannot read version 2.

## See also

- [Install, update, and roll back](/docs/images/install-update/)
- [Firn documentation](https://frostyard.github.io/firn/)
- [Firn commands](https://frostyard.github.io/firn/reference/cli/)
- [The graphical installer](https://frostyard.github.io/firn/guides/graphical-installer/)
- [Recipe reference](https://frostyard.github.io/firn/reference/recipe/)
- [Progress events](https://frostyard.github.io/firn/reference/progress/)
- [Firn README](https://github.com/frostyard/firn/blob/main/README.md)

## Sources

Reviewed 2026-12-30 against [Firn v0.15.0](https://github.com/frostyard/firn/releases/tag/v0.15.0), commit
[`e44fc9798d6164d51528d2cb3ab7324e4b488b11`](https://github.com/frostyard/firn/tree/e44fc9798d6164d51528d2cb3ab7324e4b488b11).
Snow ISO [build `snosi-installer_20261230145334`](https://github.com/frostyard/snosi/actions/runs/52774511528) [shipped with Firn v0.15.0](https://github.com/frostyard/snosi/blob/3224baaf207044759e6fe37e7f1f2d1bf60edb5c/shared/firn-installer/mkosi.conf#L209-L219).

- Keyboard selection and fallback in Firn v0.15.0: [Graphical installer](https://github.com/frostyard/firn/blob/e44fc9798d6164d51528d2cb3ab7324e4b488b11/site/content/guides/graphical-installer.md#L68-L74), [terminal wizard](https://github.com/frostyard/firn/blob/e44fc9798d6164d51528d2cb3ab7324e4b488b11/site/content/guides/terminal-wizard.md#configure-the-system) and [console keyboard choices and apply logic](https://github.com/frostyard/firn/blob/e44fc9798d6164d51528d2cb3ab7324e4b488b11/internal/tui/keyboard.go).
- Saved sessions and recovery-key output: [Headless install with a recipe](https://github.com/frostyard/firn/blob/e44fc9798d6164d51528d2cb3ab7324e4b488b11/site/content/guides/headless-install.md) and [progress events](https://github.com/frostyard/firn/blob/e44fc9798d6164d51528d2cb3ab7324e4b488b11/site/content/reference/progress.md#recovery-key-handling). `--confirm` and `--json-progress` are registered in [`cmd/firn/install.go`](https://github.com/frostyard/firn/blob/e44fc9798d6164d51528d2cb3ab7324e4b488b11/cmd/firn/install.go#L132-L134). [`clix` v0.5.2](https://github.com/frostyard/clix/blob/c93d1adaa7ea7d3fc1821a576305b7df68cbd3e0/flags.go#L25-L36) registers `--dry-run` (`-n`); [Firn reads it here](https://github.com/frostyard/firn/blob/e44fc9798d6164d51528d2cb3ab7324e4b488b11/cmd/firn/install.go#L59-L66). `--secure-boot`, `--tpm` and `--uefi` are registered in [`cmd/firn/root.go`](https://github.com/frostyard/firn/blob/e44fc9798d6164d51528d2cb3ab7324e4b488b11/cmd/firn/root.go#L81-L87).
- Version 1 cutoff [definition](https://github.com/frostyard/firn/blob/e44fc9798d6164d51528d2cb3ab7324e4b488b11/internal/recipe/validate.go#L14-L23) and [rejection](https://github.com/frostyard/firn/blob/e44fc9798d6164d51528d2cb3ab7324e4b488b11/internal/recipe/validate.go#L112-L121). The [terminal wizard](https://github.com/frostyard/firn/blob/e44fc9798d6164d51528d2cb3ab7324e4b488b11/internal/tui/wizard_pages.go#L561-L584) checks the typed disk path.

- [Firn v0.15.1](https://github.com/frostyard/firn/releases/tag/v0.15.1) keeps the same [headless recovery-key output](https://github.com/frostyard/firn/blob/1007ceaeef91ea42aca66b0491c0a21d18724ca9/site/content/reference/progress.md#recovery-key-handling).

### Historical sources

Reviewed 2026-11-18 against Firn v0.13.0, commit
[`92baf6ec4c72d68811575b685c82a62443c06803`](https://github.com/frostyard/firn/tree/92baf6ec4c72d68811575b685c82a62443c06803),
released 2026-11-18.

- [Firn v0.13.0 release](https://github.com/frostyard/firn/releases/tag/v0.13.0): kiosk mode in [`site/content/guides/graphical-installer.md`](https://github.com/frostyard/firn/blob/92baf6ec4c72d68811575b685c82a62443c06803/site/content/guides/graphical-installer.md#kiosk-mode), the opt-in flag in [`gui/cmd/firn-gui/main.go`](https://github.com/frostyard/firn/blob/92baf6ec4c72d68811575b685c82a62443c06803/gui/cmd/firn-gui/main.go#L50), close and quit guards in [`gui/internal/installer/app.go`](https://github.com/frostyard/firn/blob/92baf6ec4c72d68811575b685c82a62443c06803/gui/internal/installer/app.go#L262-L297), and end-screen actions in [`gui/internal/installer/installpage.go`](https://github.com/frostyard/firn/blob/92baf6ec4c72d68811575b685c82a62443c06803/gui/internal/installer/installpage.go#L216-L275).

Reviewed 2026-11-12 against Firn v0.12.0, commit
[`fa12545eef78dea25a4cb0b85b681c96fabbbf4e`](https://github.com/frostyard/firn/tree/fa12545eef78dea25a4cb0b85b681c96fabbbf4e),
released 2026-11-12. Earlier reviews: 2026-11-11 against Firn v0.11.1, commit
[`1427f44d0d559eebf484a6cb9a343e6c0d424d17`](https://github.com/frostyard/firn/tree/1427f44d0d559eebf484a6cb9a343e6c0d424d17),
and 2026-11-03 against Firn v0.11.0, commit
[`3e5007407e22fa24dd15c733f17be38d9dc4b446`](https://github.com/frostyard/firn/tree/3e5007407e22fa24dd15c733f17be38d9dc4b446).

- [Firn v0.12.0 release](https://github.com/frostyard/firn/releases/tag/v0.12.0): `firn-gui` draws in frostui's Frostyard look ([firn#150](https://github.com/frostyard/firn/pull/150), [`docs/adr/0022-draw-the-graphical-installer-with-frostui.md`](https://github.com/frostyard/firn/blob/fa12545eef78dea25a4cb0b85b681c96fabbbf4e/docs/adr/0022-draw-the-graphical-installer-with-frostui.md), Accepted; [`site/content/guides/graphical-installer.md`](https://github.com/frostyard/firn/blob/fa12545eef78dea25a4cb0b85b681c96fabbbf4e/site/content/guides/graphical-installer.md)). No file under `cmd/` or `internal/` changes after v0.11.1. The graphical installer page answered HTTP 200 on 2026-11-12.
- [Firn v0.11.1 release](https://github.com/frostyard/firn/releases/tag/v0.11.1): the build moves to Go 1.27.4 for its security fixes ([firn#146](https://github.com/frostyard/firn/pull/146)), the documentation site ([firn#142](https://github.com/frostyard/firn/pull/142)), and `firn install` reads the common `--dry-run` (`-n`) flag from clix v0.5.0 ([firn#132](https://github.com/frostyard/firn/pull/132), a dependency update that the release notes do not list; [`cmd/firn/install.go`](https://github.com/frostyard/firn/blob/1427f44d0d559eebf484a6cb9a343e6c0d424d17/cmd/firn/install.go), [`cmd/firn/root.go`](https://github.com/frostyard/firn/blob/1427f44d0d559eebf484a6cb9a343e6c0d424d17/cmd/firn/root.go)).
- The documentation site, at v0.11.1: [`site/properdocs.yml`](https://github.com/frostyard/firn/blob/1427f44d0d559eebf484a6cb9a343e6c0d424d17/site/properdocs.yml) (`site_url: https://frostyard.github.io/firn/`), [`site/content/guides/headless-install.md`](https://github.com/frostyard/firn/blob/1427f44d0d559eebf484a6cb9a343e6c0d424d17/site/content/guides/headless-install.md) and [`site/content/reference/cli.md`](https://github.com/frostyard/firn/blob/1427f44d0d559eebf484a6cb9a343e6c0d424d17/site/content/reference/cli.md) (`--dry-run`, `-n`). Each linked page answered HTTP 200 on 2026-11-11.
- [`README.md`](https://github.com/frostyard/firn/blob/1427f44d0d559eebf484a6cb9a343e6c0d424d17/README.md) at v0.11.1 links the documentation site.
- [Firn v0.11.0 release](https://github.com/frostyard/firn/releases/tag/v0.11.0)
- [`README.md`](https://github.com/frostyard/firn/blob/3e5007407e22fa24dd15c733f17be38d9dc4b446/README.md)
- [`docs/specs/recipe-schema.md`](https://github.com/frostyard/firn/blob/3e5007407e22fa24dd15c733f17be38d9dc4b446/docs/specs/recipe-schema.md)
- [`docs/specs/progress-protocol.md`](https://github.com/frostyard/firn/blob/3e5007407e22fa24dd15c733f17be38d9dc4b446/docs/specs/progress-protocol.md)
- [`docs/design/architecture.md`](https://github.com/frostyard/firn/blob/3e5007407e22fa24dd15c733f17be38d9dc4b446/docs/design/architecture.md)
- [`docs/plans/roadmap.md`](https://github.com/frostyard/firn/blob/3e5007407e22fa24dd15c733f17be38d9dc4b446/docs/plans/roadmap.md)
- [`docs/adr/0016-bootc-only-recipe-contract.md`](https://github.com/frostyard/firn/blob/3e5007407e22fa24dd15c733f17be38d9dc4b446/docs/adr/0016-bootc-only-recipe-contract.md)
- [`docs/adr/0021-graphical-installer-separate-executable.md`](https://github.com/frostyard/firn/blob/3e5007407e22fa24dd15c733f17be38d9dc4b446/docs/adr/0021-graphical-installer-separate-executable.md)
