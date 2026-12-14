# Using memory day to day

You do **not** need to ask your agent to "remember" things. With the default
settings, memory builds up as you work.

## Typical daily flow

1. Install OMMS (see [Set up](../../README.md#set-up)) and restart your agent.
2. Optionally, choose the model for automatic capture. See
   [Choosing the model](configuration.md#choosing-the-model).
   - With nothing set, capture uses the session's own model.
   - To pin a model, set `opencodeProvider` and `opencodeModel` (Pi:
     `piProvider` and `piModel`).
   - To use an external API, set `opencodeModel` (Pi: `piModel`) to
     `"external"`.
3. Work normally. Capture runs when an OpenCode session goes idle or a Pi turn
   settles. On Claude Code and Antigravity, it runs when a turn ends. It stores
   the useful technical context.
4. OMMS adds relevant memories to the agent's context by itself. By default
   a host adds only what the prompt needs:
   - On OpenCode v2, Pi, Claude Code and Antigravity, every prompt runs a semantic search of
     the project memory. The matches go in an `<omms-retrieval>` section, never
     in a chat message. Nothing is added before your first prompt.
     In the OpenCode terminal TUI, Pi's interactive terminal and Claude Code,
     each recall also shows as a fold row. See
     [OpenCode adapter: Recall rows](../hosts/opencode-adapter.md#recall-rows),
     [Pi adapter: Recall rows](../hosts/pi-adapter.md#recall-rows) and
     [Claude Code adapter: Recall rows](../hosts/claude-code-adapter.md#memory-tool-and-recall-rows).
     In Antigravity, when `visibleRecall` is on, each recall renders an inline
     Markdown summary (`metadata.user_markdown`, non-collapsible in the CLI);
     see [Antigravity adapter: Recall, visible summaries, and compaction restore](../hosts/antigravity-adapter.md#recall-visible-summaries-and-compaction-restore).
   - Optional: set `openingContext` to `true` to add the memories that match
     `openingContextQuery` to the first message of a new session, on every
     host. See [Configuration: Memory injection](configuration.md#memory-injection).
   - Subagents get the memories that match their task (`subagentMemory`, on by
     default): OpenCode v2 runs its prompt hook in child sessions, Claude Code
     uses `SubagentStart`, Antigravity rewrites `invoke_subagent`'s `Prompt`
     through `PreToolUse`, and Pi children get them when their agent maps the
     OMMS extension in om-pi-subagents.
   - After compaction on all four hosts, and after a resume on OpenCode v2, Pi
     and Claude Code, the session's own memories are put back as a short
     reminder (`compaction.enabled`). On Antigravity, restore triggers after a
     compaction `CHECKPOINT`; resuming with `agy -c` without compaction writes
     no `CHECKPOINT`.
   - The added memories are the closest matches only. Their header tells the agent to search the full store. See [When agents search memory](#when-agents-search-memory).
   - Search matches by meaning and by exact words. A memory that contains a word from your prompt (an identifier such as `ADR-023`, a tool name, a tag) gets a small score bonus, set by `keywordBoost`. See [Keyword matching](configuration.md#keyword-matching). No extra model call is made. The Memory page can switch to an experimental rank fusion mode: see [Memory page: Keyword matching](../web-ui/web-ui-memory.md#keyword-matching).
   - The profile block in that section also follows the prompt. About half of the preferences, patterns and workflows are the ones closest to the prompt. The rest are the usual top items, so the block is not the same for every prompt. When `injectProfile` is on and the profile has items, `<user_profile>` is still added even when memory search finds no matching memories (with no recall row; see [TDR-103](../tdr/103-profile-block-without-memory-match.md)).
   - Separately, confirmed standing rules from the active memory space's `user-preferences.md` are injected as instructions in a `<user-preferences>` block on every host, even in a new repository with no saved memories or when `chatMessage.enabled` is `false`. See [User preferences](../features/user-preferences.md).
5. Browse or edit memories in the web UI at `http://127.0.0.1:4747`.
6. Use the `memory` tool to store or find something at once. See
   [The memory tool](#the-memory-tool).

## Automatic and manual memory

| Approach                                               | When it runs                                       | What you do                                                                                |
| ------------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **Auto-capture** (`autoCaptureEnabled: true`, default) | After conversation turns, when the session is idle | Nothing. Capture is automatic.                                                             |
| **Manual** `memory` tool and commands                  | When you ask                                       | `add`, `search`, `list`, `profile`, `forget`, `list-shards`, `migrate`, `export`, `import` |

- Manual `search`, `add` and `list` work even when capture has no model set
  up.
- Capture and user profile learning need a model that can return structured
  or tool-call output.

## Memory or AGENTS.md

| Keep in **memory**                                          | Keep in **AGENTS.md** or other fixed docs               |
| ----------------------------------------------------------- | ------------------------------------------------------- |
| Project decisions, bug patterns, "we tried X and it failed" | Stable rules and workflows that rarely change           |
| User preferences found over many sessions                   | Coding conventions and process that always apply        |
| Facts that should follow you across chats                   | Instructions every agent must see, whatever it searches |

A simple rule: put lasting project instructions in AGENTS.md. Let memory hold
context that grows from real work.

## How auto-capture works

- After each turn, a background model call summarises the technical work and
  saves it as a memory.
- It skips greetings and chat with no technical content.
- You do not need a special prompt.
- The model it uses is set as in
  [Choosing the model](configuration.md#choosing-the-model). With nothing set,
  it uses the session's own model.

### When capture fails

- If the capture model cannot be reached (network error, timeout, rate limit or
  server error), OMMS keeps the turn and tries again later. Both hosts first
  make quick retries within the turn: up to `autoCaptureMaxRetries` tries
  (default 3), 2 and 4 seconds apart.
- Retries start when a session starts and after the next successful capture.
  The waits grow from 1 minute to 12 hours.
- Each host retries only its own turns, with its current capture model.
- Waiting turns are deleted after `captureRetryRetentionHours` (72 hours by
  default). See [Capture retry queue](configuration.md#capture-retry-queue).
- A bad key, a bad request or a bad model reply is not retried. Fix the cause,
  then run a manual history import for that session. Also run one if a turn
  waited longer than the retention, or if you turned the queue off.

## User profile

The **user profile** is a separate summary of how you like to work, such as
preferences and habits. It covers all your projects. For standing rules injected
as instructions across every project (with confirmation and retirement), see
[User preferences](../features/user-preferences.md) — the two stores are kept
separate.

- It updates on an interval, `userProfileAnalysisInterval`. The default is
  every 10 analysed prompts.
- You can see it in the web UI's profile view, or read it with
  `memory({ mode: "profile" })`.
- You do not fill it in by hand. Profile learning fills it when a model is
  ready.
- Each prompt shows only some items. Half of the slots go to the items closest
  to the prompt, and the other half keep the usual order. The prompt vector is
  reused from the memory search, so this adds no embedding call.

How profile learning behaves:

- OpenCode, Pi, Claude Code and Antigravity run the same learning pass. Only the model and the moment the pass starts differ by host. The same prompts and settings give the same profile on every host.
- Pi records each settled prompt in the prompt store, as OpenCode, Claude Code and Antigravity do. Text inside `<private>` is removed first.
- A pass claims its batch of prompts before the model call. A second pass, or a catch-up run, does not take a claimed prompt. A failed pass releases its claim. A claim older than 10 minutes counts as released.
- A live pass reads the waiting prompts of the last 7 days, newest first. When none are recent, it reads the oldest. A large backlog from a history import therefore does not delay your recent prompts.
- Trivial prompts are marked as learned with no model call. A prompt is trivial when its trimmed text is under 20 characters and has fewer than three words, for example `yes go`. `use bun not npm` has four words, so OMMS keeps it. Trivial prompts do not count toward `userProfileAnalysisInterval`.
- A profile call to the external API has its own time limit of 120 seconds. Captures keep `autoCaptureIterationTimeout` (default 30 seconds).
- A failed pass writes one log record with the host and a reason code. The record holds no prompt, reply, or key.
- After a failure, that process starts no profile pass for 10 minutes. Capture continues. A success clears the wait. A restart also clears it.
- When no user email is known (no `userEmailOverride` and no git `user.email`), the pass learns into a profile with the id `unknown`. A later email starts a second profile. Merge the two in [Profiles in Settings](../web-ui/web-ui-settings.md#profiles).
- Every reply is checked against the profile schema before the merge. A reply that fails the check fails the pass with the reason `invalid-reply`. The profile does not change and the prompts stay waiting.
- When the OpenCode or Pi host model fails and the external API is fully configured, the pass repeats the call through the external API. The host shows the warning **Using fallback provider**.
- With the external API behind it, the host model call has a time limit of 120 seconds. A host model that does not reply in that time also falls back. The external API call then gets its own 120 seconds.
- When a save meets a newer profile version, the pass merges its result into the newer profile and saves again, with no second model call. After three failed saves the prompts stay waiting and the 10-minute wait starts.
- A saved version has the history text "<Host> analysis of N prompts", for example `Pi analysis of 10 prompts`.
- When notices are on, OpenCode and Pi show **User profile updated** with "Analysed N prompts and updated your profile" when the pass ends. Claude Code and Antigravity show the same line on a later prompt (or at session start on Antigravity) as a user-only notice that is never sent to the model.

| Reason code      | Meaning                                                      |
| ---------------- | ------------------------------------------------------------ |
| `timeout`        | The model did not reply within the time limit.               |
| `http-<status>`  | The API answered with an HTTP error, for example `http-429`. |
| `no-tool-call`   | The model did not return the profile through a tool call.    |
| `invalid-reply`  | The reply was not a valid profile.                           |
| `not-configured` | The model settings are not complete.                         |
| `error`          | Another error.                                               |

The log message names the host: `OpenCode profile learning failed`, `Pi profile learning failed`, `Claude Code profile learning failed` or `Antigravity profile learning failed`. To find them:

```bash
grep 'profile learning failed' ~/.omms/omms.log | tail
```

### Profile learning settings

Six settings change how the pass behaves. They are global: a project config cannot set them. Change them in the **Profile learning** row on the Memory page, where **Reset to default** restores all six. See [Memory: Profile learning](../web-ui/web-ui-memory.md#profile-learning) and [Configuration: Profile learning](configuration.md#profile-learning).

| Setting                        | Default | What it does                                                                                                      |
| ------------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------- |
| `userProfileWithoutEmail`      | `learn` | With no user email, `learn` learns into the profile `unknown`. `skip` makes no model call and leaves the prompts. |
| `userProfileDecayBeforeMerge`  | `false` | `true` fades old profile items before the analysis and before each save retry.                                    |
| `userProfilePromptDetail`      | `full`  | `full` sends the prompts, a profile summary, guidelines and examples. `prompts-only` sends the numbered prompts.  |
| `userProfileValidationEnabled` | `false` | `true` asks the model to check the top profile items. It needs 5 preferences or more.                             |
| `showUserProfileToasts`        | `true`  | `false` turns off the notice when a pass ends.                                                                    |
| `userProfileDuringCatchUp`     | `learn` | `learn` keeps live passes running during a catch-up run. `pause` stops them until the run ends.                   |

Both input modes are cut to `userProfileMaxContextBytes` (default 32768 bytes). A cut input keeps its start and end, with a truncation marker between them.

### Catch up the profile

Prompts can wait inside OMMS after an import or failed profile pass. To analyse them:

- On **Memory**, select **Analyse waiting prompts** under **Profile learning**. Check the estimate and confirm. See [Memory: Analyse waiting prompts](../web-ui/web-ui-memory.md#analyse-waiting-prompts).
- In a terminal, run `om-memory-system profile-catch-up`. See [CLI: Profile catch-up](../features/cli.md#profile-catch-up).

Catch-up reads waiting prompts oldest first, with 50 eligible prompts per analysis call. It leaves completed history handled. Trivial prompts need no model call. Matching, deduplication and retries can add calls beyond the analysis estimate.

A failed batch stops the run; completed batches stay learned. Resume continues from waiting prompts. A terminal run can take over after the active batch. A second start in the same web app is refused.

### Profile check limits

Each learning pass can check up to three candidate pairs for conflicts and five for duplicates per item type. A negative conflict answer uses the same check budget as a positive answer. Extraction and description updates can make additional model calls.

Pausing an import during profile learning stops it at a batch boundary. Completed batches stay learned.

### Automatic cleanup

OpenCode, Pi, Claude Code and Antigravity clean up the profile by themselves. After a live learning pass takes the count of analysed prompts past a multiple of `userProfileAutoCleanupInterval` (default 500), the host starts a cleanup in the background. It never delays learning or capture.

- The cleanup merges duplicate items and removes items that are too vague to help. It sends the whole profile to the model in batches of up to 100 items.
- It saves what the model proposes. You do not review it. A change is skipped when learning changed one of its items during the run.
- It changes nothing when the model proposes to remove or merge away more than a quarter of the items. The log then says `too-many-changes`.
- Before it saves, OMMS stores the items it changes. **Undo last automatic cleanup** on the Profile page puts them back for 30 days. OMMS deletes older records at its next daily cleanup or web app start. Undo keeps the other memories that OMMS learned or updated after the run. An update to a merged memory is lost, because Undo replaces that memory with its originals.
- History imports, backfills and catch-up runs never start it.
- Turn it off, or change how often it runs, in the **Profile learning** card on the Memory page. See [Memory page: Automatic profile cleanup](../web-ui/web-ui-memory.md#automatic-profile-cleanup). The keys are `userProfileAutoCleanupEnabled` and `userProfileAutoCleanupInterval`. A project config cannot override them.
- A run takes several minutes on a large profile and makes about one model call for every 100 items. On a profile of 2,000 items that is about 20 calls for each run, so the default interval is 500 prompts. On the external API, each call must finish in 60 seconds. A reasoning model can be too slow. See [Web UI: User profile page](../web-ui/web-ui.md#user-profile-page).

The AI Cleanup window on the Profile page still lets you review the changes before they are saved.

### How long profile items stay

Each profile pass removes old items that have little support:

- A preference or pattern is removed when it was last seen more than `userProfileStaleDays` days ago (default 2) and has fewer than `userProfileMinEvidenceForRetention` evidence entries (default 3).
- A workflow is removed when it was last seen more than `userProfileWorkflowStaleDays` days ago (default 30, or `userProfileStaleDays` when that is longer) and was seen fewer than `userProfileMinEvidenceForRetention` times. Its evidence count is used when it is larger.

### How profile categories are matched

Preferences and patterns use a hidden category key: trim the label, lower-case it, replace `_` and `-` with spaces, then collapse spaces. "Communication style", "communication_style" and "Communication Style" share a key. "Communication" and "Communication style" keep different keys. Workflows have no category.

On each save, one visible spelling wins for each key. An existing spelling without `_` or `-` takes priority over separator spellings. OMMS then counts items across preferences and patterns together to choose the most used spelling within that group. If every spelling has separators, the most used wins. Ties prefer a leading capital, then the first seen.

This keeps "Git workflow" when many items use "git-workflow". A lone "Anti-over-engineering" keeps its hyphens because there is no plain alternative.

OMMS replaces `_` with spaces and tidies spacing in the winning label. It capitalises the first letter only when there are no capitals already. "UI/UX" and "OpenSpec conventions" keep their capitals; hyphens stay in the visible label. A blank becomes "General", and `explicit` stays `explicit`.

A manual edit to another spelling of an existing key uses the winning label when saved. This does not support renaming a whole category by editing one item.

Every host's profile prompt lists the 40 most used categories per type, with item counts. The model is asked to reuse those exact names when an observation fits. Rare categories can fall outside this list. Each name is shown in quotes, and the prompt tells the model that the quoted names are stored data, not instructions.

Old spellings are repaired on the next save. To preview a repair at once, run `om-memory-system profile-normalise-categories`. See [CLI: Normalise profile categories](../features/cli.md#normalise-profile-categories).

To join different wordings of one meaning, such as "Execution" and "Direct execution", use the category cleanup on the user profile page or `om-memory-system profile-cleanup-categories`. It groups names by meaning, lets you review each group, and only renames categories. See [CLI: Clean up profile categories](../features/cli.md#clean-up-profile-categories).

Apply works on the profile as it is when you apply, even when learning ran during the preview. A new item that learning added under an accepted name is renamed too. If another save lands at the exact moment of the write, Apply asks you to try again.

The model's answers are saved per group. A new preview asks the model only about new groups and groups that failed before, and keeps each answer for 30 days. It checks a changed set of names again.

After a cleanup, more memories share a category. Profile learning merges two memories in one category at a similarity of 0.8, against 0.9 across categories, so near-duplicates merge more readily. Conflict checks also run only inside one category.

### How workflows are learned

A workflow is a repeatable sequence of at least 3 concrete steps, for example "create a branch, write a failing test, fix, run CI, open a PR". The profile prompt asks every host for this and says that a personality or style summary is not a workflow. A workflow with fewer than 3 non-empty steps is dropped before it is stored. Preferences and patterns in the same reply are kept.

A new workflow joins an existing one only when the two are very similar. Otherwise it is stored as a separate workflow. A match keeps the longer list of steps, and a workflow description is never rewritten into a general summary.

### Rebuild the profile from history

On **Memory**, select **Re-analyse chat history**. It opens a forced profile-only import with User profile selected and Project memories deselected. Choose hosts and scope, list sessions, preview and confirm before model calls. The preset preserves your profile and leaves project memories unchanged.

From a terminal, run the history import with `--force --skip-memories`. Start with a dry run:

```bash
om-memory-system import-pi-history --scope all-projects --force --skip-memories --dry-run
om-memory-system import-pi-history --scope all-projects --force --skip-memories
```

Do the same with `import-opencode-history` and `import-claude-history`. Commands and flags stay unchanged. Each history prompt can be forcibly re-analysed once; later forced runs skip earlier replays. Findings use existing matching and retention rules and can merge into existing items. Re-analysis preserves the profile and does not guarantee more workflows.

[Memory's preview](../web-ui/web-ui-memory.md#analysis-call-estimates) counts eligible non-trivial history and the shared waiting backlog once. Additional matching, deduplication, retries or newly waiting prompts can add calls.

Profile identities still follow git emails. **All hosts** does not merge different emails. Use [Profiles in Settings](../web-ui/web-ui-settings.md#profiles) to choose or merge identities when more than one active profile exists.

## Host differences

OpenCode v2, Pi, Claude Code and Antigravity share one store and one set of settings. These
differences stay, each for a reason. When a new difference appears, add a row
with its reason.

| Capability                            | OpenCode v2                                      | Pi                                                  | Claude Code                                                                        | Antigravity                                                                                                                     | Why                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------- | ------------------------------------------------ | --------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fold or unfold recall rows            | Click the row, or `/omms-recall`                 | `/omms-recall`                                      | Press the row                                                                      | Inline summary (non-collapsible)                                                                                                | Claude Code draws each row inside its reply, and the module handles the press there. Antigravity renders inline Markdown summaries via `metadata.user_markdown` when `visibleRecall` is on; the CLI has no toggle to fold or unfold them.                                                                                                                                                                                |
| In-session history import             | `/memory-import-opencode-history`                | `/memory-import-pi-history`                         | None: automatic backfill or the terminal command                                   | None: automatic backfill or the terminal command                                                                                | The import uses the session model. Claude Code and Antigravity hooks cannot call it, and neither host has an in-session import command.                                                                                                                                                                                                                                                                                  |
| Fold state after a restart            | Kept                                             | Lost                                                | Lost                                                                               | No fold state (inline text stays)                                                                                               | OpenCode offers a TUI store. Pi has no safe store for an extension ([TDR-062](../tdr/062-pi-widget-surface-for-visible-recall.md)). Claude Code holds the fold state for the session only. Antigravity has no fold state because its summaries are plain inline Markdown.                                                                                                                                                |
| Injection with the first message      | First message, when on                           | First message, when on                              | First message, when on                                                             | First message, when on                                                                                                          | Same on all four ([ADR-040](../adr/040-hooks-add-only-what-the-prompt-needs.md)). OpenCode v2 and Pi have no earlier model request.                                                                                                                                                                                                                                                                                      |
| How long an injected section stays    | That prompt's model requests                     | That prompt's agent run                             | In the transcript until a compaction                                               | In the conversation, as a system message                                                                                        | Each host offers a different channel: system context for each request on OpenCode v2, the system prompt for each run on Pi, and `additionalContext` in the transcript on Claude Code. Antigravity keeps an injected system message in the conversation.                                                                                                                                                                  |
| User preferences injection            | `event.system` in `context` hook (every request) | `systemPrompt` in `before_agent_start` (every turn) | `additionalContext` on `SessionStart` + fingerprint change; `SubagentStart` always | `PreInvocation` `systemMessage` on Turn 1, fingerprint change or compaction `CHECKPOINT`; `PreToolUse` `invoke_subagent` always | OpenCode v2 and Pi rebuild the system prompt on each request/turn so `<user-preferences>` is always current. Claude Code and Antigravity inject into conversation context, so they track a per-session SHA-256 fingerprint (up to 500 sessions) and resend only on change or compaction; subagent hooks always prepend without touching the parent fingerprint. See [User preferences](../features/user-preferences.md). |
| Subagent memory                       | Child sessions, for each prompt                  | Only when the agent maps the OMMS extension         | Once, when the subagent starts                                                     | Once, via `PreToolUse` on `invoke_subagent`                                                                                     | OpenCode v2 runs its prompt hook in child sessions. Pi children start with `--no-extensions`. Claude Code reads the task from the parent transcript on `SubagentStart`. Antigravity rewrites `invoke_subagent`'s `Prompt` via `PreToolUse` `overwrite`.                                                                                                                                                                  |
| Subagent rows                         | None                                             | None                                                | None                                                                               | None                                                                                                                            | Recall rows and inline summaries are for your main conversation.                                                                                                                                                                                                                                                                                                                                                         |
| Capture, profile and preference model | Host model, external API, session model          | Host model, external API, session model             | External API only                                                                  | External API only                                                                                                               | Claude Code hooks cannot call the session model. Antigravity hooks cannot call it either. Confirmed `<user-preferences>` injection works without an external API on every host.                                                                                                                                                                                                                                          |
| Memory tool                           | `memory`                                         | `memory`                                            | `mcp__omms__memory`                                                                | `memory` (`omms_tools` MCP server; falls back to `om-memory-system memory`)                                                     | All four hosts expose a native `memory` tool with the same core modes; Antigravity falls back to the terminal command when the MCP tool is absent.                                                                                                                                                                                                                                                                       |
| Skills tool                           | `skills`                                         | `skills`                                            | `mcp__omms__skills`                                                                | `skills` (`omms_tools` MCP server)                                                                                              | All four hosts expose the shared `skills` tool; Claude Code and Antigravity omit terminal-only history (`record-past`) and turn-deletion (`delete-turns`) modes.                                                                                                                                                                                                                                                         |
| In-session notices                    | TUI toasts                                       | UI notifications                                    | User-only `systemMessage`                                                          | User-only `metadata.user_markdown`                                                                                              | OpenCode and Pi push live UI notices. Claude Code and Antigravity deliver first-run, capture-setup, config-problem and profile notices on `SessionStart` or prompt hooks without sending them to the model.                                                                                                                                                                                                              |
| Restore after compaction or resume    | Short reminder                                   | Short reminder                                      | Short reminder                                                                     | Short reminder after compaction `CHECKPOINT`                                                                                    | OpenCode v2, Pi and Claude Code restore after both compaction and resume. Antigravity detects `CHECKPOINT` steps in `transcript_full.jsonl`; resuming with `agy -c` without compaction writes no `CHECKPOINT`.                                                                                                                                                                                                           |
| Status line                           | Footer status                                    | Footer status                                       | Status line under the prompt                                                       | `agy` `statusLine` under the default bar                                                                                        | OpenCode and Pi draw in their TUI footers. Claude Code uses its plugin module status hook. Antigravity configures `statusLine` in `~/.gemini/antigravity-cli/settings.json`.                                                                                                                                                                                                                                             |

## Web UI

Open `http://127.0.0.1:4747` to browse the memory and prompt timeline, look at
captures, and manage the user profile. Use [Memory](../web-ui/web-ui-memory.md) for history imports, profile actions, memory limits and missing project folders. Settings retains [models and profile identities](../web-ui/web-ui-settings.md). If you open the server beyond loopback,
see [Web UI HTTP Basic Auth](../web-ui/web-ui.md#http-basic-auth).

## The memory tool

Ask the agent to use the `memory` tool, or call it directly:

```typescript
memory({ mode: "add", content: "Project uses microservices architecture" });
memory({ mode: "search", query: "architecture decisions" });
memory({ mode: "search", query: "architecture decisions", scope: "all-projects" });
memory({ mode: "profile" });
memory({ mode: "list", limit: 10 });
memory({ mode: "list-shards" });
memory({ mode: "migrate", fromPath: "/old/path/to/project" });
memory({ mode: "export", outputPath: "./memories.json" });
memory({ mode: "import", inputPath: "./memories.json" });
```

See [Moving projects](moving-projects.md) for `list-shards`, `migrate`,
`export` and `import`. See [Configuration](configuration.md#memory-scope) for
`scope`.

### Memorise and recall

A memorisation is a short note that you save on purpose and fetch on purpose.
OMMS stores it word for word and gives it an ID such as `ms-4k7q2p`. It never
merges, rewrites or removes a memorisation by itself.

Memorisations belong to the memory space, not to a project. Recall by ID, by
text and by labels, the Memorisation page list and bulk delete read every
project of the active space and its linked spaces. A note saved in one folder
is found from any other folder of the same space.

```typescript
memory({ mode: "memorise", content: "Use port 4747 for the scratch web app" });
memory({
  mode: "memorise",
  topic: "memorisation proposal",
  done: "proposal written",
  doing: "validating specs",
  next: "wait for approval",
});
memory({ mode: "recall", query: "ms-4k7q2p" });
memory({ mode: "recall", query: "release notes" });
memory({ mode: "recall", tags: "release,wip" });
memory({ mode: "recall", query: "release notes", tags: "release" });
```

`memorize` works the same as `memorise`.

- Give either `content` or snapshot fields (`topic`, `done`, `doing`, `next`), not both. A snapshot stores the topic as the first line, then a `## Done`, `## Doing` and `## Next` section for each field that has text. Empty fields are left out. See [Note shape and length](#note-shape-and-length).
- `tags` are optional. They hold your labels, separated by commas. Say "memorise this, label it release, wip" and the agent passes both labels, plus one to three labels of its own. OMMS trims each label, writes it in lower case and keeps one copy of a repeat. It always adds the tag `memorisation`, which the pages do not show as a label.
- `memorise` also adds the project name as a label. For a git repository the name is the folder that holds the shared `.git` folder, so every worktree and branch of one repository gives the same label. A folder outside git gives the folder name. A caller in `/` gets no project label, because `/` is not a usable label. A label you already gave is not added twice. Older memorisations keep their labels and gain none.
- OMMS removes `<private>` text first. It refuses a note that is entirely private.
- A note over the size cap is refused with the limit and the actual size. OMMS never shortens it. See [Configuration: Memorisation](configuration.md#memorisation).
- `add` mode refuses `type: "memorisation"`. Use `memorise` to save one, so no other record carries that kind.
- A saved result returns `id`. A snapshot saved again for the same session follows the `memorisationRepeat` setting.
- A call with snapshot fields and no `mode` returns an error. It does not return the help text, so the agent learns that nothing was saved.
- `mode: "help"` returns the note length in `memorisation`. See [Note shape and length](#note-shape-and-length).
- Automatic capture skips a turn in which a memorise call succeeded. This keeps the snapshot out of per-prompt recall, so it reaches an agent only through `recall`. A failed memorise call does not cause a skip. The skip shows in the capture log as the reason `memorisation-turn`, and the history import skips the same turns.

### Note shape and length

A memorisation is a Markdown note. The Memorisation page shows it as formatted text.

A snapshot saved with `topic`, `done`, `doing` and `next` is stored like this:

```markdown
omms release

## Done

- tagged 4.16.0
- pushed

## Next

- publish
```

Each value goes on the lines below its heading. Sections are separated by a blank line. A field with no text gets no section. A snapshot without a topic starts with its first section.

Old records keep the `Topic:` and `Done:` lines they were saved with. OMMS never rewrites a saved memorisation. The Memorisation page shows that old text as it is.

The note length tells the agent how much to write. It is one of four values:

| Length   | Cap in characters | Cap in tokens | What the skill asks for                                  |
| -------- | ----------------- | ------------- | -------------------------------------------------------- |
| `short`  | 800               | 200           | At most 3 bullets in each section.                       |
| `medium` | 2,000             | 500           | At most 5 bullets in each section. This is the default.  |
| `long`   | 5,000             | 1,250         | At most 8 bullets in each section and a Context section. |
| `custom` | any other cap     | any other cap | A note sized to the cap.                                 |

The note length comes from the saved size cap. If the cap equals a preset value in the saved unit, that preset is the length. Any other cap is `custom`. You set the cap and edit the preset values on the [Memorisation page](../web-ui/web-ui-memory.md#size-cap). The three preset values are the global settings `memorisationShortSize`, `memorisationMediumSize` and `memorisationLongSize`. See [Configuration: Memorisation](configuration.md#memorisation).

The agent reads the note length from the `help` mode of the `memory` tool. All four hosts return the same field, and so does `om-memory-system memory help`:

```typescript
memory({ mode: "help" });
// { ..., memorisation: { length: "medium", maxSize: 2000, unit: "characters" } }
```

`length` is `short`, `medium`, `long` or `custom`. OMMS reads the config on each call, so a changed cap applies to the next note.

`recall` with an ID returns that record's full text, its ID and its creation
time. The lookup covers every project of the active space and its linked spaces.
An unknown ID returns an error.

`recall` with text searches memorisations only, in every project of the active
space and its linked spaces. Each match has an ID, the full
text and a confidence score from 0 to 100. If the best match scores 80 or more
and leads the next by 10 points or more, only that match returns. Otherwise three
return by default, or up to your `limit` when you pass one, above or below three. If nothing is close
enough, the reply says no memorisation matched.

`recall` also takes `tags`, a list of labels. A comma means AND: a memorisation matches only when it carries every label. A bar means OR: `tags: "server|reactjs,api"` needs `api` and either `server` or `reactjs`. Case and spaces do not matter. When you ask for "the memorisation labelled release", the agent calls `recall` with `tags: "release"`. Matches come from the whole space, whichever folder the caller runs in. The web page builds the same groups with check boxes: see [Memorisation page](../web-ui/web-ui-memory.md#memorisation-page).

- `tags` with no `query` returns the newest labelled memorisations, 10 by default, with no confidence score. Use `limit` to change the number.
- `tags` with a `query` ranks by text first, then keeps the matches that satisfy every label group. Each match has a confidence score.
- An exact `ms-` ID ignores `tags`.
- A `recall` with no `query` and no `tags` is refused.

The Memorisation page shows the labels as pills, filters by them, and reads `label:name` in its recall box. Its list and recall read the whole active space and its linked spaces, so the page works whatever folder the web app runs in. Bulk delete removes memorisations of any project from the active space only; linked spaces are never touched. See [Web UI: Memorisation page](../web-ui/web-ui-memory.md#memorisation-page).

Memorisations stay out of `search`, `list`, per-prompt recall, opening context,
restore after compaction, capture context and the web memory chat. Duplicate
removal and retention cleanup skip them. They reach an agent only through
`recall`.

## When agents search memory

OMMS adds the closest matches to the agent's context. These are not all your memories. The header of that context says so. It tells the agent to search the full store before it investigates a problem, or when you refer to earlier work.

Each added memory shows its id beside its relevance, for example `<memory id="mem_…" relevance="82%">`. After a compaction or a resume, the heading shows it: `### Memory 1 (mem_…)`. The agent can pass that id to `forget` with no search first. In Claude Code, the recall rows at the top of each reply show the same ids. See [Claude Code adapter: Memory tool and recall rows](../hosts/claude-code-adapter.md#memory-tool-and-recall-rows). The OpenCode TUI rows and Antigravity inline summaries show them too.

The agent should search the full store:

- before it debugs or investigates a problem;
- when you refer to earlier work, for example "we fixed this before", "last time", "remember", or "did we";
- before a decision about project conventions.

The `memory` tool description in Pi, OpenCode, Claude Code and Antigravity gives the same instruction, and the `omms-memory` skill reinforces it. These texts raise the chance of a search, but a model can still skip it. To make sure, ask the agent to search memory, or start the `omms-memory` skill.

## The omms-memory skill

The `omms-memory` skill tells the agent when and how to search and save memory. One skill file serves every host.

- With a `memory` tool, the agent uses the tool. Pi, OpenCode and Antigravity call it `memory`. The Claude Code plugin calls it `mcp__omms__memory`.
- Without one, for example Claude Code with hand-written hooks or an older Antigravity plugin install, the agent runs `om-memory-system memory` in its shell. See [Claude Code adapter: The memory command](../hosts/claude-code-adapter.md#the-memory-command) and [Antigravity adapter: MCP tools and the memory skill](../hosts/antigravity-adapter.md#mcp-tools-and-the-memory-skill).

Each host loads the skill by itself. You do not copy any files.

| Host        | How the skill loads                                   | Start it by name               |
| ----------- | ----------------------------------------------------- | ------------------------------ |
| Pi          | The npm package lists the skill in its `pi` manifest. | `/skill:omms-memory`           |
| OpenCode v2 | The plugin adds the skill to OpenCode's skill list.   | `/omms-memory`                 |
| Claude Code | The Claude Code plugin includes the skill.            | `/omms:omms-memory`            |
| Antigravity | The Antigravity plugin includes the skill.            | Ask the agent to use the skill |

The agent also loads the skill by itself when a task matches its description.

## The omms-remember skill

`/omms-remember` saves a short snapshot of the current session as a memorisation, then reports its `ms-` ID. The agent first reads the note length with `help`, then writes the snapshot from the context it already holds. If `help` fails, it writes a medium note. Snapshot fields are Markdown `-` bullet lists. For a note it composes, such as a decision, the agent writes a plain title line, then `##` sections with bullets. Text you dictate word for word is saved unchanged. The agent does not read session history, and it never saves secrets. A later session fetches the snapshot with `recall`. See [Memorise and recall](#memorise-and-recall).

| Host        | Start it by name               |
| ----------- | ------------------------------ |
| Pi          | `/skill:omms-remember`         |
| OpenCode v2 | `/omms-remember`               |
| Claude Code | `/omms:omms-remember`          |
| Antigravity | Ask the agent to use the skill |

Each host loads the skill the same way as `omms-memory`. You do not copy any files. The agent also loads it when you ask it to memorise or save the session.
