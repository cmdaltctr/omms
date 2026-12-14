# omms CLI

The npm package ships one terminal command, `om-memory-system`. Use it to import past OpenCode, Pi, Claude Code, and Antigravity history, run the web app, and manage the web app's login item. It also runs the Claude Code and Antigravity hooks and manual memory operations. You do not need an agent session open.

## Command reference

| Command                                                 | What it does                                                                                                                  |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `npx om-memory-system@latest setup [flags]`             | Install OMMS into every host found on this computer. See [setup](#setup).                                                     |
| `npx om-memory-system@latest doctor [flags]`            | Check Node, each host and the web app, with a fix for each problem. See [doctor](#doctor).                                    |
| `om-memory-system import-opencode-history [flags]`      | Import OpenCode history with the external API.                                                                                |
| `om-memory-system import-pi-history [flags]`            | Import Pi history with the external API.                                                                                      |
| `om-memory-system import-claude-history [flags]`        | Import Claude Code history with the external API.                                                                             |
| `om-memory-system import-antigravity-history [flags]`   | Import Antigravity history with the external API.                                                                             |
| `om-memory-system web`                                  | Start the web app in the foreground.                                                                                          |
| `om-memory-system web install`                          | Set `webServerAutoStart` to `true` and install the login item.                                                                |
| `om-memory-system web uninstall`                        | Set `webServerAutoStart` to `false` and remove the login item.                                                                |
| `om-memory-system web status`                           | Print the setting, the login item state, the URL, and whether the web app is up.                                              |
| `om-memory-system web update`                           | Update the global install to npm `latest`, then replace the web app with a fresh one.                                         |
| `om-memory-system --version`, `-v`                      | Print the installed version and exit with code `0`.                                                                           |
| `om-memory-system --help`, `-h`, or no arguments        | Print the command list.                                                                                                       |
| `om-memory-system <import command> --help`              | Print the flags for that import command.                                                                                      |
| `om-memory-system memory <mode> [options]`              | Run one memory operation and print JSON. See [The memory command](#the-memory-command).                                       |
| `om-memory-system space <action> [name]`                | List, create, switch or archive memory spaces, transfer, export, import and link. See [Memory spaces](#memory-spaces).        |
| `om-memory-system claude-hook <event>`                  | Run a Claude Code hook. The Claude Code plugin calls it. See [Claude Code hook command](#claude-code-hook-command).           |
| `om-memory-system antigravity-hook <event>`             | Run an Antigravity hook. The Antigravity plugin calls it. See [Antigravity hook command](#antigravity-hook-command).          |
| `om-memory-system antigravity-statusline`               | Print one status line for the Antigravity CLI panel. See [Antigravity status-line command](#antigravity-status-line-command). |
| `om-memory-system profile-catch-up [flags]`             | Analyse every prompt that waits for profile learning. See [Profile catch-up](#profile-catch-up).                              |
| `om-memory-system profile-normalise-categories [flags]` | Preview or confirm category renames. See [Normalise profile categories](#normalise-profile-categories).                       |
| `om-memory-system skills <mode> [flags]`                | List skills, review proposals, archive or lock skills, record or delete turns. See [Skill turns](#skill-turns).               |
| `om-memory-system preferences [--json]`                 | Print the active memory space's learned user preferences (read-only). See [User preferences](#user-preferences).              |

Slash commands inside a session:

| Host     | Command                                   | What it does                                                                                                                       |
| -------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| OpenCode | `/memory-import-opencode-history [flags]` | Import OpenCode history with the session's model.                                                                                  |
| Pi       | `/memory-import-pi-history [flags]`       | Import Pi history with the session's model.                                                                                        |
| OpenCode | `/omms-recall`                            | Unfold or fold the recall rows in the terminal TUI. See [OpenCode adapter: Recall rows](../hosts/opencode-adapter.md#recall-rows). |
| Pi       | `/omms-recall`                            | Unfold or fold the recall rows above the editor. See [Pi adapter: Recall rows](../hosts/pi-adapter.md#recall-rows).                |

- Both import slash commands take the [import flags](#import-options), except `--provider`, `--api-url`, and `--api-key-env`.
- `--help` on a slash command shows its flags.
- Claude Code and Antigravity have no import slash command. Use `import-claude-history`, `import-antigravity-history` or the Settings page.
- You can also run imports, backfills, and directory maps from the web Settings page. See [Web UI settings](../web-ui/web-ui-settings.md).

## setup

`npx om-memory-system@latest setup` installs OMMS into OpenCode, Pi, Claude Code and Antigravity. It needs no global install. It works as `om-memory-system setup` too.

```bash
npx om-memory-system@latest setup
npx om-memory-system@latest setup --dry-run
npx om-memory-system@latest setup --yes
```

What it does, in order:

1. It looks for each host on your `PATH` and in the host's usual install folder. For each host found, it reads the host's own configuration or asks the host's own command whether OMMS is registered.
2. It prints a plan before it changes anything. The plan lists each host found with its version, the commands it will run and the files it will change. It also lists each host that is already set up, each host that was not found, and the [first-run notice](../start/configuration.md#first-run-notice) text. It warns when a host is older than the minimum version (OpenCode 2.0.22, Claude Code 2.1.295, Pi 0.86.1, Antigravity 1.3.2). It still installs in that case. When OMMS is listed in a host but not set up correctly, the plan adds a `Note:` line with the reason.
3. It asks one question: `Set up OMMS in these hosts? [y/N]`. The default answer is no. Any answer other than yes changes nothing and exits 0.
4. It runs the install through each host's own command and prints one result line and the next step for each host.

| Host        | Install commands                                                                                                                                              | Next step                                                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenCode    | `opencode plugin add om-memory-system`, then the `cli.json` entry when that file exists                                                                       | Restart OpenCode and run `opencode service restart`.                                                                                                  |
| Pi          | `pi install npm:om-memory-system`                                                                                                                             | Restart Pi.                                                                                                                                           |
| Claude Code | `claude plugin marketplace add https://github.com/cmdaltctr/omms.git` (skipped when the `omms` marketplace is listed), then `claude plugin install omms@omms` | Start a new session. When capture is not ready, set the external API: the step links the **External API** card on the Settings page.                  |
| Antigravity | `agy plugin install https://github.com/cmdaltctr/omms/tree/stable`                                                                                            | Start a new Antigravity conversation. When capture is not ready, set the external API: the step links the **External API** card on the Settings page. |

Flags:

| Flag           | Effect                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------- |
| `--yes`, `-y`  | Skip the question and install into each host found.                                                     |
| `--dry-run`    | Print the plan and the command that applies it, run no host command, change no host file and exit 0.    |
| `--help`, `-h` | Print the usage text and exit 0. An unknown option prints the usage text to standard error and exits 1. |

Exit codes:

| Code | Meaning                                                                                                                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Every host found is set up or was already set up, you answered no, or you used `--dry-run`.                                                                                                                   |
| `1`  | A host step failed, no host was found, or standard input is not a terminal and `--yes` was not given. In the last case, `setup` prints the plan and a hint to run it again with `--yes`, and changes nothing. |

Notes:

- `setup` is safe to run twice. A host that already has OMMS gets no install command and no file change. When every host found is already set up, it says so, asks nothing and exits 0.
- A host whose command fails does not stop the others. `setup` prints the error in plain words with the command to run by hand.
- When no host is found, `setup` changes nothing, prints where to get each host and exits 1.
- A failed step prints `✗ <host>: "<command>" failed: <first line of the error>` and `Run it by hand: <command>`. A host that worked prints `✓ <host>: set up.` and a `Next:` line. A host that was already set up prints `✓ <host>: already set up.` and no restart step, because nothing changed there. Claude Code and Antigravity still get the **External API** link while capture is not ready.
- The only host file that `setup` writes is the OpenCode `cli.json`. It adds the entry to an existing file and never creates the file. It reads the file again just before it writes, so a change made while `setup` ran is kept. When `cli.json` is a symbolic link, `setup` writes to the file the link points to, so the link stays a link. The file keeps its permissions. See [OpenCode adapter: What `setup` does to `cli.json`](../hosts/opencode-adapter.md#what-setup-does-to-clijson).
- It never writes OpenCode's database or Pi session files.
- For Antigravity, `setup` writes no Antigravity file. It runs `agy plugin list --json` to find out whether OMMS is set up, and `agy plugin install` to install it. A plugin counts as set up when its folder holds `.antigravity-plugin/plugin.json`. An `omms` plugin that `agy plugin import claude` brought in has no such file. `setup` installs the Antigravity plugin over it.

## doctor

`npx om-memory-system@latest doctor` checks the setup and prints one row for each check. It changes no host file and no OMMS setting. It works as `om-memory-system doctor` too.

Like every `om-memory-system` command, `doctor` and `setup` record their own copy in `~/.omms/runtime.json` and refresh the launcher `~/.omms/bin/omms-launch.mjs` (see [Hand-off to the newest copy](#hand-off-to-the-newest-copy)). On a computer with no OMMS config, they also create the config template `~/.config/omms/omms.jsonc`.

```bash
npx om-memory-system@latest doctor
npx om-memory-system@latest doctor --json
npx om-memory-system@latest doctor --skip-model-test
```

Each row has a status (`PASS`, `WARN`, `FAIL` or `SKIPPED`), the check and the reason in plain words. A row that is not `PASS` has a `Fix:` line below it. The checks are:

- **Node.js**: fails when the version is older than 22.14.
- **For each host found**: a version row against the host's minimum (OpenCode 2.0.22, Claude Code 2.1.295, Pi 0.86.1, Antigravity 1.3.2), which fails when older and warns when the version cannot be read. A plugin row fails when OMMS is not set up in the host, with `npx om-memory-system@latest setup` as the fix. For Antigravity, the row gives its own reason and fix when `agy plugin list --json` fails, or when the `omms` plugin has no `.antigravity-plugin/plugin.json`. For OpenCode, an `OpenCode auto-update` row warns when `cli.json` is missing, cannot be read, or lacks the entry that `opencode plugin update` needs. A host that is not found has no row.
- **Web app**: passes when the OMMS web app answers on the configured port, and names the port. It fails when another program answers there, and the fix says to stop that program or set `webServerPort` to a free port. It warns when nothing answers, and the fix is `npx om-memory-system@latest web`.
- **The Settings page health checks**: every row of the **Health** section on the Settings page, for example `Config files`, `Memory store`, `Embedding`, `Web binding` and the model rows. `doctor` reads them from the running web app with the local token and leaves out the rows of a host that is not found. When no OMMS web app answers, `doctor` prints `Embedding` and the model row of each host found (`OpenCode model`, `Pi model`, `Claude Code model`, `Antigravity model`) as `SKIPPED`, with the fix to start the web app. When the web app answers but cannot return its checks (it takes too long, or it refuses the request), the same rows are `SKIPPED` with that reason in plain words. The fix then says to select **Run checks** in **Health** on the Settings page, or to run `doctor` again with `--skip-model-test`. When the web app has a browser password (`webServerAuthPassword`), `doctor` sends it the same way the Claude Code and Antigravity hooks do. `doctor` never prints the password.
- **Model tests the web app cannot run**: when Pi or OpenCode uses its own session model (the default), the web app cannot test that model. `doctor` prints `Pi model test` or `OpenCode model test` as `SKIPPED`, says that only a session in that host can test it, and gives no fix. The Settings page still shows these rows as warnings.

Flags:

| Flag                | Effect                                                                                                                                                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--json`            | Print one JSON array of `{ check, status, reason, fix, host }` objects and nothing else on standard output. `status` is lower case. Warnings go to standard error.                                                                                     |
| `--skip-model-test` | Ask the web app not to test the models. Without it, the web app sends a short test prompt to each configured model, and `doctor` prints a `Model test:` note to say so (to standard error with `--json`). The note appears only when a model test ran. |
| `--help`, `-h`      | Print the usage text and exit 0. An unknown option prints the usage text to standard error and exits 1.                                                                                                                                                |

Exit codes: `0` when no row fails, `1` when any row fails. A `WARN` or `SKIPPED` row does not change the exit code. No row and no error message contains an API key.

## Global install (optional)

`npx om-memory-system` works without an install. A global install is optional. It gives you the command on your `PATH` without `npx`.

```bash
npm i -g om-memory-system      # or: bun add -g om-memory-system
om-memory-system --version
```

You do not need to keep the global install up to date. See [Hand-off to the newest copy](#hand-off-to-the-newest-copy). To update it, run `om-memory-system web update`. It takes the install lock, so it never runs at the same time as a web app's own update. See [Install lock and install check](#install-lock-and-install-check). The Settings page shows the running version next to the version of the global install.

## Hand-off to the newest copy

OMMS keeps a record of the newest copy on the machine in `~/.omms/runtime.json`. Each OpenCode start, each Pi start, and each run of `om-memory-system` write their own copy to the record when it is newer.

When the record names a valid copy that is newer than the running command, the command runs that copy. The copy gets the same arguments, input, and exit code. `om-memory-system --version` prints the version of the copy that runs.

- A global install from 4.3 or earlier has no hand-off code. Update it once.
- Set `OMMS_NO_HANDOFF=1` to run the code of the command you typed, for one command.
- A copy that is not valid is ignored. A copy is valid when its `package.json` names `om-memory-system`, its version can be compared, it has `dist/cli/index.js`, and its dependencies are complete. Complete means that each dependency in its `package.json` has a folder with a `package.json`, and that no package folder in its own `node_modules` is empty. Optional dependencies are not checked.
- When the newest copy is not valid, the launcher runs the next valid copy. When no copy is valid, it prints one line that names the missing part, for example `omms-launch: no complete OMMS copy found (missing js-base64). Run: npx -p om-memory-system@latest om-memory-system web update`, and exits with code `1`. Under the login item stderr goes nowhere, so the launcher also writes `no-valid-copy` and the missing dependency to `~/.omms/omms.log`.
- A failure to read or write the record never stops the command.

See [Updating and upgrading](../start/upgrading.md#one-update-updates-every-host).

## Which model an import uses

The terminal import commands and the slash commands run the same importer with the same options. Only the model differs.

| Where you run it | Model used                                                                                                      | API key needed |
| ---------------- | --------------------------------------------------------------------------------------------------------------- | -------------- |
| Slash command    | This session's model, or `--model provider/id` from the host's signed-in models                                 | No             |
| Terminal         | The saved external API (`memoryProvider`, `memoryModel`, `memoryApiUrl`, `memoryApiKey`), or flags for this run | Yes            |
| Settings page    | See [Web UI settings](../web-ui/web-ui-settings.md)                                                             | Depends        |

- Use the slash command when you can. It uses the model you are already signed in to.
- Use the terminal for scripts, or when no session is open.
- An import never saves its model choice to the configuration.

## Requirements

- Node.js 22.14 or later. The OpenCode reader uses `node:sqlite`.
- `import-pi-history` loads sessions through `@earendil-works/pi-coding-agent`. This is a peer dependency that npm installs with the package. When OMMS cannot load it from its own folder, for example in the login web app, it uses the copy in Pi's install: first `~/.pi/agent/install/releases/<current version>`, then the package behind each `pi` command on `PATH`, then the global `node_modules` of the running Node.
- `import-claude-history` reads Claude Code transcripts directly. It needs no Claude Code package.
- `import-antigravity-history` reads Antigravity transcripts directly. It needs no Antigravity package.
- The same omms configuration and store as the plugins. The CLI reads the global config and the project config of the directory you run it from.

## Quick start

1. Go to your project folder.
2. Preview first. A dry run makes no model calls and writes no store files.

   ```bash
   cd ~/code/my-project
   npx om-memory-system import-opencode-history --dry-run
   npx om-memory-system import-pi-history --dry-run
   ```

3. Import with the saved external model.

   ```bash
   npx om-memory-system import-opencode-history
   ```

To use a different external model for one run, pass its settings. Keep the key in an environment variable, never on the command line:

```bash
export OMMS_IMPORT_KEY='your-key'
npx om-memory-system import-pi-history --scope all-projects \
  --provider openai-chat --model 'your-smaller-model-id' \
  --api-url 'https://your-provider.example/v1' --api-key-env OMMS_IMPORT_KEY
```

Before a real import starts, the CLI prints `Import model: provider/model`.

## Import options

| Flag                               | Effect                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--dry-run`                        | Preview counts. No model calls and no writes.                                                                                                                                                                                                                                                                                     |
| `--provider <type>`                | Terminal only. External provider type: `openai-chat`, `openai-responses`, `anthropic`, `minimax`, `google-gemini`, or `orcarouter`. Default: saved `memoryProvider`.                                                                                                                                                              |
| `--model <id>`                     | Terminal: external model id. Default: saved `memoryModel`. Slash command: `provider/id` of a signed-in model. Default: the session's model.                                                                                                                                                                                       |
| `--api-url <url>`                  | Terminal only. Endpoint. Required when `--provider` differs from the saved provider, except for `orcarouter`.                                                                                                                                                                                                                     |
| `--api-key-env <name>`             | Terminal only. Read the API key from this environment variable. Default: saved `memoryApiKey`.                                                                                                                                                                                                                                    |
| `--scope <scope>`                  | `current-project` (default) or `all-projects`.                                                                                                                                                                                                                                                                                    |
| `--project <dir>`                  | Project for `current-project` scope. Default: the working directory. Cannot be used with `--scope all-projects`.                                                                                                                                                                                                                  |
| `--session <id>`                   | Import one session. Pi and Claude Code also accept the session file path. Antigravity takes a conversation ID or a transcript file path.                                                                                                                                                                                          |
| `--since <date>`, `--until <date>` | Inclusive date range. A bare date in `--until` covers that whole day. `--since` must be before `--until`.                                                                                                                                                                                                                         |
| `--max-sessions <n>`               | Read at most this many sessions, oldest first. Must be a positive whole number.                                                                                                                                                                                                                                                   |
| `--map <old>=<new>`                | Map a recorded directory to another one for this run. Adds to the saved `importPathMaps` and wins for the same `<old>`. Repeat as needed.                                                                                                                                                                                         |
| `--db <path>`                      | OpenCode only. The database. Default: `~/.local/share/opencode/opencode.db`.                                                                                                                                                                                                                                                      |
| `--root <path>`                    | Pi, Claude Code and Antigravity only. Pi: a session folder or one `.jsonl` session file. Default: `~/.pi/agent/sessions`. Claude Code: a transcripts folder, one project folder, or one `.jsonl` transcript. Default: `~/.claude/projects`. Antigravity: the Gemini folder that holds the app data folders. Default: `~/.gemini`. |
| `--skip-memories`                  | Save no memories.                                                                                                                                                                                                                                                                                                                 |
| `--skip-profile`                   | Record no profile prompts.                                                                                                                                                                                                                                                                                                        |
| `--skip-skills`                    | Record no skill turns. An import records skill turns only while `skillLearning` is on. See [Skill turns](#skill-turns).                                                                                                                                                                                                           |
| `--profile-batch <n>`              | Prompts per profile analysis batch. Default: 50. Must be a positive whole number.                                                                                                                                                                                                                                                 |
| `--force`                          | Reprocess memory work units and profile prompts that already finished. Use `--force --skip-memories` to rebuild the profile only.                                                                                                                                                                                                 |
| `--help`, `-h`                     | Show help for the command.                                                                                                                                                                                                                                                                                                        |

- A value may follow its flag or use `--flag=value`.
- Dates accept ISO 8601 or epoch milliseconds.
- Inside a session, `--provider`, `--api-url`, and `--api-key-env` are rejected.
- An unknown flag, `--db` on Pi, Claude Code or Antigravity, or `--root` on OpenCode, is an error.
- `import-claude-history` always uses the external API or the `--provider`, `--api-url`, and `--api-key-env` flags. Claude Code has no session model.
- `import-antigravity-history` always uses the external API or the same flags. Antigravity has no session model. See [Antigravity history import](../import/antigravity-history-import.md).
- `--skip-memories --skip-profile` with `skillLearning` on records skill turns only. This run makes no model call and needs no model settings. It also records sessions whose project folder no longer exists, under the recorded folder path.

## Output and exit codes

The CLI prints the same report as the slash commands:

```text
OpenCode history import (dry-run)
  sessions: 426/452 loaded, 0 filtered out, 545 child sessions folded
  memory units: 2422 pending, 0 already done, 0 imported, 0 skipped, 0 failed
  project /Users/me/code/my-project: 12 sessions, 80 units
  unresolved /Users/me/old-worktree: 3 sessions, 9 units (use --map)
  profile prompts: 2422 pending, 0 recorded, 0 already done; 0 batches, 0 remaining
```

While `skillLearning` is on, the report also has a `skill turns` line. A dry run shows `skill turns: 2422 pending, 0 already recorded`. A real run shows `skill turns: 2422 recorded, 0 already present`.

| Exit code | Meaning                                                                                                                       |
| --------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `0`       | Finished, help shown, or version shown. `claude-hook`, `antigravity-hook`, and `antigravity-statusline` always exit with `0`. |
| `1`       | Bad options, missing model settings, a failed work unit, a failed profile batch, or a failed web command.                     |

Error messages never contain the API key. The key from `--api-key-env` and the saved `memoryApiKey` are replaced with `[redacted]`.

## Web app commands

`om-memory-system web` runs the web app in the foreground, without Pi or OpenCode.

- It needs `webServerEnabled: true`, and the configured port must be free.
- Press Ctrl+C to stop it.
- If another OMMS web app already owns the port, OMMS leaves that owner running.
- Stop and Restart in the page's [power button](../web-ui/web-ui.md#power-button) also work on it. A Restart of a web app you started by hand starts a detached copy, so the terminal no longer shows its output.
- To start the web app again after a Stop, run this command, start OpenCode or Pi, send a prompt in Claude Code, start an Antigravity conversation, or run `om-memory-system web install`.

`om-memory-system web install` sets `webServerAutoStart` to `true` in the global config and registers the login item.

- It needs `webServerEnabled: true`, an installed Node or Bun runtime, and an OMMS copy that has a launcher.
- The item runs the launcher at `~/.omms/bin/omms-launch.mjs` with `web --login-item`. The launcher starts the newest valid copy at each login, so an update does not change the item. `web install` places the launcher first.
- It prints the web app URL from `webServerHost` and `webServerPort`, for example `http://127.0.0.1:4747`.
- For a Homebrew runtime, the item stores the stable link, for example `/opt/homebrew/bin/node`. It does not store the versioned `Cellar` path, so a Homebrew upgrade does not break the item.
- It exits with code `1` if the item is not installed.
- On macOS and Linux the item restarts a web app that crashed. See [Login item restart](#login-item-restart).
- Before it starts the login item, it reads the version of any OMMS web app on the configured port:
  - An older web app receives a step-aside request. A standalone web app exits. An older web app inside an OpenCode session stops serving and the session keeps running. `web install` waits up to 10 seconds for the port, starts the login item, and prints `OMMS web app: <url> (version <version>)`.
  - An older web app from OMMS 3.5.0 or earlier has no step-aside route. `web install` prints the version and how to stop it. Stop that web app, then run `web install` again.
  - A web app of the same version keeps running. `web install` prints its version.
  - A newer web app keeps running. `web install` tells you to update the global command with `om-memory-system web update`.
- An OpenCode start, a Pi start, and a Claude Code or Antigravity `SessionStart` do the same step-aside for a web app that is older than the newest recorded copy. You do not run `web install` after an update.

### Login item restart

On macOS and Linux the service manager restarts the web app when it exits with an error or a signal kills it. It waits 30 seconds between starts. The macOS item sets `KeepAlive` to `SuccessfulExit` `false` and `ThrottleInterval` to `30`. The Linux unit sets `Restart=on-failure` and `RestartSec=30`, and `StartLimitIntervalSec=600` and `StartLimitBurst=6` under `[Unit]`.

- Stop, a hand-over to a newer web app, a retire request from `web update`, and the restart after an update exit with code `0`. The service manager does not restart them.
- The launcher counts failed starts in `~/.omms/web-starts.json`. A failed start is an exit with a code other than `0`, or no valid copy. After 5 failed starts within 10 minutes, the launcher writes `restart-limit` to `~/.omms/omms.log` and exits with code `0`. The item then stays down until the next login or the next `om-memory-system web install`.
- The launcher counts only starts it runs. When the launcher itself cannot run, for example because the Node.js of the item was removed, only the service manager can stop the restarts:
  - On Linux, systemd stops the unit after 6 starts within 10 minutes, one more than the launcher's limit, so the launcher writes `restart-limit` first. systemd's limit stops a launcher that cannot run at all; `systemctl --user status omms-web` then shows `start-limit-hit`. Restart, an update restart, and `web install` clear the systemd count first, so a start you ask for never uses it up.
  - On macOS, launchd has no start limit. `ThrottleInterval` only spaces the starts 30 seconds apart. The item tries again every 30 seconds until the next login, `om-memory-system web install`, or `om-memory-system web uninstall`.
- `web install` deletes the count.
- An item from an earlier version gets the restart rule at the next OpenCode or Pi start. On Linux the running service gets it at once. On macOS it applies from the next login, or at once after `om-memory-system web install`. The host start does not start a second web app.
- The Windows startup item has no supervisor, so it has no restart rule. Windows gets the install lock and the install check.

`om-memory-system web uninstall` sets `webServerAutoStart` to `false` and removes only OMMS's own item.

`om-memory-system web status` prints JSON with the setting, the item state, the web app URL, and whether a web app answers. It changes nothing.

`om-memory-system web update` brings the global install to npm `latest` and replaces the running web app.

1. It reads npm `latest`. When the global install is missing or older, it runs `npm install -g om-memory-system@<latest>` with the npm beside the Node.js that runs the command. When the global install is already on `latest`, it runs the install check, and runs npm only to repair a missing dependency. The install runs under the install lock and gets the install check. See [Install lock and install check](#install-lock-and-install-check).
2. It stops every standalone OMMS web app: the web app on the port steps aside, and web apps that wait for the port exit. A web app inside an OpenCode session stops serving, and the session keeps running.
3. It starts one fresh web app through the login item, or through the launcher when no login item is installed. The launcher runs the newest copy on the machine.
4. It waits up to 15 seconds and prints `OMMS web app: <url> (version <version>)`.

- It works when no web app runs.
- When npm fails, times out after 5 minutes, or leaves another version, it prints a code (`permission`, `network`, `npm-exit`, `timeout`, `version-mismatch`), keeps the web app running, and exits with code `1`.
- When another update holds the install lock, it prints `install-busy`, runs no npm, and exits with code `1`. Wait a few minutes, then run it again.
- When the install stays incomplete after the repair, it prints `incomplete-install` and the missing dependency, keeps the web app running, and exits with code `1`.
- When the global install is so damaged that `om-memory-system` cannot start, run `npx -p om-memory-system@latest om-memory-system web update`. `-p` makes npx take a fresh copy into its cache. A plain `npx om-memory-system@latest` runs the global copy when it already has that version, broken or not.
- When npm cannot be reached, it says so and still replaces the web app.
- A web app from OMMS 4.10.0 or earlier of the same version cannot be replaced from the terminal. The command names it and says how to stop it.
- When a host start or another `web update` holds a fresh start lock, it changes nothing, says so, and exits with code `1`. Run it again after a few seconds.
- It needs `webServerEnabled: true`.

### Install lock and install check

Only one `npm install -g om-memory-system` runs at a time on a computer. Before npm runs, the web app (the **Update** button or the automatic install) and `web update` take the lock file `~/.omms/global-install.lock`.

1. When another live process holds a lock that is less than 6 minutes old, the caller does not run npm. It reports `install-busy`. An automatic install tries again at its next check, 10 minutes later.
2. The lock names the caller and, while npm runs, npm. It stays live while either process runs. A lock whose processes have both stopped, or that is older than 6 minutes, is taken over. The npm timeout is 5 minutes, so a running install never loses its lock.
3. A web app that must exit during its own install (Stop, a hand-over, a step-aside, a retire request) waits until npm ends, at most 6 minutes. Under a login item the service manager stops every process of the item when the web app exits, so an early exit would stop npm mid-write.
4. With the lock, the caller reads the global version again. When another caller has already installed the release and the install is complete, it skips npm.
5. After npm exits with `0` and the global install reports the new release, the caller runs the install check. See the valid-copy rule in [Hand-off to the newest copy](#hand-off-to-the-newest-copy).
6. When the check finds a missing dependency, the caller runs the same install once more. When the install is still incomplete, the caller reports `incomplete-install` and does not restart. The web app keeps serving its current version.
7. The caller removes the lock after every outcome.

The log holds only codes, versions, and the name of the missing dependency. It never holds npm output or a path.

`web status`, `web install`, and `web update` talk to the web app on this computer with the local token file (`~/.omms/.auth-token`). They do not read `webServerApiToken`.

Any other argument after `web` prints the usage and exits with code `1`.

Supported platforms are macOS, Linux with systemd user services, and Windows. On other platforms, or without a runtime, run `om-memory-system web` yourself.

The login item starts the standalone web app after sign-in. It uses the same data and settings as the hosts. See [Web UI](../web-ui/web-ui.md) for port ownership and authentication.

## Profile catch-up

`om-memory-system profile-catch-up` analyses every prompt that waits for profile learning. It does the same run as the **Catch up profile** button on the Settings page. See [Settings page: Profile learning](../web-ui/web-ui-settings.md#profile-learning).

```bash
om-memory-system profile-catch-up            # print the counts, make no model calls
om-memory-system profile-catch-up --yes      # start the run
om-memory-system profile-catch-up --dry-run  # print the counts only
```

Without `--yes`, the command prints the waiting prompts and the model calls, then exits:

```text
Waiting prompts: 2902
Model calls: 59 (batches of 50)
Run again with --yes to start.
```

| Flag                   | Effect                                              |
| ---------------------- | --------------------------------------------------- |
| `--yes`                | Start the run.                                      |
| `--dry-run`            | Print the counts only.                              |
| `--provider <type>`    | Provider type. Default: the saved `memoryProvider`. |
| `--model <id>`         | Model id. Default: the saved `memoryModel`.         |
| `--api-url <url>`      | API URL. Default: the saved `memoryApiUrl`.         |
| `--api-key-env <NAME>` | Read the API key from this environment variable.    |
| `--help`               | Print the flags.                                    |

- The model flags choose another model for this run only. The command does not save them.
- The run sends 50 prompts in each model call, oldest first. It prints the batches done and the prompts that still wait after each batch.
- The newest catch-up run takes over. If a run already works on the Settings page or in another terminal, this run waits until that run finishes its current batch, then continues. The older run stops and says that a newer run took over. No batch is sent twice.
- If this run is taken over, it prints `Stopped: a newer catch-up run took over.` and exits with code 0.
- A failed batch stops the run. The command prints the reason code, for example `Stopped: timeout`, and exits with code `1`. Finished batches stay learned. Run the command again to continue.
- A run needs a user email. OMMS reads it from git or from `userEmailOverride`.
- Error messages never contain the API key.

## Skill turns

While `skillLearning` is on, every history import also records each turn it reads into `skills.db`. This includes turns that the memory import ledger marks as handled and turns that live capture saved. The memory ledger does not change for these turns. A turn is recorded once: a second import adds no copy.

Use `--skip-skills` on an import to record no skill turns.

### Record past turns

`om-memory-system skills record-past` records past turns from every set-up host in one run. It reads Pi, OpenCode, Claude Code and Antigravity history from the default folders, for all projects, with no date limit. It makes no model call. It runs the same grouped import as **Record past turns** on the web page, so the Memory page shows its progress.

```bash
om-memory-system skills record-past            # print the counts, record nothing
om-memory-system skills record-past --yes      # start the run
om-memory-system skills record-past --dry-run  # print the counts only
```

```text
Pi: 2 recorded, 0 already present
Claude Code: 3 recorded, 0 already present
```

- A host is set up when its default history folder or database exists. Pi also needs its session reader.
- Sessions whose project folder no longer exists are recorded too, under the recorded folder path. A memory import still skips them until you map the folder.
- The run is safe to repeat. A second run with no new history reports every turn as already present.
- The command stops with exit code `1` when `skillLearning` is off, or when no host history exists.
- Progress goes to stderr. The counts go to stdout.

### Delete recorded turns

`om-memory-system skills delete-turns --yes` deletes every recorded turn, with its tool calls and skill uses. It then compacts `skills.db`, so the deleted text does not stay in the file. Proposals and saved skill versions stay. Without `--yes`, the command prints the number of recorded turns and deletes nothing.

```bash
om-memory-system skills delete-turns          # print the count
om-memory-system skills delete-turns --yes    # delete every recorded turn
```

### Skills and proposals

These modes run the same operations as the `skills` tool on Pi, OpenCode and Claude Code. They read the store and the watched skill folders for the current folder's project. `--directory <path>` chooses another project.

| Mode               | Flags                                                                                                                                            | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `list`             | `--order <uses\|attention>`                                                                                                                      | List the skills, ranked by use in the last 30 days, or by attention with `--order attention`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `ideas`            |                                                                                                                                                  | Find up to three new skill ideas in the recorded turns.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `draft`            | `--skill <name or path>`                                                                                                                         | Draft an improvement for a skill as a pending proposal.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `draft`            | `--idea-name <name>`, `--idea-description <text>`, `--folder <folder>`; optional `--idea-reason <text>`, `--idea-evidence <ids>`                 | Draft a new skill in a watched folder as a pending proposal. The reason and evidence turns from `ideas` go into the draft request.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `evidence`         | `--skill <name or path>`, `--limit <1-20>`                                                                                                       | Show a skill's `SKILL.md`, numbers and newest recorded turns, failed ones first.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `propose`          | `--skill` or the idea flags, `--content-file <path>`, `--summary`, `--evidence <ids>`                                                            | Save a fixed `SKILL.md` as a pending proposal. No model call.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `proposals`        | `--state <state>`                                                                                                                                | List proposals, newest first. The state filter is optional. `--json` lists summaries: line counts, `hasDiff` and `canUndo`, with no `content` or `diff`. Use `show` for those. **Breaking:** earlier versions put `content` and `diff` in the `--json` list.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `show`             | `--id <id>`                                                                                                                                      | Show one proposal with its summary, evidence turns and diff. `--json` also holds its `content`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `apply`            | `--id <id>`                                                                                                                                      | Write a pending proposal to its `SKILL.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `reject`           | `--id <id>`                                                                                                                                      | Reject a pending proposal.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `undo`             | `--id <id>`                                                                                                                                      | Restore the file an applied proposal changed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `archived`         |                                                                                                                                                  | List archived skills across watched folders, newest first.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `archive`          | `<skill>` or `--skill <name\|path>`; optional `--yes`                                                                                            | Preview moving a skill folder into `<watched folder>/archived/` (changes nothing without `--yes`), or move it and rename `SKILL.md` to `SKILL.md.archived` with `--yes`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `archive-all`      | optional `--folder <path>`, `--query <text>`, `--days <n>`, `--skills <json>`, `--yes`                                                           | Preview every unlocked unused skill that matches the folder and name filter, with its target path and any refusal (changes nothing without `--yes`). With `--yes`, archive each one flat into `<watched folder>/archived/<name>/`. One refusal does not stop the rest. `--skills` takes a JSON list of skill paths, such as `["~/.agents/skills/s-old/SKILL.md"]`. With it, `--yes` moves only those skills, so a skill that the preview did not list stays in place.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `auto-archive`     | optional `--by <similarity\|name>`, `--folder`, `--query`, `--days`, `--groups <json>`, `--skills <json>`, `--yes`                               | Preview groups of unlocked unused skills (changes nothing without `--yes`). `--by similarity` (default) compares names and descriptions with the configured embedding model and stores nothing. If the model fails, the preview groups by name and says so. `--by name` uses shared name words. With `--yes`, archive each group into `<watched folder>/archived/<group>/<name>/`. A group with one skill is not a group, and a skill with no group archives flat into `<watched folder>/archived/<name>/`. Without `--groups`, `--yes` archives the previewed groups as they are. `--groups` takes edited groups as JSON, and a skill that no group names archives flat. An example: `[{"name":"cloudflare","skills":["cloudflare-workers","cloudflare-d1"]}]`. With `--groups` and no `--skills`, `--yes` also archives every other unlocked unused skill in scope, flat. `--skills` takes the paths of the skills that the preview listed without a group, and then only those move. `--yes` with `--skills` and no `--groups` archives the previewed groups as they are, plus only the listed skills; an empty `--skills '[]'` archives the groups alone. `--yes` alone sends the previewed groups and the previewed flat skills, so nothing else moves. |
| `lock`             | `<skill>` or `--skill <name\|path>`                                                                                                              | Lock a skill. `archive-all` and `auto-archive` skip a locked skill.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `unlock`           | `<skill>` or `--skill <name\|path>`                                                                                                              | Remove the lock from a skill.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `restore`          | `<id>` or `--id <id>`                                                                                                                            | Move an archived skill folder back to its original folder and rename `SKILL.md.archived` to `SKILL.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `restore-all`      | optional `--yes`                                                                                                                                 | Preview restoring every archived skill to its original folder (changes nothing). With `--yes`, restore each one. A skill whose original folder is taken or whose parent folder is gone stays archived.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `delete`           | `<skill\|id>`, `--skill <name\|path>` or `--id <id>`; optional `--confirm <name>`                                                                | Preview permanently deleting an indexed or archived skill folder (changes nothing without `--confirm`), or delete it when `--confirm` matches the exact skill name. `--yes` alone is refused.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `workflows`        | optional `--include-ineligible`, `--min-frequency <n>`                                                                                           | List active profile workflows ranked for promotion into loop-ready skills. Works even when `skillLearning` is off and never creates a missing `user-profiles.db`. With `--min-frequency` other than 2, rows show ids in place of rank numbers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `promote-workflow` | `<wf>` or `--workflow <id\|n\|text>`; optional `--folder`, `--name`, `--max-retries <1-10>`, `--use-model`, `--include-unvalidated`, `--dry-run` | Generate a 4-part loop-ready `SKILL.md` from a profile workflow (offline deterministic by default; External API refinement with `--use-model`) and save it as a pending `new` proposal in `skills.db`. `--dry-run` prints the draft and its contract check and saves nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `help`             |                                                                                                                                                  | List the modes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

```bash
om-memory-system skills list
om-memory-system skills draft --skill s-web-search
om-memory-system skills proposals --state pending
om-memory-system skills show --id <id>
om-memory-system skills apply --id <id> --json
om-memory-system skills archived
om-memory-system skills archive s-old
om-memory-system skills archive s-old --yes
om-memory-system skills archive-all --query cloud
om-memory-system skills archive-all --query cloud --yes
om-memory-system skills auto-archive --by name
om-memory-system skills auto-archive --by name --yes
om-memory-system skills lock s-rare
om-memory-system skills unlock s-rare
om-memory-system skills restore ~/.agents/skills/archived/s-old
om-memory-system skills restore-all
om-memory-system skills restore-all --yes
om-memory-system skills delete s-old
om-memory-system skills delete s-old --confirm s-old
om-memory-system skills workflows --json
om-memory-system skills promote-workflow 1 --folder ~/.agents/skills --max-retries 3
om-memory-system skills promote-workflow 1 --folder ~/.agents/skills --dry-run
```

- The state is `pending`, `applied`, `stale`, `rejected` or `undone`.
- `--skill` takes a skill name, or the full path of its `SKILL.md`. If two watched skills have the same name, give the path.
- `archive` without `--yes` and `delete` without `--confirm <name>` print a preview (real folder path, file count, symlinks and any blocking reason) and change nothing. `delete` refuses `--yes` alone; you must pass `--confirm` with the exact skill name.
- `archive-all` and `auto-archive` without `--yes` print a preview and change nothing. With `--yes`, OMMS checks each skill again before it moves it. A skill used since the preview is skipped as `now-used`, and a locked skill as `locked`. OMMS reads each lock right before the skill moves, so a lock set during the run counts. With `auto-archive`, a group whose archive folder an archived skill now holds is skipped as `group-is-skill`, and the other groups still move.
- `--days` sets how many days without a use make a skill unused, (a larger number counts as 90). Without it, the range is 30 days.
- Archive ids use `<home folder display>/archived/<folder name>`, such as `~/.agents/skills/archived/s-old`. A skill archived into a group has `<home folder display>/archived/<group>/<folder name>`, such as `~/.agents/skills/archived/cloudflare/cloudflare-workers`. See [Skill learning: Unused skills and the archive](skill-learning.md#unused-skills-and-the-archive) for refusal codes and symlink handling.
- `ideas` and `draft` call the external API model (`memoryModel`, `memoryApiUrl`, `memoryApiKey`). A draft changes no file. It saves a pending proposal.
- `apply` makes the same checks as the web page. It records that a person applied the proposal.
- `propose` reads the new `SKILL.md` from `--content-file`. Give `-` to read standard input. OMMS reads the current file and computes the base hash and diff. The same content prints `no-change`. Content over 100 KB is refused. `--evidence` takes turn ids such as `12,14`.
- `evidence` and `propose` make no model call. `evidence` stops with exit code `1` when `skillLearning` is off.
- `list`, `ideas`, `draft`, `evidence`, `archive-all` and `auto-archive` stop with exit code `1` when `skillLearning` is off. The message tells you where to turn it on.
- The result goes to stdout as plain text. Add `--json` to get one JSON document with `success`, `mode`, `code`, `text` and `data`.
- A bad flag prints the error and the usage to stderr. A failed operation exits with code `1`.
- Error messages never contain the API key.

## Normalise profile categories

`om-memory-system profile-normalise-categories` repairs category spellings in the active user's profile. It makes no model calls.

1. Preview the proposed renames:

   ```bash
   om-memory-system profile-normalise-categories
   ```

2. Read every old label, new label and item count. Check the distinct category counts before and after.
3. Back up `~/.omms/data/user-profiles.db` before applying a live repair. Use your configured storage path if it differs.
4. Confirm the repair:

   ```bash
   om-memory-system profile-normalise-categories --yes
   ```

| Flag           | Effect                                  |
| -------------- | --------------------------------------- |
| `--yes`        | Save the proposed category renames.     |
| `--dry-run`    | Preview only, even with `--yes`.        |
| `--help`, `-h` | Print help without opening the profile. |

Without `--yes`, the profile stays unchanged. `Changes` counts renamed items. The repair preserves item order, item counts and every other item field. Workflows stay unchanged. Labels follow the [profile category rules](../start/using-memory.md#how-profile-categories-are-matched).

Saving adds one profile changelog entry through `updateProfile`. The earlier snapshot remains available under the configured changelog retention limit. Keep the database backup for recovery after old entries expire. A second confirmed run reports `Changes: 0` and writes no entry.

The command resolves the user from `userEmailOverride`, git email, or the sole active profile when no email is available. Unknown flags exit with code `1`.

## Clean up profile categories

`om-memory-system profile-cleanup-categories` groups profile category names that mean the same thing, for example "Execution" and "Direct execution", and proposes one name per group. The spelling repair above only joins spellings of one name; this command joins different wordings of one meaning.

1. Preview the groups:

   ```bash
   om-memory-system profile-cleanup-categories
   ```

2. Read each group: the proposed name, then each old name with its item count. A group marked `not checked by the model` used the most used name because no profile model answered.
3. Apply every group:

   ```bash
   om-memory-system profile-cleanup-categories --yes
   ```

4. Undo the last cleanup if needed:

   ```bash
   om-memory-system profile-cleanup-categories --undo
   ```

| Flag           | Effect                                           |
| -------------- | ------------------------------------------------ |
| `--yes`        | Apply every group in the preview.                |
| `--undo`       | Restore the categories the last cleanup renamed. |
| `--help`, `-h` | Print help without opening the profile.          |

The preview embeds each distinct category name once with your embedder, then sends groups to the profile model, 20 per call, one call at a time, with up to three example descriptions per name. The model is the host model or the external API, as for the web app's AI Cleanup. Each call may take up to 180 seconds; a call that fails or times out leaves its groups named by their most used name. The preview saves each answer of the model as soon as its call returns. A later preview, for example after profile learning or a restart, asks the model only about groups that have no saved answer, so a rebuild checks the new groups and retries the groups that failed. Saved answers hold category names only. They are deleted after 30 days and when their group no longer exists.

A reasoning model is slow here. On one profile with 291 groups, each call took about 110 seconds, about 27 minutes in all for the first preview. If your provider can switch reasoning off, `memoryExtraParams` can pass that option; for z.ai GLM models, `"memoryExtraParams": { "thinking": { "type": "disabled" } }` cut a call to about 36 seconds. This setting applies to every external API call, including memory capture, so add it only if you accept that.

Applying only renames categories. Descriptions, evidence, counts and confidence stay unchanged, and no item is removed or merged. The apply works on the profile as stored when you run it, even when profile learning saved newer versions during the preview. It is refused only when another save lands while it writes. Then run the command again. Undo restores the old name on every renamed item that still exists, and reports items that later learning merged away. To choose groups one by one, use **Clean up categories** on the user profile page.

## User preferences

`om-memory-system preferences` prints the file path of the active memory space's `user-preferences.md` and its items grouped under Confirmed, Candidates and Retired with their support counts. It is read-only: it changes no file and creates no config or store directory when the file does not exist yet.

```bash
om-memory-system preferences
om-memory-system preferences --json
```

| Flag           | Effect                                                                                                                                       |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `--json`       | Print one JSON object (`path`, `exists`, `spaceId`, `confirmed`, `candidates`, `retired`) to standard output. Warnings go to standard error. |
| `--help`, `-h` | Print help without reading the store.                                                                                                        |

- Each item in `--json` holds `{ id, text, support }` in file order.
- The command resolves the active memory space from `~/.omms/spaces.json` and the global `storagePath`; a project `storagePath` does not move the file.
- An empty or missing file exits with code `0` and empty groups (`exists: false` in `--json` when the file has not been created yet).
- Unknown flags or extra arguments print the usage text to standard error and exit with code `1`.
- To add, edit, confirm, retire, restore or delete rules, edit `user-preferences.md` directly or use the Preferences view in the web app. See [User preferences](user-preferences.md).

## The memory command

`om-memory-system memory <mode> [options]` runs one shared memory operation
from a terminal. The Claude Code and Antigravity skills use it, because neither host has an
in-process `memory` tool. OpenCode and Pi keep their `memory` tool.

```bash
om-memory-system memory search "database choice"
om-memory-system memory add --content "Use libSQL for the store" --type decision
om-memory-system memory memorise --topic "Auth" --doing "Token refresh" --next "Tests"
om-memory-system memory recall ms-4k7q2p
```

- Modes: `add`, `memorise`, `memorize`, `recall`, `search`, `list`, `forget`, `profile`, `help`, `list-shards`, `migrate`, `export`, `import`, and `space`.
- The command works on the project in the working directory. `--directory <path>` chooses another project.
- It prints one JSON document with the same fields as the `memory` tool.
- Memories added with it have host `claude-code`. When the environment variable `ANTIGRAVITY_CONVERSATION_ID` is set, which `agy` does for the commands its agent runs, they have host `antigravity`.
- It opens the store directly. It does not need the web app.
- It exits with code 1 for a bad option or a result with `"success": false`.
- `om-memory-system memory --help` prints every mode and flag.

### Memorise and recall

`memorise` saves an exact note with a short `ms-` ID. `memorize` is the same mode. `recall` fetches it again. See [Using memory: Memorise and recall](../start/using-memory.md#memorise-and-recall).

```bash
om-memory-system memory memorise "Use port 4747 for the scratch web app"
om-memory-system memory memorise --topic "Auth" --done "Login form" \
  --doing "Token refresh" --next "Tests" --session-id "$SESSION_ID"
om-memory-system memory recall ms-4k7q2p
om-memory-system memory recall "release notes" --limit 2
om-memory-system memory recall --tags release,wip
om-memory-system memory recall "token refresh" --tags auth
```

| Flag                | Mode                             | Effect                                                                                                                                                                                                                                                                                                                       |
| ------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `"<text>"`          | `memorise`, `memorize`           | The exact text to save. You can also use `--content`.                                                                                                                                                                                                                                                                        |
| `--topic <text>`    | `memorise`, `memorize`           | Snapshot topic. Use the snapshot flags instead of the text, not with it.                                                                                                                                                                                                                                                     |
| `--done <text>`     | `memorise`, `memorize`           | Snapshot: what is done.                                                                                                                                                                                                                                                                                                      |
| `--doing <text>`    | `memorise`, `memorize`           | Snapshot: what is in progress.                                                                                                                                                                                                                                                                                               |
| `--next <text>`     | `memorise`, `memorize`           | Snapshot: what comes next.                                                                                                                                                                                                                                                                                                   |
| `--tags <a,b>`      | `memorise`, `memorize`, `recall` | Labels, separated by commas. `memorise` keeps every label you give, in lower case, and always adds `memorisation`. `recall` keeps only memorisations that carry every label; write `a\|b` for either label, so `--tags "server\|reactjs,api"` needs `api` and one of the other two. With no text it returns the newest ones. |
| `--session-id <id>` | `memorise`, `memorize`           | The host session ID. With `memorisationRepeat` set to `replace`, a snapshot with the same ID replaces the earlier one.                                                                                                                                                                                                       |
| `"<id or text>"`    | `recall`                         | An `ms-` ID returns that record. Text returns ranked matches with a confidence score. You can also use `--query`. Leave it out when you pass `--tags`.                                                                                                                                                                       |
| `--limit <n>`       | `recall`                         | Maximum matches. Text returns up to three by default. Labels with no text return up to 10.                                                                                                                                                                                                                                   |

- Without `--session-id`, `replace` cannot find an earlier snapshot, so the command adds a new one and says so in the reply.
- The size cap and the repeat choice are settings. See [Configuration: Memorisation](../start/configuration.md#memorisation).

The full table of modes and flags is in
[Claude Code adapter: The memory command](../hosts/claude-code-adapter.md#the-memory-command).

## Memory spaces

`om-memory-system space <action> [name]` manages [memory spaces](memory-spaces.md). `list` prints one line per space: `Name (id)`, with ` [active]` for the active space and ` [archived]` for an archived one. Every other action prints one JSON document.

| Action                                | What it does                                                          |
| ------------------------------------- | --------------------------------------------------------------------- |
| `list`                                | List the spaces and show the active one.                              |
| `status`                              | Show the space this project uses now.                                 |
| `create <name>`                       | Add an empty space. It does not become active.                        |
| `use <name>`                          | Make a space active for every host, from the next turn.               |
| `archive <name>`                      | Hide a space from the sidebar tree and keep its data.                 |
| `unarchive <name>`                    | Show an archived space again.                                         |
| `preview --from <a> --to <b> [flags]` | Count the memories a copy would carry. Writes nothing.                |
| `copy --from <a> --to <b> [flags]`    | Copy memories into another space. The source stays unchanged.         |
| `link <name> [--in <space>]`          | Make `<name>` searchable from `<space>`. The active space by default. |
| `unlink <name> [--in <space>]`        | Remove that link. No memory is deleted.                               |
| `export <name> --out <file> [flags]`  | Write one space to a JSON file that is safe to share.                 |
| `import <file> --name <new> [flags]`  | Create a new space from an export file.                               |

Transfer flags: `--since <date>`, `--until <date>`, `--project <tag>`. Export flags: `--since <date>`, `--until <date>`, `--include-profile`. Import flags: `--retag-to-project <folder>`.

- `<name>` is a space name or id. Names are not case sensitive.
- Dates are ISO 8601 and both bounds are inclusive. A date-only `--until` means midnight at the start of that day, so give a time to cover a whole day.
- `--project` takes the project's container tag (`omms_project_<hash>`), as a preview's groups show it.
- `--retag-to-project` gives every imported project memory the project tag of that folder. The folder must exist.
- The command exits with code 1 for a refused action. It lists the spaces that can become active when a switch is refused, as `Name (id)` entries.
- It cannot delete, rename, back up or restore a space, and it cannot move memories. Those actions are only in the web app.
- `om-memory-system memory space --action <action> --name <name>` runs the same operation, except `export` and `import`: the `memory` tool refuses them.

```bash
om-memory-system space create "Client work"
om-memory-system space use "Client work"
om-memory-system space preview --from Experiments --to "Client work" --since 2026-10-01
om-memory-system space copy --from Experiments --to "Client work" --since 2026-10-01
om-memory-system space link "Client work" --in Experiments
om-memory-system space export "Client work" --out client.json
om-memory-system space import client.json --name "Client work copy"
```

See [Memory spaces](memory-spaces.md) for what each transfer, export, import and link action does.

## Claude Code hook command

`om-memory-system claude-hook <event>` runs one Claude Code hook. The Claude
Code plugin calls it through its launcher. You do not run it by hand.

- `<event>` is `session-start`, `user-prompt-submit`, or `stop`.
- It reads the hook input from standard input, for at most 2 seconds.
- It sends the event to the OMMS web app. When no web app answers, it starts `om-memory-system web` in the background.
- It always exits with code 0, so a failure never blocks Claude Code.
- It writes one metadata line to `~/.omms/omms.log`. The line never holds prompt or reply text.

To test that the command runs:

```bash
echo '{}' | om-memory-system claude-hook stop
```

See [Claude Code adapter](../hosts/claude-code-adapter.md) for the hooks, time limits,
and log codes.

## Antigravity hook command

`om-memory-system antigravity-hook <event>` runs one Antigravity hook. The
Antigravity plugin calls it through its launcher. You do not run it by hand.

- `<event>` is `session-start`, `pre-invocation`, or `stop`.
- It reads the hook input from standard input, for at most 2 seconds.
- It sends the event to the OMMS web app. When no web app answers, it starts `om-memory-system web` in the background.
- On `session-start`, it also checks whether npm has a newer release and, if so, reinstalls the plugin in the background. See [Antigravity adapter: Updates](../hosts/antigravity-adapter.md#updates).
- It always exits with code 0, so a failure never blocks Antigravity.
- It writes one metadata line to `~/.omms/omms.log`. The line never holds prompt or reply text.

To test that the command runs:

```bash
echo '{}' | om-memory-system antigravity-hook stop
```

See [Antigravity adapter](../hosts/antigravity-adapter.md) for the hooks, time limits,
and log codes.

## Antigravity status-line command

`om-memory-system antigravity-statusline` prints one ANSI-coloured OMMS status line for the Antigravity CLI `statusLine` setting.

- It checks the local OMMS web app `/api/health` endpoint within 1 second and never starts the web app.
- It prints `omms: ✔`, `omms: ✔ capture off`, or `omms: ✘ web app off`, plus ` · <version> available` from a cached npm check in `~/.omms/antigravity-statusline-update.json`.
- Set `NO_COLOR=1` for plain text with no ANSI codes, or `OMMS_DISABLE_UPDATE_CHECK=1` to skip the npm check.
- It ignores standard input, sends any logs or template notices to standard error, and always exits with code `0`.

To test it from a shell:

```bash
om-memory-system antigravity-statusline
```

See [Antigravity adapter: Status line](../hosts/antigravity-adapter.md#status-line) for `settings.json` wiring and the snippet for custom status-line scripts.

## Safety

- The CLI only reads history. OpenCode's database, its `-wal` and `-shm` files, Pi's session files, Claude Code's transcripts, and Antigravity's transcripts stay unchanged. See [opencode-history-import.md](../import/opencode-history-import.md) for how the WAL is read while OpenCode is open.
- Reruns are safe. A ledger in the store skips finished work. Failed work stays retryable.
- One import per host runs at a time. A real import (not `--dry-run`) takes the host's lock in the store. A CLI run, a slash command, a web import, and a backfill for the same host cannot overlap. The second one stops with "A Pi import is already running", or the OpenCode, Claude Code or Antigravity version of that message.
- Every real import records its progress in the store. The Settings page shows a CLI run with its percentage and time left. If the terminal closes, the page shows the run as stopped. Run the command again to continue from the ledger.
- There is no undo command. Back up `~/.omms/data` before a large import if you may want to roll back.

## See also

- [OpenCode history import](../import/opencode-history-import.md)
- [Pi history import](../import/pi-history-import.md)
- [Claude Code adapter](../hosts/claude-code-adapter.md)
- [Claude Code history import](../import/claude-code-history-import.md)
- [Antigravity adapter](../hosts/antigravity-adapter.md)
- [Antigravity history import](../import/antigravity-history-import.md)
- [Web UI settings](../web-ui/web-ui-settings.md)
- [Configuration: Choosing the model](../start/configuration.md#choosing-the-model), for how live capture chooses its model
