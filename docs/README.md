# Documentation

The [project README](../README.md#documentation) lists the user and developer guides. This page indexes every guide in `docs/`.

Each guide lives in one folder: `start/` (setup, use and updates), `features/`, `web-ui/`, `hosts/`, `import/` (history imports), `development/`, `adr/` and `tdr/`. Put a new guide in the folder that fits it and add it to this page.

## Using OMMS

- [Using memory](start/using-memory.md) explains capture, retrieval, profile learning and [memorisations](start/using-memory.md#memorise-and-recall), the exact notes that you save and recall on purpose.
- [User preferences](features/user-preferences.md) covers learned standing rules (`user-preferences.md`), confirmation and retirement, per-host injection, editing, settings, known limits and privacy.
- [Memory spaces](features/memory-spaces.md) covers separate stores, transfer, export, import, linked spaces, backups and the `space` command.
- [Configuration](start/configuration.md) covers config files, model selection, privacy, embeddings and the [memorisation settings](start/configuration.md#memorisation).
- [CLI reference](features/cli.md) lists the terminal commands.
- [Skill learning](features/skill-learning.md) covers recording turns, ranking skills, drafting improvements, and apply and undo.
- [Updating and upgrading](start/upgrading.md) covers updates, version pinning and older stores.
- [How OMMS updates](start/updates.md) is a one-page summary of how each host gets a new release.
- [Moving projects](start/moving-projects.md) covers folder moves, backup and restore.
- [Migration from opencode-mem](start/omms-migration.md) is the guide for existing `opencode-mem` users.

## Web UI

- [Web UI](web-ui/web-ui.md) covers app startup, navigation and access.
- [Memory page](web-ui/web-ui-memory.md) covers the host cards, each host's imports and status, shared settings, host avatars and the memories-not-saved warning. It also covers the [Memorisation page](web-ui/web-ui-memory.md#memorisation-page): the list, recall, Copy ID, delete, the repeat choice and the size cap.
- [Settings page](web-ui/web-ui-settings.md) covers models, access, diagnostics and profile identity controls.
- [Chat page](web-ui/web-ui-chat.md) covers asking questions about memories, citations, folders, deleting chats and copying `chats.db`.

## Hosts

- [OpenCode adapter](hosts/opencode-adapter.md) covers the OpenCode plugin.
- [Pi adapter](hosts/pi-adapter.md) covers the Pi extension.
- [Claude Code adapter](hosts/claude-code-adapter.md) covers the Claude Code plugin and hooks.
- [Antigravity adapter](hosts/antigravity-adapter.md) covers the Antigravity plugin and hooks.
- History imports: [OpenCode](import/opencode-history-import.md), [Pi](import/pi-history-import.md), [Claude Code](import/claude-code-history-import.md) and [Antigravity](import/antigravity-history-import.md).

## Development

- [For developers](development/developers.md) covers building, testing and architecture. Its [web history import API](development/developers.md#web-history-import-api) section documents the additive grouped import contract.
- [Shared memory core boundary](development/shared-core.md) sets out the layers between the shared engine and the host adapters. Read it before you change a port or move code between layers.
- [Continuous integration](development/ci.md) covers the local checks, the GitHub workflows and the release steps. Read it before you change a workflow, hook, test runner or release step.
- [Devin Review setup](development/devin-review.md) records the repository review rules, generated-file exclusions and Devin web configuration for automated pull request reviews.

## Decision records

- [ADR index](adr/ADR_README.md) lists the architectural decisions. For example, [ADR-025: Memory workspace with sequential web imports](adr/025-memory-workspace-sequential-imports.md) records the proposed page and queue decision.
- [TDR index](tdr/README.md) lists the implementation fixes. For example, [Claude budget test deadlines](tdr/035-bound-claude-budget-test-processes.md) records the Intel smoke timeout and bounded subprocess correction.
