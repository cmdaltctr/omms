# Technical Decision Records (TDRs)

TDRs capture **implementation-level technical decisions** such as platform-specific workarounds, debugging findings, build pipeline decisions, and behavioural fixes. For **architectural** decisions, see the [ADR index](../adr).

## When to write a TDR vs an ADR

| TDR                                                | ADR                                     |
| -------------------------------------------------- | --------------------------------------- |
| How to make a specific technology behave correctly | What stack or structure to use          |
| Platform-specific workarounds                      | Framework and language choices          |
| Debugging findings with root cause analysis        | Authentication and authorisation models |
| Build pipeline and tooling decisions               | Data model and API design               |

## How to use

1. Copy `TEMPLATE.md` to a new file: `NNN-short-descriptive-title.md`.
2. Fill in all sections.
3. Add an entry to the table below.
4. Commit the record with the change it describes.

## Index

| ID                                                                           | Title                                                                   | Status                | Date       |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------- | ---------- |
| [001](001-read-opencode-live-sqlite.md)                                      | Read OpenCode's live SQLite database with immutable node:sqlite         | Superseded by TDR-003 | 2026-09-25 |
| [002](002-accept-bare-skip-replies.md)                                       | Accept bare skip replies and log unparseable capture output             | Accepted              | 2026-09-25 |
| [003](003-snapshot-opencode-wal-database.md)                                 | Read WAL-mode OpenCode databases through a consistent temporary copy    | Superseded by TDR-008 | 2026-09-26 |
| [004](004-exclude-omms-internal-sessions-from-import.md)                     | Exclude OMMS's own capture sessions from OpenCode history               | Accepted              | 2026-09-26 |
| [005](005-two-tier-capture-diagnostics.md)                                   | Log capture metadata always and full traces only on opt-in              | Accepted              | 2026-09-27 |
| [006](006-fix-silent-capture-failures.md)                                    | Fix silent capture failures on Pi and on OpenCode v2                    | Accepted              | 2026-09-27 |
| [007](007-directory-maps-take-precedence.md)                                 | Directory maps take precedence on both hosts; a Pi root may be one file | Accepted              | 2026-09-27 |
| [008](008-shared-async-opencode-snapshot.md)                                 | Copy OpenCode databases asynchronously and share one copy per source    | Accepted              | 2026-09-27 |
| [009](009-protect-capture-traces-on-windows.md)                              | Protect capture traces with Windows access-control lists                | Accepted              | 2026-09-27 |
| [010](010-match-windows-native-import-source-paths.md)                       | Match Windows import-source tests to native canonical paths             | Proposed              | 2026-09-27 |
| [011](011-use-execfilesync-in-windows-git-wrapper-test.md)                   | Use execFileSync in the Windows Git wrapper test                        | Proposed              | 2026-09-27 |
| [012](012-tag-migration-touches-only-untagged-memories.md)                   | Tag migration touches only untagged memories                            | Proposed              | 2026-09-28 |
| [013](013-stable-homebrew-runtime-for-login-item.md)                         | Store a stable Homebrew runtime path in the login item                  | Proposed              | 2026-09-28 |
| [014](014-read-opencode-v2-models-over-http.md)                              | Read OpenCode v2 models through a private `opencode serve`              | Proposed              | 2026-09-28 |
| [015](015-wait-for-node-listen-outcome.md)                                   | Wait for the Node listen outcome before claiming the web port           | Proposed              | 2026-09-29 |
| [016](016-atomic-stale-start-lock-takeover.md)                               | Atomic takeover of a stale web start lock                               | Proposed              | 2026-09-30 |
| [017](017-profile-calls-need-their-own-time-limit.md)                        | Profile calls need their own time limit                                 | Proposed              | 2026-09-30 |
| [018](018-close-catch-up-lease-test-databases.md)                            | Close catch-up lease test databases before cleanup                      | Proposed              | 2026-10-01 |
| [019](019-stabilise-release-smoke-test-assertions.md)                        | Stabilise release smoke test assertions                                 | Proposed              | 2026-10-01 |
| [020](020-trust-git-outside-a-project.md)                                    | Trust git on PATH outside a project                                     | Proposed              | 2026-10-01 |
| [021](021-load-pi-sdk-from-pi-install.md)                                    | Load the Pi SDK from Pi's install outside Pi                            | Proposed              | 2026-10-01 |
| [022](022-login-item-keeps-newest-copy.md)                                   | The login item keeps the newest OMMS copy                               | Superseded by ADR-018 | 2026-10-02 |
| [023](023-wait-for-pi-test-background-calls.md)                              | Wait for Pi test background calls                                       | Proposed              | 2026-10-02 |
| [024](024-status-command-stdout-first-run.md)                                | Keep the first-run config message off the status command's stdout       | Proposed              | 2026-10-02 |
| [025](025-claude-plugin-test-runs-whole-folder.md)                           | Run the Claude Code mod test from a small plugin folder                 | Proposed              | 2026-10-02 |
| [026](026-windows-test-failures-reached-the-release.md)                      | Windows test failures reached the release smoke                         | Proposed              | 2026-10-03 |
| [027](027-claude-plugin-uses-explicit-https.md)                              | Fetch the Claude plugin through explicit HTTPS                          | Accepted              | 2026-10-04 |
| [028](028-test-shutdown-state-and-child-deadlines.md)                        | Test shutdown state and give nested tests separate deadlines            | Proposed              | 2026-10-04 |
| [029](029-wait-for-backfill-test-child-cleanup.md)                           | Wait for backfill test children to finish cleanup                       | Accepted              | 2026-10-04 |
| [030](030-intermittent-bun-rename-failure.md)                                | Investigate an intermittent Bun rename failure                          | Proposed              | 2026-10-04 |
| [031](031-pause-catch-up-test-after-first-model-call.md)                     | Pause the catch-up test after the first model call                      | Accepted              | 2026-10-04 |
| [032](032-recheck-npm-after-release-approval.md)                             | Recheck npm after release approval                                      | Accepted              | 2026-10-04 |
| [033](033-limit-opencode-profile-input-by-utf8-bytes.md)                     | Limit OpenCode profile input by UTF-8 bytes                             | Accepted              | 2026-10-04 |
| [034](034-retry-windows-start-lock-hard-links.md)                            | Retry Windows start-lock hard links                                     | Accepted              | 2026-10-05 |
| [035](035-bound-claude-budget-test-processes.md)                             | Bound Claude budget test processes                                      | Proposed              | 2026-10-05 |
| [036](036-restart-waits-for-its-own-copy.md)                                 | Restart waits for its own copy                                          | Proposed              | 2026-10-06 |
| [037](037-skip-slow-tests-on-windows.md)                                     | Skip slow tests on Windows                                              | Proposed              | 2026-10-07 |
| [038](038-resume-release-approval-after-npm.md)                              | Resume the release approval after npm shows the version                 | Proposed              | 2026-10-07 |
| [039](039-publish-complete-cross-process-write-locks.md)                     | Publish complete cross-process write locks                              | Proposed              | 2026-10-07 |
| [040](040-workflows-collapse-into-one-entry.md)                              | Workflows collapsed into one entry                                      | Proposed              | 2026-10-09 |
| [041](041-normalise-profile-category-spellings.md)                           | Normalise profile category spellings                                    | Superseded by TDR-042 | 2026-10-09 |
| [042](042-prefer-readable-profile-category-labels.md)                        | Prefer readable profile category labels                                 | Accepted              | 2026-10-09 |
| [043](043-honour-profile-pause-and-bound-conflict-checks.md)                 | Honour profile pause and bound conflict checks                          | Accepted              | 2026-10-09 |
| [044](044-category-cleanup-threshold-and-model-pace.md)                      | Category cleanup threshold and model pace                               | Accepted              | 2026-10-13 |
| [045](045-claude-code-module-loading-and-tool-placement.md)                  | Claude Code module loading and tool placement                           | Proposed              | 2026-10-13 |
| [046](046-handle-incomplete-experiment-http-responses.md)                    | Handle incomplete experiment HTTP responses                             | Accepted              | 2026-10-10 |
| [047](047-category-cleanup-apply-after-learning.md)                          | Category cleanup applies after profile learning                         | Accepted              | 2026-10-15 |
| [048](048-category-cleanup-reuses-model-answers.md)                          | Category cleanup reuses model answers between previews                  | Accepted              | 2026-10-15 |
| [049](049-category-cleanup-tests-use-shared-windows-cleanup.md)              | Category cleanup tests use the shared Windows cleanup                   | Accepted              | 2026-10-15 |
| [050](050-profile-saves-lost-to-stale-learning-copy.md)                      | Profile saves lost to a stale learning copy                             | Accepted              | 2026-10-16 |
| [051](051-ai-cleanup-timeout-on-large-selections.md)                         | AI Cleanup timed out on large selections                                | Accepted              | 2026-10-17 |
| [052](052-item-matching-breaks-when-a-save-rewrites-a-category-spelling.md)  | Item matching broke when a save rewrote a category spelling             | Accepted              | 2026-10-17 |
| [053](053-windows-smoke-could-not-remove-its-scratch-home.md)                | The Windows package smoke could not remove its scratch home             | Accepted              | 2026-10-17 |
| [054](054-tag-matching-boosted-short-tags-and-untagged-memories.md)          | Tag matching boosted short tags and untagged memories                   | Accepted              | 2026-10-18 |
| [055](055-opencode-saved-private-text-that-profile-learning-could-quote.md)  | OpenCode saved private text that profile learning could quote           | Accepted              | 2026-10-18 |
| [056](056-profile-dialog-lost-focus-and-ran-left-to-right-in-arabic.md)      | The profile evidence dialog lost focus and ran left to right in Arabic  | Accepted              | 2026-10-18 |
| [057](057-count-on-an-external-content-fts-table-reads-the-content-table.md) | COUNT(*) on an external-content FTS table reads the content table       | Accepted              | 2026-10-18 |
| [058](058-update-button-npm-found-no-node-in-a-login-item.md)                | The update button's npm found no node in a login item                   | Accepted              | 2026-10-28 |
| [059](059-skill-proposal-lists-read-large-columns.md)                        | Skill proposal lists read the large columns                             | Accepted              | 2026-10-31 |
| [060](060-opencode-tui-plugin-surface-for-visible-recall.md)                 | OpenCode 2.2.5 TUI plugin surface for visible recall                    | Accepted              | 2026-11-03 |
| [061](061-opencode-removes-a-keymap-command-with-its-component.md)           | OpenCode removes a keymap command with the component that registered it | Accepted              | 2026-11-03 |
| [062](062-pi-widget-surface-for-visible-recall.md)                           | Pi 1.4.0 widget surface for visible recall                              | Accepted              | 2026-11-03 |
| [063](063-profile-cold-buffers-followed-a-storage-switch.md)                 | Profile cold buffers followed a storage switch                          | Accepted              | 2026-11-06 |
| [064](064-host-icons-lived-in-the-active-space-folder.md)                    | Host icons lived in the active space folder                             | Accepted              | 2026-11-06 |
| [065](065-windows-home-paths-are-scrubbed-before-posix-paths.md)             | Windows home paths are scrubbed before POSIX paths                      | Accepted              | 2026-11-06 |
| [066](066-transfer-preview-ran-vector-extract-on-a-null-tags-vector.md)      | Transfer preview ran vector_extract on a NULL tags vector               | Accepted              | 2026-11-06 |
| [067](067-import-routes-enforce-the-web-servers-missing-body-cap.md)         | Import routes enforce the web server's missing body cap                 | Accepted              | 2026-11-06 |
| [068](068-the-claude-recall-parser-fixes-the-space-attribute-order.md)       | The Claude recall parser fixes the space attribute order                | Accepted              | 2026-11-06 |
| [069](069-the-claude-memory-tool-routes-space-flags-to-the-space-command.md) | The Claude memory tool routes space transfer flags to the space command | Accepted              | 2026-11-07 |
| [070](070-the-pi-recall-row-parser-rejected-the-space-attribute.md)          | The Pi recall row parser rejected the space attribute                   | Accepted              | 2026-11-07 |
| [071](071-opencode-update-live-check-findings.md)                            | The live check of the OpenCode update found four faults                 | Accepted              | 2026-11-07 |
| [072](072-web-app-handover-left-the-port-empty.md)                           | The web app handover left the port empty and the global install behind  | Accepted              | 2026-11-08 |
| [073](073-text-recall-missed-memorisations-behind-the-ann-candidates.md)     | Text recall missed memorisations behind the ANN candidates              | Accepted              | 2026-11-10 |
| [074](074-memorisation-confidence-scores-were-flattened.md)                  | Memorisation confidence scores were flattened by the shared tag         | Accepted              | 2026-11-10 |
| [075](075-claude-code-live-checks-ran-the-global-cli-copy.md)                | Claude Code live checks ran the global CLI copy                         | Accepted              | 2026-11-10 |
| [076](076-memory-replace-imported-the-vector-writes-module-directly.md)      | memory-replace imported the vector writes module directly               | Accepted              | 2026-11-10 |
| [077](077-ordinary-search-missed-normal-memories-behind-memorisations.md)    | Ordinary search missed normal memories behind memorisations             | Accepted              | 2026-11-10 |
| [078](078-opencode-importer-missed-v2-session-tables.md)                     | The OpenCode importer missed the V2 session tables                      | Proposed              | 2026-11-11 |
| [079](079-untagged-memories-scored-below-the-search-threshold.md)            | Untagged memories scored below the search threshold                     | Proposed              | 2026-11-11 |
| [080](080-inherit-failed-without-opencode-model-json.md)                     | `inherit` failed when OpenCode had no model.json                        | Proposed              | 2026-11-11 |
| [081](081-web-memory-edit-takes-the-scope-write-lock.md)                     | Web memory edit takes the scope write lock                              | Proposed              | 2026-11-16 |
| [085](085-editing-a-memory-dropped-its-pin.md)                               | Editing a memory dropped its pin                                        | Proposed              | 2026-11-17 |
| [086](086-concurrent-global-installs-left-empty-dependency-folders.md)       | Concurrent global installs left empty dependency folders                | Proposed              | 2026-11-17 |
| [087](087-a-test-web-app-half-wrote-the-real-global-install.md)              | A test web app half-wrote the real global install                       | Proposed              | 2026-11-17 |
| [088](088-vacuum-into-doubled-the-vector-index-metadata.md)                  | VACUUM INTO doubled the vector index metadata                           | Proposed              | 2026-11-19 |
| [089](089-a-running-web-app-reported-the-version-on-disk.md)                 | A running web app reported the version on disk                          | Proposed              | 2026-11-18 |
| [090](090-opencode-start-up-provider-list-was-incomplete.md)                 | OpenCode's start-up provider list was incomplete                        | Proposed              | 2026-11-19 |
| [091](091-saved-profile-batches-are-recorded-in-the-profile-database.md)     | Saved profile batches are recorded in the profile database              | Proposed              | 2026-11-20 |
| [092](092-openrouter-ignores-deepseek-thinking.md)                           | OpenRouter ignores DeepSeek's thinking field                            | Proposed              | 2026-11-20 |
| [093](093-memories-page-paired-on-the-wrong-prompt-id.md)                    | The Memories page paired on the wrong prompt ID                         | Accepted              | 2026-11-21 |
| [094](094-file-locks-misread-a-lock-in-transit.md)                           | File locks misread a lock in transit                                    | Accepted              | 2026-11-23 |
| [095](095-antigravity-live-check-findings.md)                                | Antigravity live check findings                                         | Accepted              | 2026-11-29 |
| [096](096-usage-breakdowns-join-shared-uses-cte.md)                          | Usage breakdowns join back to the shared uses CTE                       | Accepted              | 2026-12-03 |
| [097](097-archived-folder-skipped-and-hidden-from-hosts.md)                  | The archived folder is skipped by OMMS and hidden from host loaders     | Accepted              | 2026-12-03 |
| [098](098-recharts-zero-bar-and-stacked-total-labels.md)                     | Recharts zero-value bars drop LabelList on stacked and pipeline charts  | Accepted              | 2026-12-03 |
| [099](099-login-item-self-restart-sigterm-and-handoff-takeover.md)           | Login-item self-restart SIGTERM and fast handoff takeover               | Accepted              | 2026-12-03 |
| [100](100-workflow-loop-skill-live-harness-verification.md)                  | Workflow loop-skill live harness verification in a scratch HOME         | Accepted              | 2026-12-03 |
| [101](101-antigravity-mcp-and-hook-parity-live-findings.md)                  | Antigravity MCP and hook parity live findings                           | Accepted              | 2026-12-04 |
| [102](102-recorded-skill-paths-follow-moved-skills.md)                       | Recorded skill paths follow a skill that moved inside a watched folder  | Accepted              | 2026-12-04 |
| [103](103-profile-block-without-memory-match.md)                             | Profile block no longer gated on memory search                          | Accepted              | 2026-12-14 |
| [104](104-synchronous-claude-stop-hook-for-headless-capture.md)              | Make the Claude Code Stop hook synchronous for headless capture         | Accepted              | 2026-12-14 |

## Status values

- **Proposed**: Under discussion.
- **Accepted**: Agreed and active.
- **Superseded**: Replaced by a later TDR.
- **Deprecated**: No longer relevant.

Once a TDR is **Accepted**, supersede its decision with a new TDR rather than editing it.
