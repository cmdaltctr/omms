# User preferences

Learned user preferences carry your standing rules — such as "use British spelling in documentation" or "add a `Tested with:` line to commit messages" — into every project and every host. OMMS learns rules from your own corrections, stores them in one editable Markdown file per [memory space](memory-spaces.md), and injects confirmed rules as instructions in a `<user-preferences>` block.

The feature is **on by default**. It complements the existing `<user_profile>` block rather than replacing it:

- **`<user-preferences>`** holds standing rules framed as instructions, with an explicit candidate → confirmed → retired lifecycle.
- **`<user_profile>`** keeps habits, patterns, workflows and background context framed as background information, with its existing 25% share of `<omms-retrieval>` and separate 10-prompt learning pass. The two stores do not synchronise or migrate items between them. (As a companion fix, `<user_profile>` is also injected when memory search returns no match; see [TDR-103](../tdr/103-profile-block-without-memory-match.md).)

See [ADR-068](../adr/068-learned-user-preferences.md) for the architecture and experimental background.

## Where the files live

OMMS keeps up to three files in the active memory space's folder (`~/.omms/data/` for the Default space, or `~/.omms/spaces/<id>/` for another space):

- **`user-preferences.md`** — the rules file (the source of truth, editable by hand).
- **`user-preferences-evidence.jsonl`** — one JSON event per line recording support, confirmation, contradiction and manual web UI changes. Never holds raw prompts.
- **`user-preferences-state.json`** — processed message keys (at most 5,000, oldest dropped) and per-session Git baselines (at most 200, oldest dropped).

A transient cross-process lock file lives at `.write-locks/user-preferences.lock` inside the space folder during writes.

- **Never inside a project folder.** Even when a project config sets `storagePath`, learned user preferences stay in the active space's folder resolved from `~/.omms/spaces.json` and the global `storagePath`.
- **Clean per space.** Switching to a new memory space starts with no injected preferences and leaves the Default space's files untouched.
- **No files created when off.** When `userPreferences` is `false` (or `autoCaptureEnabled` is `false`), OMMS writes no baseline or state file.
- **Backups, export and transfer.** Space backups copy all three `user-preferences*` files with checksums while skipping `.write-locks/`, `.lock` and `.tmp` files. Space export includes scrubbed preferences only with `--include-profile`. Space transfer copies memories only, and importing preferences from an export file is deferred to a follow-up. See [Memory spaces](memory-spaces.md).

## File format

`user-preferences.md` is a plain Markdown file you can open and edit in any editor:

```markdown
# User preferences

Preferences learned from what you wrote. Edit or delete any line.
Only the items under "Confirmed" are sent to the agent.

## Confirmed

- [p1] Use British spelling in documentation (support: 2 sessions)

## Candidates

- [p2] Keep commit subjects under 72 characters (support: 1 session)

## Retired

- [p3] Add a Tested with line to every commit message (support: 2 sessions)
```

How OMMS reads and preserves your edits:

- **Sections define state.** Moving a line between `## Confirmed`, `## Candidates` and `## Retired` changes its state on the next read.
- **Lines without an ID.** Adding a plain bullet such as `- Keep commit subjects under 72 characters` under `## Confirmed` works; OMMS assigns the next free `pN` ID on its next write, skipping every ID already recorded in `user-preferences-evidence.jsonl`.
- **Safe parsing.** Lines outside the three sections and lines that are not `-` or `*` list items are ignored and never crash reads. Uppercase `[PN]` IDs normalise to lowercase `[pN]`. If an ID appears twice, the first line keeps it and the later copy receives a fresh ID.
- **IDs are never reused.** Deleting a line by hand leaves its past evidence ignored; if you state the same rule later, OMMS starts a new candidate with a new ID and 1 session of support.
- **Concurrent writes.** Every write acquires `.write-locks/user-preferences.lock` (reclaiming stale locks from dead processes, with a 5-second timeout), re-reads the files, applies its change, writes to a temporary `*.tmp` file and renames it atomically. A hand edit saved while a learning call is in flight is kept, and concurrent writes from two hosts both land.

## How rules are learned, confirmed and retired

### Learning step

When both `userPreferences` and `autoCaptureEnabled` are on, each host runs the shared preference-learning step after a settled turn that has unprocessed user messages:

- **OpenCode V2:** after idle capture, reading user messages from `ctx.session.context` (skipping `synthetic`, `system` and internal prompts, and skipping OMMS internal sessions).
- **Pi:** on `agent_settled`, reading user messages from the active session branch.
- **Claude Code and Antigravity:** inside the web app's `Stop` capture queue, reading the full ordered list of settled user messages from the parsed transcript, ignoring the persistent capture cursor and running independently of embedding readiness or memory capture counts.

Model selection follows the live-model order in [Configuration: Choosing the model](../start/configuration.md#choosing-the-model):

1. OpenCode V2 and Pi: configured host model (`opencodeProvider`/`opencodeModel` or `piProvider`/`piModel`), then external API (`memoryModel`, `memoryApiUrl`, `memoryApiKey`), then session model.
2. Claude Code and Antigravity: external API only (hooks cannot call the host's session model).

When no model is available, OMMS makes no call, logs one metadata line and leaves the turn unprocessed. A model error, timeout or lock timeout never throws into the host and never blocks capture, profile learning or the `memory` tool; the turn's messages stay unprocessed so the next settled turn retries them.

Before calling the model, OMMS removes `<private>` text (skipping fully private messages), closed `<user-preferences>` and `<omms-retrieval>` blocks, and quoted material (`<issue>`, `<problem_statement>`, `<bug>`, `<error>`, `<traceback>`, `<quote>`, fenced code including unclosed fences, and Markdown blockquotes with lazy continuation lines), and skips trivial prompts. Each message is wrapped in `<user_message>` tags (with inner closing tags escaped) and labelled strictly as data. Model replies must match a strict single-key JSON schema (`supports`, `contradicts`, or single-line `new` of 1 to 200 characters without control characters, at most 20 items); any invalid reply changes nothing and marks the messages processed.

### Confirmation and independent sessions

- Supporting a live item (either by ID or by `new` text matching after trimming, collapsing spaces, dropping trailing `.` or `!` and lower-casing) adds at most **one support per item per session**.
- Supporting a retired item starts a **new candidate** with a new ID; the retired item stays under `## Retired`.
- A candidate becomes **Confirmed** once at least `userPreferencesConfirmSessions` (default `2`) distinct sessions support it and that many of those sessions are **pairwise independent**:
  - Two sessions with non-empty changed-file sets are independent when they share no file. Each file is identified by canonical project path (the resolved Git repository root via `git rev-parse --show-toplevel`, or `realpath` of the folder outside Git) plus its repo-relative path.
  - A session with an empty changed-file set (such as a chat-only session or a non-Git folder) is independent only of sessions in a **different** canonical project. Two chat-only sessions in `/repo` and `/repo/web` share the same canonical repository root and keep the rule as a candidate until another project confirms it.

OMMS tracks changed files using a per-session Git baseline recorded at session start (or lazily before Turn 1 when needed) while `userPreferences` and `autoCaptureEnabled` are on:

- Files already dirty before the session started are ignored unless their size or modification time changes during the session.
- Files committed during the session are counted (including repositories with an unborn `HEAD` at session start).
- Each Git call has a 3-second timeout; a non-Git folder, timeout or Git failure yields an empty changed-file set and learning continues.

### Immediate retirement and the contradiction guard

When you explicitly tell the agent to stop, drop or reverse a rule, a single `contradicts` reply retires the item immediately from any state (moving it to `## Retired` and recording its `previousState` in the evidence log). Retired items are never injected.

`userPreferencesGuard` protects against false retirements from pasted issues or task descriptions. It has two modes (there is no `off` mode):

- **`full` (default):** strips quoted material, instructs the model that only explicit unquoted reversals count, and keeps a `contradicts` entry only when a sentence of your unquoted prose contains an English reversal cue (`stop`, `don't`, `do not`, `no longer`, `never`, `drop`, `remove`, `changed my mind`, and similar phrases). If any live (non-retired) item is named in a reversal sentence by a keyword of 4 or more characters (excluding common stop words), only contradictions targeting named live items pass.
- **`strip`:** strips quoted material and keeps the prompt instructions, but skips the English reversal-cue and keyword filter.

## How rules are injected on each host

Confirmed items only are injected in file order inside a `<user-preferences>` block:

```text
<user-preferences>
The user stated these standing preferences in earlier sessions. Follow them unless the current request says otherwise.
- Use British spelling in documentation
</user-preferences>
```

- **Token budget:** OMMS adds confirmed items in file order and stops before the block's approximate token count (`ceil(characters / 4)`) exceeds `userPreferencesTokenBudget` (default `400`). It stops rather than skipping ahead to shorter later items. If no confirmed item fits, nothing is injected.
- **Independent of memory search:** injection does not depend on memory search matches, `chatMessage.enabled`, `injectProfile`, `openingContext` or whether the prompt is private. It works immediately in a brand-new repository with zero memories.
- **Priority over memories:** whenever combined with `<omms-retrieval>`, `<user-preferences>` is placed first so host size caps trim memories before rules.
- **Quiet and never re-captured:** `<user-preferences>` draws no recall row on any host, and closed `<user-preferences>` blocks are stripped before memory capture, `user-prompts.db` and `skills.db`.

| Host        | Injection channel                                | Re-send and subagent behaviour                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenCode V2 | `event.system` in the V2 `context` hook          | Sent on every model request of a user session; changes take effect on the next request. Child sessions get the block under `subagentMemory` even when `chatMessage.enabled` is `false` (parent lookup fails closed when `subagentMemory` is `false`).                                                                                                                                                                                   |
| Pi          | `systemPrompt` in `before_agent_start`           | Sent on every turn; changes take effect on the next turn. Child sessions (`OMPS_CHILD=1`) get the block when the OMMS extension is mapped and `subagentMemory` is on.                                                                                                                                                                                                                                                                   |
| Claude Code | `additionalContext` (block first)                | Sent on `SessionStart` (every source); resent on `UserPromptSubmit` when the block's SHA-256 fingerprint changes (stating that it replaces earlier blocks, or sending a one-time revocation when the final rule is retired) or is unknown. `SubagentStart` always prepends the current block on a matched `Agent`/`Task` call under `subagentMemory` without touching the parent session's fingerprint.                                 |
| Antigravity | `systemMessage` on `PreInvocation` (block first) | Sent on the first turn, on a changed or unknown fingerprint (including repeated prompts and a one-time revocation when the final rule is retired), and once after each transcript compaction `CHECKPOINT` (even if `compaction.enabled` is `false` or the session has no saved memories). `PreToolUse` on `invoke_subagent` always prepends the current block under `subagentMemory` without touching the parent session's fingerprint. |

For Claude Code and Antigravity, the web app keeps the per-session fingerprint map in memory (bounded to 500 sessions and cleared on memory space switches). An unknown session counts as changed, so a web app restart or space switch sends at most one fresh copy.

## Editing, restoring and clearing preferences

### Edit by hand

Open `user-preferences.md` in your active space folder (`~/.omms/data/user-preferences.md` for Default) and edit, reorder, move between sections, or delete lines directly. Changes apply on the next turn or request.

### Web UI

Open the web app (default `http://127.0.0.1:4747`), go to **User profile**, and switch to **User preferences** (`/user-preferences`).

- Lists all rules in three groups: **Confirmed**, **Candidates** and **Retired**, with each rule's support count.
- **Evidence** opens the recorded events for an item: event kind, date, session, project and preference sentence.
- **Add preference** adds a new rule directly under **Confirmed** (single line, 1 to 200 characters, no control characters).
- **Edit** updates a rule's text while keeping its ID and state.
- **Confirm** promotes a candidate to Confirmed immediately.
- **Retire** moves a Confirmed or Candidate rule to Retired and records its `previousState`.
- **Restore** returns a Retired rule to the `previousState` recorded on its last retirement event (so hand-added and hand-promoted Confirmed rules return to Confirmed; if an older event lacks `previousState`, Restore falls back to checking earlier confirm or manual-add events).
- **Delete** permanently removes the rule from `user-preferences.md` and deletes its entries from `user-preferences-evidence.jsonl`.

Manual web UI actions write a `manual` evidence event (with empty `projectPath`) that never counts towards session support.

### Terminal (CLI)

To inspect the active space's preferences read-only from a shell:

```bash
om-memory-system preferences
om-memory-system preferences --json
```

The command prints the file path and grouped items without creating or modifying any files. See [CLI reference: User preferences](cli.md#user-preferences). There is no `memory` tool mode for user preferences in this release.

### Clear all learned preferences and evidence

- **In a non-Default space:** deleting the space on the **Spaces** page removes its folder and files after creating a verified backup.
- **In the Default space (or to clear without deleting the space):**
  - Delete individual rules using **Delete** in the web UI (which removes both the line and its evidence), **or**
  - Remove all three files in the space folder (`~/.omms/data/` for Default, or `~/.omms/spaces/<id>/` for another space):

```bash
rm -f ~/.omms/data/user-preferences.md \
      ~/.omms/data/user-preferences-evidence.jsonl \
      ~/.omms/data/user-preferences-state.json
```

Removing all three files clears every rule, its evidence log, its ID history and the processed-message/baseline state. Avoid removing them while a session turn is actively writing, or pause sessions briefly first.

## Settings

Edit these four keys in `~/.config/omms/omms.jsonc` or on the Settings page's **User preferences** card (always visible regardless of profile count). See [Configuration: User preferences](../start/configuration.md#user-preferences).

| Setting                          | Default  | Accepted values                    | Scope                                                         |
| -------------------------------- | -------- | ---------------------------------- | ------------------------------------------------------------- |
| `userPreferences`                | `true`   | `true` or `false`                  | Global; a project config may set `false` only (never `true`). |
| `userPreferencesConfirmSessions` | `2`      | Whole numbers from `2` to `10`     | Global only.                                                  |
| `userPreferencesTokenBudget`     | `400`    | Whole numbers from `100` to `2000` | Global only.                                                  |
| `userPreferencesGuard`           | `"full"` | `"full"` or `"strip"`              | Global only.                                                  |

- When `userPreferences` is `false`, OMMS neither learns nor injects preferences and leaves existing files untouched.
- A project config (`.opencode/omms.jsonc`) can set `"userPreferences": false` to turn preferences off for that project, but cannot turn them on or change the other three keys (ignored values are logged by key name).
- An out-of-range or wrong-type global value is reported as a config problem and falls back to its default.

## Known limits and evidence status

Please treat the following limits as part of the current design:

- **Guard limits (`userPreferencesGuard: "full"`):**
  - **English cues only:** the reversal cue list matches English phrasing only. A reversal written in another language, or an indirect reversal without a cue word, will not retire an item automatically — retire it by hand in `user-preferences.md` or in the web UI.
  - **The no-item gap:** when a sentence of your unquoted prose contains an English reversal cue (such as "don't do that any more") but names no keyword of any live item, `full` lets every `contradicts` entry returned by the model pass. If a false retirement happens, **Restore** in the web UI puts the rule back in one click.
  - **Offline measurement only:** live experiment runs used no contradiction guard. The `full` guard was measured only in an offline replay with one model (DeepSeek V4.1 Flash), where it produced 0 false retirements across 1,820 tries and recalled 0 of 60 cue-free indirect reversals. It has not yet been measured in live sessions.
- **Known scoping limit:** every confirmed rule is injected into **every project** in the active memory space regardless of programming language or tool stack. For example, a Python-specific rule confirmed in one repository is also injected in a TypeScript repository in the same space. Until language- or tool-scoped rules ship as a follow-up (see `docs/proposals/paper-b-scoped-user-preferences.md`), either keep rules stack-agnostic, name the language inside the rule itself (for example "In Python, use `pytest`"), or separate workspaces with [memory spaces](memory-spaces.md).
- **Untested Claude Code and Antigravity channels:** Claude Code (`additionalContext`) and Antigravity (`PreInvocation` `systemMessage`) deliver `<user-preferences>` as conversation context rather than through the host system prompt. Experiments 29 to 31 did not test either channel (Experiment 31 Study E used `--append-system-prompt`, which shipped hook plugins cannot use). Experiment 32 is planned to measure the Claude Code route against the released version.
- **Experiment scope:** Experiments 29 to 31 used simulated users, explicit checkable rules and Python repositories only; empty changed-file sets were not exercised.

## Privacy and logging

- **Private tags:** text inside `<private>` tags is removed before any preference-learning model call, storage or injection; fully private messages, model-returned `new` items and hand-edited confirmed items are skipped.
- **Prompt isolation:** injected `<user-preferences>` and `<omms-retrieval>` blocks and quoted issue/code/blockquote text are stripped before learning (after `<private>` redaction), and external-API preference calls use an ephemeral in-memory session store rather than writing transcripts to `ai-sessions.db`. Closed `<user-preferences>` blocks are also stripped before memory capture, `user-prompts.db` and `skills.db`.
- **Metadata-only logs:** `~/.omms/omms.log` records host names, status codes, counts and item IDs only — never user prompts, model replies or preference sentences.
- **Local paths in evidence:** `user-preferences-evidence.jsonl` stores local canonical project paths and repo-relative changed-file paths so OMMS can verify independent sessions across repositories. Those files stay in the space folder (never in a repository). When you export a space with `--include-profile`, OMMS drops fully private items, scrubs `<private>` text, home paths (`~`) and email addresses (`<email>`), replaces non-empty project paths with a `projectTag` (omitted on manual events), and drops changed-file names and session IDs.

## See also

- [Configuration: User preferences](../start/configuration.md#user-preferences)
- [Using memory: Host differences](../start/using-memory.md#host-differences)
- [CLI reference: User preferences](cli.md#user-preferences)
- [Memory spaces](memory-spaces.md)
- [ADR-068: Learned user preferences](../adr/068-learned-user-preferences.md)
- [TDR-103: Profile block no longer gated on memory search](../tdr/103-profile-block-without-memory-match.md)
