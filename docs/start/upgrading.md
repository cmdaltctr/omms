# Updating and upgrading

This page covers updates, pinning a version, and older stores.

## Updating OMMS

Install OMMS without a version number, as the [README](../../README.md#set-up)
shows. Pi and OpenCode then install each new release by themselves. The
standalone web app does the same and restarts itself on the new copy.

When a Pi or OpenCode session starts, OMMS compares its version with npm
`latest`. If npm has a newer release (not a prerelease), OMMS runs the host
update command in the background. OpenCode also checks every 6 hours. The
OpenCode background service runs the same check, so OpenCode without its TUI
(for example OpenChamber) also updates. A second session does not start another update for the same release within 30 minutes.

| Agent       | Command that OMMS runs. You can run it by hand too.                     |
| ----------- | ----------------------------------------------------------------------- |
| Pi          | `pi update npm:om-memory-system` (or `pi update --extensions` for all)  |
| OpenCode v2 | `opencode plugin update om-memory-system` (or `opencode plugin update`) |

While the update installs, OMMS shows one message: `om-memory-system <version>
is installing in the background.` When it ends, the OMMS footer label shows one
of these:

- `omms: ✔ · <version> installed, restart`, with one message that tells you to
  restart the agent. OMMS shows this only after it finds the new version on
  disk. The new copy loads only after you restart Pi or OpenCode.
  OMMS never restarts the agent. OpenCode's background service keeps the old
  copy in memory. For OpenCode, also run `opencode service restart`.
- `omms: ✔ · <version> available`, with one message that names the update
  command. This means the background update failed, or the update command
  ended with success but the new version is not on disk. Run the command
  yourself.

OMMS does not run the update for these installs. The notice shows `<version>
available` and the command to run:

- A local checkout. OMMS does not load from a `node_modules/om-memory-system/`
  folder.
- A pinned version. OpenCode skips an exact pin, so the command in the notice
  does not update it. Install without the version number to receive updates.
  See [Pinning a version](#pinning-a-version).

Set `OMMS_DISABLE_UPDATE_CHECK=1` to turn off both the npm check and the
update. For OpenCode, set it in the environment that starts the background
service, then run `opencode service restart`. A service that is already running
keeps checking npm and updating. The check reads the npm registry. It sends no
session content.
`opencode plugin check` also lists a new OpenCode release.

OpenCode 2.2 and later store each plugin install in a new folder:
`~/.cache/opencode/npm/om-memory-system@latest/<timestamp>/`. Each folder holds
about 900 MB. OpenCode never removes the old folders. When the OpenCode
background service starts, OMMS removes the older OMMS folders in the background.
OMMS keeps these folders:

- The folder that runs now, and every newer folder.
- The folder that `~/.omms/runtime.json` records.
- Any folder without a readable version.

OMMS removes nothing while the running folder is less than 24 hours old. A
folder that OMMS cannot remove stays. Each pass writes one `OpenCode cache
clean-up` record to the log, with counts only. Pi updates its copy in place, so
Pi needs no clean-up.

The web app installs each new release by itself. When its npm check finds one, it installs the release globally with npm and restarts on it; an open page reloads on the new version. You can still update by hand: the **Update** button in the sidebar footer opens a dialog that lists the command for each host, and **Update web app** runs the same install. After a failed automatic install, the web app waits 30 minutes before the next automatic try; the button and `om-memory-system web update` work at any time. `OMMS_DISABLE_UPDATE_CHECK=1` turns the npm check and the automatic install off. A web app inside a Pi or OpenCode session never updates itself. See [Web UI: Update button](../web-ui/web-ui.md#update-button).

[docs/start/updates.md](updates.md) is a one-page summary for every host.

### Claude Code

The marketplace installs from the GitHub `stable` branch, which holds the release commit named by npm `latest`. Only versions approved on npm reach this channel. The channel workflow moves the branch within an hour of approval, or at once after manual dispatch. Claude Code with auto-update on installs the release at its next update check.

To test local plugin edits, run `claude --plugin-dir /absolute/path/to/omms`. Adding the checkout as a local marketplace still installs from GitHub `stable`.

Claude Code updates a marketplace plugin by itself only when that marketplace has auto-update on. Third-party marketplaces, such as `omms`, start with auto-update off.

To turn on auto-update for OMMS:

1. Run `/plugin` in Claude Code.
2. Open **Marketplaces**.
3. Select `omms`.
4. Select **Enable auto-update**.

A running session keeps the old copy. Run `/reload-plugins`, or start a new session.

Claude Code 2.1.295 or later tells you when a newer release exists. The OMMS label in the prompt footer adds a dim `· <version> available`, and one toast names `claude plugin update omms@omms`. The notice compares npm `latest` with the OMMS copy that the hooks run. Set `OMMS_DISABLE_UPDATE_CHECK=1` to turn it off. The plugin needs Claude Code 2.1.295 or later. See [Claude Code adapter: Status line](../hosts/claude-code-adapter.md#status-line).

To update by hand:

```bash
claude plugin update omms@omms
```

The hooks run through the launcher in the plugin. The launcher runs the newest OMMS copy on the machine. When every copy is older than the plugin, it runs `npx --yes om-memory-system@<plugin version>`. A global install is optional. See [One update updates every host](#one-update-updates-every-host).

### Antigravity

`agy` updates Marketplace plugins only. OMMS installs the plugin from the GitHub `stable` branch, so nothing updates it unless OMMS does. The branch holds the release commit named by npm `latest`. Only versions approved on npm reach it.

At session start, the `SessionStart` hook reads the plugin version from `.antigravity-plugin/plugin.json` and compares it with npm `latest`. When the plugin is older, the hook starts this command in the background:

```bash
agy plugin install https://github.com/cmdaltctr/omms/tree/stable
```

The hook waits at most 6 seconds for the version check and never waits for the reinstall. A running conversation keeps the old copy. The new copy loads in the next conversation. OMMS starts at most one update for the same release in 30 minutes. It keeps that time in `~/.omms/antigravity-plugin-update.json`. Set `OMMS_DISABLE_UPDATE_CHECK=1` to turn the check off. To update by hand, run the command above.

The hooks run through the launcher in the plugin. The launcher runs the newest OMMS copy on the machine. A global install is optional. See [Antigravity adapter: Updates](../hosts/antigravity-adapter.md#updates) and [One update updates every host](#one-update-updates-every-host).

### One update updates every host

OMMS keeps one record of the newest copy on the machine: `~/.omms/runtime.json`. OpenCode, Pi, and each `om-memory-system` run write their own copy to the record when that copy is newer. You update one host. Every other part then runs that copy:

- **Login item.** The login item runs `~/.omms/bin/omms-launch.mjs`. The launcher starts the newest valid copy at the next login. When the global install and the recorded copy have the same version, the launcher runs the global install.
- **Running web app.** An OpenCode start, a Pi start, or a Claude Code or Antigravity `SessionStart` replaces a web app that is older than the newest copy. The old web app steps aside and the newest copy starts. You do not sign in again.
- **Terminal command.** An old `om-memory-system` command runs the newest copy with the same arguments, input, and exit code. `om-memory-system --version` prints the version of the copy that runs. Set `OMMS_NO_HANDOFF=1` to turn this off for one command.
- **Claude Code hooks.** The hooks use the launcher in the plugin, as described above.
- **Antigravity hooks.** The hooks use the launcher in the plugin, as described above.

A global install from 4.3 or earlier has no hand-off code and no `web update` command. Update it once with the command below. `npx -p` runs a fresh copy, and its `web update` installs the release globally under the install lock. After that, every update flows through the record:

```bash
npx -p om-memory-system@latest om-memory-system web update
om-memory-system --version
```

A host update does not update the global install. A running standalone web app installs each new release into the global install by itself, as described above. To do it by hand and restart the web app in one step, run:

```bash
om-memory-system web update
```

See [Web app commands](../features/cli.md#web-app-commands).

The **Web app** card on the Settings page shows the running version and the version of the global install. It reads the global version from the install's `package.json`. See [Settings page](../web-ui/web-ui-settings.md).

To go back to an older version, set `OMMS_NO_HANDOFF=1` for one command. For a full rollback, remove the newer copy, then run `om-memory-system web install` from the copy to keep. When you remove the copy that the record names, the next start writes a valid copy to the record.

### When an update leaves the web app down

1. Run `om-memory-system web status`. When `online` is `false`, read the last `Web app update` and `Web login item` lines in `~/.omms/omms.log`.
2. `install-busy` means another update was installing at that moment. Wait a few minutes, then select **Update web app** again or run `om-memory-system web update`.
3. `incomplete-install` means the global install still had a missing or empty dependency folder after one repair. The log names it in `missing`. OMMS kept the current version. Run `npx -p om-memory-system@latest om-memory-system web update`. It checks the global install and repairs it, also when it already has the latest version.
4. `restart-limit` means the login item failed to start 5 times within 10 minutes and stopped. Fix the cause from the earlier lines, then run `om-memory-system web install`. A `no-valid-copy` line names the missing dependency of a broken copy; repair it as in step 3. On Linux, systemd can stop the item first: `systemctl --user status omms-web` then shows `start-limit-hit`, and `web install` clears it.
5. When the launcher prints `no complete OMMS copy found`, every copy on the computer has a missing part. Run the command it prints: `npx -p om-memory-system@latest om-memory-system web update`. Do not run `npm i -g` by hand: it does not take the install lock, so it can run at the same time as a web app's own update. A plain `npx om-memory-system@latest` runs the broken global copy when it already has that version; `-p` takes a fresh copy.

See [Install lock and install check](../features/cli.md#install-lock-and-install-check) and [Login item restart](../features/cli.md#login-item-restart).

### Rolling back to an older version

Versions before `external` and `importPathMaps` existed treat them like this:

- They reject `"external"` as a model value. Change those values back before
  you roll back.
- They ignore `importPathMaps` and saved key files.

### Pinning a version

To stay on one version, install it with the version number:

- Pi: `pi install npm:om-memory-system@3.1.1`
- OpenCode: `opencode plugin add om-memory-system@3.1.1`

OpenCode skips exact versions during `plugin check` and `plugin update`.
OMMS also does not update a pinned install in the background. It can still show
its own newer-release notice. Set `OMMS_DISABLE_UPDATE_CHECK=1` to turn that
notice off. To receive updates again, install without the number.

OMMS treats these Pi installs as pinned: a `packages` entry of
`npm:om-memory-system@<version>`, or a Pi settings file that OMMS cannot read.

### Trying unreleased changes (`next`)

Every merge to `main` is published as a prerelease under the npm `next` tag,
for example `3.2.0-next.8`. It has not been through the release checks. Use it
only to try a change early.

- In Pi, install it with `pi install npm:om-memory-system@next`. Pi then
  reports each newer `next` build, and `pi update` installs it.
- We have not checked whether OpenCode's `opencode plugin check` reports newer
  `next` builds.
- To return to full releases, install without `@next`.

Release notes for every version are in [CHANGELOG.md](../../CHANGELOG.md) and on
the [GitHub Releases](https://github.com/cmdaltctr/omms/releases) page.

Upgrading from an `opencode-mem` install? The store moves to `~/.omms/data`
automatically on first start, after a verified backup. See
[Migrating from opencode-mem](omms-migration.md).

## Automatic memory deletion is off until you turn it on

After this update, OMMS does not delete memories by age on any host until you turn deletion on. This is true even when your config file says `"autoCleanupEnabled": true`. Older versions wrote that line into the config template, so most files have it. OMMS now ignores that key and does not change your file.

Nothing is lost: OMMS keeps every memory. Before the update, only OpenCode deleted old memories. Pi and Claude Code never did.

To delete old memories automatically again:

1. Open the Settings page.
2. On the **Memory cleanup** card, set the number of days.
3. Turn on the switch.
4. Select **Save**. The page shows how many memories the next daily check deletes.
5. Confirm.

The page writes `"autoDeleteOldMemories": true` to the global file. You can also add that line yourself. Deletion then runs once a day on OpenCode, Pi, Claude Code and Antigravity. See [Configuration: Memory cleanup](configuration.md#memory-cleanup).

- If your file already sets `autoCleanupRetentionDays`, that number of days still applies. The card shows it.
- On Claude Code and Antigravity, deletion runs only while the OMMS web app runs. The web app does the daily check.
- A host that still runs the old version follows the old switch until you restart it. Restart OpenCode and Pi after the update. For OpenCode, also run `opencode service restart`, because the background service keeps the old copy loaded.

The **Cleanup** button on the memory list works as before.

OMMS also no longer reads `maxProfileItems`, `userProfileDisplayPreferences`, `userProfileDisplayPatterns` and `userProfileDisplayWorkflows`. An old file that sets them loads with no error.

## Embedding key no longer falls back to `OPENAI_API_KEY`

Before this release, an `embeddingApiUrl` without an `embeddingApiKey` used the `OPENAI_API_KEY` environment variable. Now OMMS sends no key unless you set one, so a local server never receives your OpenAI key.

If your embedding server needs that key:

1. Open `~/.config/omms/omms.jsonc`.
2. Add `"embeddingApiKey": "env://OPENAI_API_KEY"`.
3. Restart the web app and open sessions.

## API tokens replace `webServerApiToken`

This is a breaking change in the major release that adds the **Keys and access** card. It affects you only when `omms.jsonc` sets `webServerApiToken`, for example for a web app on `0.0.0.0`.

What happens at the first web app start after the upgrade:

- OMMS imports the value of `webServerApiToken` once into the API token table, as the token `from config file`. It has no expiry.
- OMMS does not change `omms.jsonc`.
- From then on, OMMS does not read `webServerApiToken`. A later change to the key has no effect.
- Scripts that send the old value keep working, because the imported token has the same value.
- The **Keys and access** card shows a warning while the config still sets the key.

What to do:

1. Open the Settings page on the computer that runs OMMS.
2. In **Keys and access**, create a new API token for each script or computer.
3. Update each script to send its new token.
4. Revoke the `from config file` token.
5. Remove `webServerApiToken` from `omms.jsonc`.

A web app on a non-loopback host now starts only when an unexpired API token exists or a browser password is set. If you revoke the last token and set no password, the web app refuses to start.

`om-memory-system web status` and `web install` now use the local token file (`~/.omms/.auth-token`), not `webServerApiToken`.

To roll back, install the previous version. It reads `webServerApiToken` again, because the import left the key in the config file. Tokens that you created in the table do not work in the previous version.

## Upgrading from legacy SQLite shards

A shard is one memory database file. On the first start after an upgrade, OMMS
converts old shards to the native Turso/libSQL vector format:

- Each shard is backed up as `<shard>.db.legacy.bak` before it is rewritten.
- Progress for each shard is kept in `<shard>.db.turso-migrate.json`.
- OMMS writes the global marker `.turso-migrated` only after every shard
  passes its checks.
- Do not run several OpenCode instances on the same `storagePath` during this
  step. A lock file, `.turso-migrate.lock`, stops two migrations at once.
- Manual dimension migrations use `.turso-operation.lock`. Other plugin
  processes refuse new memory writes until the migration finishes.

If the migration stops part way, the next start continues from the backup.

A shard can become incompatible, for example after you change
`embeddingDimensions`. OMMS then blocks writes and leaves the original
database untouched. To fix it:

1. Open the web UI.
2. Run the re-embed migration. It builds and checks a replacement shard.
3. OMMS swaps the replacement into place.

The previous shard stays available as
`<shard>.db.pre-reembed-<pid>-<timestamp>.bak`.
