<p align="center">
  <img src=".github/screenshots/omms-logo.png" alt="OMMS logo" width="96" height="96" />
</p>

# OMMS: Opinionated Modular Memory System

[![npm version](https://img.shields.io/npm/v/om-memory-system.svg)](https://www.npmjs.com/package/om-memory-system)
[![npm downloads](https://img.shields.io/npm/dm/om-memory-system.svg)](https://www.npmjs.com/package/om-memory-system)
[![MIT licence](https://img.shields.io/npm/l/om-memory-system.svg)](LICENSE.md)

OMMS gives AI coding agents long-term project memory. It captures technical
work, recalls relevant notes in later sessions and learns your working
preferences. One shared engine serves **OpenCode**, **Pi**, **Claude Code** and **Antigravity**,
so each host can retrieve memories captured by the others in the same project.

Memories are stored locally, by default in `~/.omms/data`. Embeddings run
locally by default; the first use downloads a search model. Capture and profile
learning make additional model calls that can send conversation content to your
chosen provider and incur costs. Remote embeddings are optional. OMMS removes
text inside `<private>` tags before storage. See [Configuration](docs/start/configuration.md)
for model choices and privacy controls.

## Set up

Run one command. It finds OpenCode, Pi, Claude Code and Antigravity on your computer, shows
what it will change and asks once before it installs OMMS into each host:

```bash
npx om-memory-system@latest setup
```

Add `--dry-run` to see the plan and change nothing, or `--yes` to skip the
question. Running it again changes nothing for a host that is already set up.
See [CLI: setup](docs/features/cli.md#setup).

You need these versions:

| Software    | Minimum                                                    |
| ----------- | ---------------------------------------------------------- |
| Node.js     | 22.14                                                      |
| OpenCode    | 2.0.22 (OpenCode v2 only; older versions cannot load OMMS) |
| Claude Code | 2.1.295                                                    |
| Pi          | 0.86.1                                                     |
| Antigravity | 1.3.2 (the `agy` CLI)                                      |

> Automatic history import is enabled by default and makes model calls.
> To disable it before your first session, set `"autoBackfill": false` in
> `~/.config/omms/omms.jsonc`. See [Automatic import](docs/web-ui/web-ui-memory.md#automatic-import).

To install into one host by hand, follow its section.

### OpenCode

Add the package to `~/.config/opencode/opencode.json`. Keep your existing settings.
On Windows, use `%USERPROFILE%\.config\opencode\opencode.json`.

```json
{ "plugins": ["om-memory-system"] }
```

Or run:

```bash
opencode plugin add om-memory-system
```

Restart OpenCode. The [OpenCode guide](docs/hosts/opencode-adapter.md#installation)
covers plugin management and its additional `cli.json` configuration.

### Pi

```bash
pi install npm:om-memory-system
```

Restart Pi. See the [Pi guide](docs/hosts/pi-adapter.md).

### Claude Code

Install the OMMS plugin using the [Claude Code guide](docs/hosts/claude-code-adapter.md#installation).
Capture and profile learning require a configured external API; retrieval and
manual memory operations remain available without it. A global npm install is optional.

### Antigravity

Run `agy plugin install https://github.com/cmdaltctr/omms/tree/stable`, then start a new
conversation. The plugin ships hooks, `memory` and `skills` MCP tools, inline recall summaries,
and the `omms-memory` and `omms-remember` skills. OMMS is tested with the `agy` CLI only; the App
and the IDE are not tested. Capture needs the external API, as for Claude Code. See the
[Antigravity guide](docs/hosts/antigravity-adapter.md).

### Check it works

```bash
npx om-memory-system@latest doctor
```

It prints one row for each check with a plain fix for any row that fails, and
exits 1 when a check fails. See [CLI: doctor](docs/features/cli.md#doctor).

### Model and web app

With no model settings, OpenCode and Pi use the session model. You can choose a
host model or configure an external API under **Settings**. Claude Code and
Antigravity use only the external API. See [Choosing the model](docs/start/configuration.md#choosing-the-model)
for the selection order and credentials.

Start a host session, then open [http://127.0.0.1:4747](http://127.0.0.1:4747).
Each host starts the shared web app when needed, unless it is disabled. Browse
captured notes on **Project memories**, or ask your agent to search memory for
an earlier decision.

Each host adds only the memories that match your prompt. An optional setting
also adds matching memories to the first message of a new session.

| Capability        | OpenCode v2               | Pi                        | Claude Code                              | Antigravity                                  |
| ----------------- | ------------------------- | ------------------------- | ---------------------------------------- | -------------------------------------------- |
| Tools             | `memory`, `skills`        | `memory`, `skills`        | `mcp__omms__memory`, `mcp__omms__skills` | `memory`, `skills` (`omms_tools` MCP server) |
| Visible recall    | Fold rows                 | Fold rows                 | Fold rows                                | Inline Markdown summary                      |
| Subagent memory   | Child sessions            | Mapped subagents          | `SubagentStart`                          | `PreToolUse` (`invoke_subagent`)             |
| Restore           | Compaction and resume     | Compaction and resume     | Compaction and resume                    | Compaction `CHECKPOINT`                      |
| Capture & profile | Host / external / session | Host / external / session | External API only                        | External API only                            |
| Status line       | Footer status             | Footer status             | Under the prompt                         | `agy` `statusLine`                           |

See [Host differences](docs/start/using-memory.md#host-differences) for full details and reasons.

### Terminal command (optional)

A global install puts `om-memory-system` on your `PATH`:

```bash
npm install -g om-memory-system
om-memory-system --version
```

See the [CLI reference](docs/features/cli.md) for manual memory operations and history imports.

## Inside OMMS

These screenshots use synthetic examples and configuration. All visible prompts,
code snippets and outcomes are made up for the demonstration.

### Project memories

Browse captured notes alongside example user input and technical outcomes.

![Project memories with synthetic English prompts, code and outcomes](.github/screenshots/project-memories.png)

### Memory

Pick a host card (Pi, OpenCode, Claude Code or Antigravity) to see its import status, sessions
and folders that need a map. The Shared card holds profile learning, memory limits
and other settings that apply to every host. The cards also warn you when memories
cannot be saved.

![Memory page showing the Pi host view with synthetic import status](.github/screenshots/memory.png)

### Memory spaces

Keep separate stores for separate lines of work. The Spaces item in the web app sidebar opens a page with one card for each space. Switching a space applies to every host. Memories can be copied or moved between spaces, exported to a shareable file and imported into a new space, and a space can read the spaces it links. See [Memory spaces](docs/features/memory-spaces.md).

### Memorisations

Save an exact note on purpose and fetch it later by ID, such as `ms-4k7q2p`, or by a close description. A memorisation stays out of automatic recall and cleanup, and the Memorisation page lists, labels, filters and deletes them. See [Memorise and recall](docs/start/using-memory.md#memorise-and-recall).

### Settings

Choose models and manage access. Diagnostics show capture outcomes and component health.

![Settings page with synthetic model configuration](.github/screenshots/settings.png)

## Documentation

| Guide                                             | Covers                                                            |
| ------------------------------------------------- | ----------------------------------------------------------------- |
| [Using memory](docs/start/using-memory.md)        | Daily use, capture, recall, memorisations and the user profile    |
| [Web UI](docs/web-ui/web-ui.md)                   | Starting the app, browsing memories and safe network access       |
| [Memory page](docs/web-ui/web-ui-memory.md)       | One card per host, imports, shared settings and avatars           |
| [Settings page](docs/web-ui/web-ui-settings.md)   | Models, credentials, diagnostics and profile identities           |
| [Configuration](docs/start/configuration.md)      | Config files, model selection, privacy and embeddings             |
| [Moving projects](docs/start/moving-projects.md)  | Folder moves, backup and restore                                  |
| [Updating and upgrading](docs/start/upgrading.md) | Updates, version pinning and older stores                         |
| [CLI reference](docs/features/cli.md)             | Terminal commands                                                 |
| [Memory spaces](docs/features/memory-spaces.md)   | Separate stores, the Spaces page, backups and the `space` command |
| [Skill learning](docs/features/skill-learning.md) | Opt-in turn recording, skill ranking and draft review             |
| [For developers](docs/development/developers.md)  | Building, testing and architecture                                |
| [Contributing](CONTRIBUTING.md)                   | Development workflow and pull requests                            |

History import guides: [OpenCode](docs/import/opencode-history-import.md),
[Pi](docs/import/pi-history-import.md), [Claude Code](docs/import/claude-code-history-import.md)
and [Antigravity](docs/import/antigravity-history-import.md).
See [How OMMS updates](docs/start/updates.md) for host update commands and
[CHANGELOG.md](CHANGELOG.md) for release changes. Existing `opencode-mem` users
can follow the [migration guide](docs/start/omms-migration.md).

## Licence

MIT. See [LICENSE.md](LICENSE.md) for copyright and attribution, and
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for bundled dependencies.

[Repository](https://github.com/cmdaltctr/omms) ·
[Issues](https://github.com/cmdaltctr/omms/issues) ·
[Documentation index](docs/README.md)
