# Architecture Decision Records

Local decision records for OMMS maintainers.

| ADR                                                                       | Title                                                                                       | Date       | Status             |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------- | ------------------ |
| [001](001-local-macos-and-github-ci.md)                                   | Local macOS and limited GitHub CI                                                           | 2026-09-21 | Accepted           |
| [002](002-built-in-history-importer.md)                                   | Replace backfill scripts with a built-in history importer                                   | 2026-09-25 | Accepted           |
| [003](003-npm-name-om-memory-system.md)                                   | Publish on npm as om-memory-system with a fixed plugin id                                   | 2026-09-25 | Accepted           |
| [004](004-release-pipeline.md)                                            | Release pipeline with staged approval and a next channel                                    | 2026-09-25 | Accepted           |
| [005](005-history-import-surfaces-and-model.md)                           | One import command per host, using the session's model by default                           | 2026-09-26 | Accepted           |
| [006](006-one-live-model-rule-for-both-hosts.md)                          | One live-model rule for OpenCode and Pi                                                     | 2026-09-26 | Accepted           |
| [007](007-edit-global-config-from-web-ui.md)                              | Edit the global config from the web UI                                                      | 2026-09-27 | Proposed           |
| [008](008-session-first-web-import.md)                                    | Session-first imports from the web UI with pinned selections                                | 2026-09-27 | Proposed           |
| [009](009-default-on-backfill-and-login-web-app.md)                       | Default-on history backfill and login web app                                               | 2026-09-27 | Proposed           |
| [010](010-private-key-file-for-external-api.md)                           | Save a pasted external API key to a private key file                                        | 2026-09-28 | Proposed           |
| [011](011-shared-code-never-imports-adapters.md)                          | Shared code never imports a host adapter                                                    | 2026-09-28 | Proposed           |
| [012](012-capture-retry-queue-stores-cleaned-turns.md)                    | Keep cleaned failed turns for a limited time to retry capture                               | 2026-09-28 | Proposed           |
| [013](013-claude-code-host-through-hooks-and-web-app.md)                  | Claude Code host through hooks and the web app                                              | 2026-09-29 | Proposed           |
| [014](014-one-shared-web-app-for-every-host.md)                           | One shared web app for every host                                                           | 2026-09-29 | Accepted           |
| [015](015-managed-api-tokens-and-embedding-changes.md)                    | Managed API tokens and a tested embedding change                                            | 2026-09-30 | Proposed           |
| [016](016-one-memory-skill-for-every-host.md)                             | One memory skill for every host                                                             | 2026-09-30 | Proposed           |
| [017](017-opencode-status-and-update-notice.md)                           | OpenCode shows OMMS status and a newer-release notice                                       | 2026-10-02 | Proposed           |
| [018](018-newest-copy-runtime.md)                                         | Every part of OMMS runs the newest copy on the machine                                      | 2026-10-02 | Proposed           |
| [019](019-claude-code-status-line-through-a-plugin-module.md)             | Claude Code shows OMMS status through a plugin module                                       | 2026-10-02 | Proposed           |
| [020](020-pull-requests-test-on-windows.md)                               | Pull requests run the test suite on Windows                                                 | 2026-10-03 | Proposed           |
| [021](021-claude-plugin-stable-channel.md)                                | Claude Code installs only npm-approved releases through stable                              | 2026-10-03 | Proposed           |
| [022](022-shared-warm-web-design.md)                                      | Apply warm web design through existing shared owners                                        | 2026-10-04 | Accepted           |
| [023](023-automate-release-except-npm-approval.md)                        | Automate the release except the npm approval                                                | 2026-10-04 | Proposed           |
| [024](024-windows-tests-before-release-only.md)                           | Windows tests run before a release, not on pull requests                                    | 2026-10-07 | Proposed           |
| [025](025-memory-workspace-sequential-imports.md)                         | Memory workspace with sequential web imports                                                | 2026-10-08 | Accepted           |
| [026](026-claude-code-memory-tool-from-plugin-module.md)                  | Claude Code gets a memory tool from the plugin module                                       | 2026-10-13 | Proposed           |
| [027](027-review-first-label-assignment.md)                               | First label assignment goes to review                                                       | 2026-10-11 | Proposed (on hold) |
| [028](028-every-profile-save-checks-version.md)                           | Every profile save checks the version it read                                               | 2026-10-16 | Accepted           |
| [029](029-ai-cleanup-runs-as-a-batched-job.md)                            | AI Cleanup runs as a batched background job and applies edits                               | 2026-10-17 | Accepted           |
| [030](030-profile-cleanup-runs-on-every-host.md)                          | The profile cleans itself up on every host, with a restore record                           | 2026-10-17 | Accepted           |
| [031](031-opt-in-memory-reranker.md)                                      | The reranker is opt-in and the similarity threshold follows the embedder                    | 2026-10-17 | Accepted           |
| [032](032-chat-history-lives-in-chats-db.md)                              | Chat history lives in chats.db                                                              | 2026-10-18 | Accepted           |
| [033](033-chat-uses-the-model-to-plan-search-hooks-do-not.md)             | Chat uses the model to plan its search; the hooks do not                                    | 2026-10-18 | Accepted           |
| [034](034-hook-search-uses-a-keyword-index-and-relevant-profile-items.md) | Hook search uses a keyword index and relevant profile items, with no model call             | 2026-10-18 | Accepted           |
| [035](035-macos-smoke-does-not-gate-npm.md)                               | The macOS release smoke does not gate npm                                                   | 2026-10-30 | Accepted           |
| [036](036-skill-learning-stores-full-turns-in-skills-db.md)               | Skill learning stores full turns in skills.db                                               | 2026-10-30 | Accepted           |
| [037](037-windows-tests-run-on-pull-requests-as-their-own-check.md)       | Windows tests run on pull requests as their own check                                       | 2026-10-31 | Proposed           |
| [038](038-chat-reads-skill-facts-from-skills-db.md)                       | The chat reads skill facts from skills.db                                                   | 2026-10-31 | Accepted           |
| [039](039-recall-rows-come-from-the-tui-entry-not-the-transcript.md)      | Recall rows come from the TUI entry, not the transcript                                     | 2026-11-03 | Accepted           |
| [040](040-hooks-add-only-what-the-prompt-needs.md)                        | Hooks add only what the prompt needs                                                        | 2026-11-03 | Proposed           |
| [041](041-a-memory-space-is-a-storage-folder.md)                          | A memory space is a storage folder                                                          | 2026-11-06 | Proposed           |
| [042](042-a-space-bound-store-and-linked-read-only-spaces.md)             | A space-bound store and linked read-only spaces                                             | 2026-11-06 | Proposed           |
| [043](043-the-default-space-name-lives-in-the-registry.md)                | The Default space name lives in the registry                                                | 2026-11-07 | Proposed           |
| [044](044-new-memory-spaces-get-random-folder-ids.md)                     | New memory spaces get random folder ids                                                     | 2026-11-07 | Proposed           |
| [045](045-hosts-update-omms-with-their-own-command.md)                    | Pi and OpenCode update OMMS by running the host's own update command                        | 2026-11-07 | Accepted           |
| [046](046-the-web-app-updates-itself.md)                                  | The web app updates itself                                                                  | 2026-11-08 | Accepted           |
| [047](047-memorisations-are-a-record-kind-in-the-memory-store.md)         | Memorisations are a record kind in the memory store                                         | 2026-11-10 | Proposed           |
| [048](048-omms-supports-opencode-v2-only.md)                              | OMMS supports OpenCode V2 only                                                              | 2026-11-11 | Proposed           |
| [049](049-memorisations-belong-to-the-space.md)                           | Memorisations belong to the space                                                           | 2026-11-12 | Accepted           |
| [050](050-one-host-registry-and-modularity-ratchets.md)                   | One host registry, and ratchets on modularity debt                                          | 2026-11-17 | Proposed           |
| [051](051-memory-deletion-is-opt-in.md)                                   | Automatic memory deletion is opt-in                                                         | 2026-11-16 | Proposed           |
| [052](052-one-profile-learning-pass-for-every-host.md)                    | One profile learning pass for every host                                                    | 2026-11-18 | Proposed           |
| [053](053-ai-cleanup-remembers-checked-memories.md)                       | AI Cleanup remembers checked memories in a side table                                       | 2026-11-20 | Proposed           |
| [054](054-memorisations-are-markdown-notes-of-a-chosen-length.md)         | Memorisations are Markdown notes of a chosen length                                         | 2026-11-27 | Accepted           |
| [055](055-antigravity-host-through-plugin-hooks-and-web-app.md)           | Antigravity host through plugin hooks and the web app                                       | 2026-11-29 | Accepted           |
| [056](056-three-surface-antigravity-import-and-read-only-readers.md)      | Three-surface Antigravity import and strictly read-only session readers                     | 2026-11-30 | Accepted           |
| [057](057-archive-retires-unused-skills.md)                               | Archive, not delete, retires an unused skill                                                | 2026-12-03 | Accepted           |
| [058](058-shared-section-chips.md)                                        | One shared `SectionChips` component for page sections                                       | 2026-12-03 | Accepted           |
| [059](059-activity-api-breakdowns-and-previous-totals.md)                 | The activity API reports hosts, projects, methods, previous-period totals and unused skills | 2026-12-03 | Accepted           |
| [060](060-confirmed-and-bulk-proposal-decisions.md)                       | Every proposal decision confirms first; bulk runs in the browser                            | 2026-12-03 | Accepted           |
| [061](061-profile-workflows-promote-into-existing-skill-proposals.md)     | Profile workflows promote into the existing skills.db proposal pipeline                     | 2026-12-03 | Accepted           |
| [062](062-four-part-loop-skill-contract-and-offline-first-generation.md)  | Four-part loop-ready SKILL.md contract and offline-first generation                         | 2026-12-03 | Accepted           |
| [063](063-workflow-promotion-ui-placement-in-ideas-and-profile.md)        | Workflow promotion UI placement in Skills Ideas and User profile                            | 2026-12-03 | Accepted           |
| [064](064-grouped-skill-archive-and-bulk-archive.md)                      | Grouped skill archive and bulk archive with locks                                           | 2026-12-03 | Accepted           |
| [065](065-antigravity-mcp-tools-visible-recall-and-hook-parity.md)        | Antigravity MCP tools, visible recall, and hook parity                                      | 2026-12-04 | Accepted           |
| [066](066-skill-history-follows-moved-skill-folders.md)                   | Skill history follows a moved skill folder                                                  | 2026-12-05 | Accepted           |
| [067](067-restore-all-archived-skills.md)                                 | Restore all archived skills                                                                 | 2026-12-05 | Accepted           |
| [068](068-learned-user-preferences.md)                                    | Learned user preferences                                                                    | 2026-12-14 | Accepted           |
