# Configuration

OMMS works with no configuration. This page covers the settings you may want to change. OpenCode, Pi, Claude Code, and Antigravity read the same files and share one store. Claude Code and Antigravity are the exceptions: they save memories only after you set the external API (`memoryModel`, `memoryApiUrl` and `memoryApiKey`). See [Choosing the model](#choosing-the-model).

## Where the settings live

- **Global file:** `~/.config/omms/omms.jsonc`. On Windows this is `%USERPROFILE%\.config\omms\omms.jsonc`, not AppData.
- **Legacy global file:** while the global file does not exist, OMMS still reads `~/.config/opencode/opencode-mem.jsonc`. It never writes to it.
- **Project file:** `<project>/.opencode/omms.jsonc` overrides the global file for that project. OMMS still reads a legacy `.opencode/opencode-mem.jsonc` when no `omms.jsonc` exists. Some settings are [global only](#global-only-settings).
- **Default store:** `~/.omms/data` (`%USERPROFILE%\.omms\data` on Windows). This is the store of the Default [memory space](../features/memory-spaces.md). Another active space uses `~/.omms/spaces/<id>/` instead. The active space is in `~/.omms/spaces.json`, not in this config file. A project config that sets `storagePath` wins over the active space for memories and profiles; learned [user preferences](../features/user-preferences.md) always stay in the active space's folder and are never written inside a project folder. A legacy `~/.opencode-mem/data` store moves to the new path at first start. Saved chats are in the same folder, in `chats.db` (see [Chat page: Where chats are stored](../web-ui/web-ui-chat.md#where-chats-are-stored)).

On first start, if no config exists at all, the plugin creates a full commented template. This shorter example shows the most common settings:

```jsonc
{
  "storagePath": "~/.omms/data",
  "userEmailOverride": "user@example.com",
  "userNameOverride": "John Doe",
  "embeddingModel": "Xenova/nomic-embed-text-v1",
  // Optional Nomic task prefixes (search_document: / search_query:). After enabling,
  // re-index existing memories so store and query vectors stay aligned.
  // "embeddingUseTaskPrefixes": true,
  // Optional OpenAI-compatible embedding endpoint (the key is optional):
  // "embeddingApiUrl": "https://api.openai.com/v1",
  // "embeddingApiKey": "env://OPENAI_API_KEY",
  // "embeddingModel": "text-embedding-3-small",

  "memory": {
    "defaultScope": "project",
  },
  "webServerEnabled": true,
  "webServerAutoStart": true,
  "webServerPort": 4747,
  // Reach the web app from your network. Needs an API token or a browser password:
  // "webServerHost": "0.0.0.0",

  "autoCaptureEnabled": true,
  "autoBackfill": true,
  "piBackfillModel": "inherit", // or "external", or "provider/model"
  "opencodeBackfillModel": "inherit", // or "external", or "provider/model"
  "importPathMaps": [{ "from": "~/code/app-feat-x", "to": "~/code/app" }],
  "importIgnoredDirectories": [],
  "claudeConfigDir": "",
  "skillLearning": false,
  "skillLearningRedact": true,
  // "skillFolders": ["~/.agents/skills"],
  "visibleRecall": true,
  // Learned user preferences: see "User preferences" below.
  "userPreferences": true,
  "userPreferencesConfirmSessions": 2,
  "userPreferencesTokenBudget": 400,
  "userPreferencesGuard": "full",
  // Memory injection: see "Memory injection" below.
  // "openingContext": false,
  // "openingContextQuery": "project architecture, setup, conventions and key decisions",
  // "subagentMemory": true,
  // "auto" detects the language of your prompt. Latin-script prompts under 100
  // characters count as English, because short text is detected unreliably.
  // Set a fixed code such as "en" to always write memories in that language.
  "autoCaptureLanguage": "auto",

  // Model for auto-capture and profile learning (see "Choosing the model").
  // Omit all of these to use the session's own model.
  // "opencodeProvider": "anthropic",
  // "opencodeModel": "claude-haiku-4-5-20251001", // or "inherit"
  // "piProvider": "openai-codex",
  // "piModel": "gpt-5.6-luna",

  // External API, used when no host model is set or when it fails:
  // "memoryProvider": "openai-chat",
  // "memoryModel": "gpt-4o-mini",
  // "memoryApiUrl": "https://api.openai.com/v1",
  // "memoryApiKey": "env://OPENAI_API_KEY",

  "showAutoCaptureToasts": true,
  "showUserProfileToasts": true,
  "showErrorToasts": true,

  "userProfileAnalysisInterval": 10,
  // Merge duplicate profile items by itself after this many analysed prompts. Set false to turn it off.
  // Change both on the Memory page (Profile learning). A project config cannot override them.
  "userProfileAutoCleanupEnabled": true,
  "userProfileAutoCleanupInterval": 500,
  "userProfileMaxContextBytes": 32768,
  "maxMemories": 10,

  "compaction": {
    "enabled": true,
    "memoryLimit": 10,
  },
  "chatMessage": {
    "enabled": true,
    "excludeCurrentSession": true,
  },
}
```

## Settings in the web UI

Open the Settings page in the login web app, in OpenCode, or with `om-memory-system web`. [Web UI settings](../web-ui/web-ui-settings.md) explains each part of the page.

- The page writes only to the global file. It does not edit a project's config.
- It can change `opencodeProvider`, `opencodeModel`, `piProvider`, `piModel`, `autoBackfill`, `opencodeBackfillModel`, `piBackfillModel`, `importPathMaps`, `importIgnoredDirectories`, `claudeConfigDir`, `webServerAutoStart`, `captureTrace`, `captureTraceRetentionDays`, `captureAttemptRetentionDays`, `captureRetryRetentionHours`, `memoryProvider`, `memoryApiUrl`, `memoryModel`, `memoryApiKey`, `rerankerApiKey`, and the [Memory basics](#memory-basics) and [Memory cleanup](#memory-cleanup) keys.
- It never writes `autoCleanupEnabled`. That key no longer does anything.
- `memoryApiUrl` must start with `http://` or `https://`. You can clear `memoryApiUrl` and `memoryModel` on the page.
- The general save changes two credentials, `memoryApiKey` and `rerankerApiKey`. It accepts only an `env://` or `file://` reference and rejects a literal key. The Reranker card can also remove `rerankerApiKey`.
- The **Embedding** card changes `embeddingApiUrl`, `embeddingModel`, `embeddingDimensions`, and `embeddingApiKey` together, after a passing test. The general save refuses these keys.
- The **Keys and access** card sets or clears the browser password. It writes `webServerAuthPassword` as a `file://` reference and `webServerAuthUsername`. The general save refuses these keys.
- If you paste a key, the page saves it to a key file in `~/.config/omms/secrets/` and stores a `file://` reference to it. The folder and file are readable only by you.
- `captureAttemptRetentionDays` defaults to 30. Both retention fields need at least 1 day.
- `captureRetryRetentionHours` defaults to 72. It accepts whole hours from 0 to 720. 0 turns the capture retry queue off, and saving 0 deletes the waiting turns at once.
- Choosing **Session model** writes `inherit` to the host's model key. That choice takes priority over a configured external API.
- Choosing a manual model writes the selected host provider and model.
- `userEmailOverride` names the user profile in every folder. Without it, OMMS uses the folder's git email, then your global git email. A repository with its own `user.email` otherwise starts a second profile. The Settings page's **Profiles** card can set this key and merge profiles. See [Settings page: Profiles](../web-ui/web-ui-settings.md#profiles).
- OpenCode, Pi, and the web app that serves Claude Code and Antigravity reload changed config files at the next capture or profile-learning run. You do not need to restart.
- On a legacy-only install, the first save copies the old config and its comments to `~/.config/omms/omms.jsonc`. OMMS reads the new file from then on. The old file stays unchanged.
- The page rejects a save if the file changed since the page loaded it. Check the refreshed values, then save again.
- The **Memory injection** section of the [Memory page](../web-ui/web-ui-memory.md#memory-injection) edits `openingContext`, `openingContextQuery`, `subagentMemory`, `compaction.enabled` and `compaction.memoryLimit`.
- The **Memory limits** card on the Memory page (**Shared**, `/memory/shared`) edits the five [memory limits](#memory-limits) below, including `similarityThreshold`. Every row has a **Reset to default** action that removes the key from the global file so the value follows the default again.

### Memory basics

The **Memory basics** card is the first card on the Settings page. It edits these keys in the global file. A project file can still set each of them for its project, within the rules in [Global-only settings](#global-only-settings). The card then says that the project file decides the value there.

| Setting               | Default     | Affects                                                                                                                       |
| --------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `autoCaptureEnabled`  | `true`      | Saves memories from your conversations by itself, on every host.                                                              |
| `chatMessage.enabled` | `true`      | Adds matching memories to each prompt. `false` also turns off the opening search and subagent memory.                         |
| `visibleRecall`       | `true`      | Shows a row for each memory recall in the OpenCode terminal, in Pi and in Claude Code. See [Visible recall](#visible-recall). |
| `injectProfile`       | `true`      | Adds your user profile (preferences, patterns, workflows) to the memory context.                                              |
| `memory.defaultScope` | `"project"` | The scope of a memory search or list that names none: this project, or `"all-projects"`. See [Memory scope](#memory-scope).   |

## Memory injection

OMMS adds memories to the model's context in four ways. Each way has its own setting. They apply to OpenCode V2, Pi, Claude Code and Antigravity, except where a section below says that a host does not support a way.

| Setting                  | Default                                                      | Effect                                                                                                                |
| ------------------------ | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `chatMessage.enabled`    | `true`                                                       | Turns the prompt recall off when `false`. The opening search and subagent memory turn off with it.                    |
| `openingContext`         | `false`                                                      | When `true`, the first message of a new session also gets the memories that match `openingContextQuery`.              |
| `openingContextQuery`    | `project architecture, setup, conventions and key decisions` | The search text for the opening context. Global only. Trimmed, 500 characters at most. An empty query runs no search. |
| `subagentMemory`         | `true`                                                       | Gives each subagent session the memories that match its task.                                                         |
| `compaction.enabled`     | `true`                                                       | Restores the session's own memories after a compaction and after a resume.                                            |
| `compaction.memoryLimit` | 10                                                           | The most memories that the restore adds.                                                                              |

```jsonc
{
  // Add memories that match the query to the first message of a new session.
  "openingContext": false,
  "openingContextQuery": "project architecture, setup, conventions and key decisions",
  // Give subagents the memories that match their task.
  "subagentMemory": true,
  "compaction": {
    "enabled": true,
    "memoryLimit": 10,
  },
}
```

### Opening context

"Injection with the first message" means the first message of a new session, on every host. OpenCode V2 and Pi send no model request before the first prompt, so there is nothing earlier to add to. Claude Code could add text when the session starts. It uses its first `UserPromptSubmit` instead, so all four hosts behave the same. Antigravity also adds them with its first prompt. Claude Code adds no memories or opening section at `SessionStart` for `startup` and `clear` (`SessionStart` may still add confirmed `<user-preferences>` rules).

- The opening search uses the same relevance filter, result limit and size budget (`retrievalMaxTokens`) as the prompt recall. The prompt's own section is packed first. The opening section gets what is left.
- A project with no matching memory adds nothing.
- A resumed or compacted session gets the restore, not an opening section.

### Subagent memory

A subagent session gets up to one retrieval budget (`retrievalMaxTokens`) of extra context, and OMMS runs one search for each subagent prompt. Set `subagentMemory` to `false` to turn this off.

- OpenCode V2 gives child sessions the prompt recall. A child gets no opening section and no resume restore.
- Claude Code adds the memories when the subagent starts. See [Claude Code adapter: Subagent memory](../hosts/claude-code-adapter.md#subagent-memory).
- Antigravity adds no memories to a subagent. It has no hook when a subagent starts.
- Pi children start without extensions. A Pi subagent gets memories only when its agent maps the OMMS extension in om-pi-subagents (`/omps-settings`, Agent capabilities, Memory).
- No host shows recall rows in a subagent session.

### Restore after compaction or resume

`compaction.enabled` and `compaction.memoryLimit` control one restore on OpenCode V2, Pi and Claude Code. Antigravity has no restore. OMMS adds the session's own memories from the same host, up to `compaction.memoryLimit`, as a short reminder. On OpenCode V2 and Pi the full history stays after a resume, so the restore is a reminder only. Pi's own compaction summary is not replaced.

### Project config

- A project config can set `openingContext` and `subagentMemory` to `false`. A project value of `true` is ignored and logged.
- A project value for `openingContextQuery` is ignored and logged.
- A project config can turn `compaction.enabled` on or off. The merge is shallow: a project `compaction` object replaces the global one, and a key it leaves out uses the built-in default.

The Memory injection section of the Memory page edits all five global keys. **Reset to default** followed by **Save** removes the keys from the file. See [Memory page: Memory injection](../web-ui/web-ui-memory.md#memory-injection).

## Profile retention

| Setting                              | Default | Meaning                                                                        |
| ------------------------------------ | ------- | ------------------------------------------------------------------------------ |
| `userProfileStaleDays`               | 2       | Days before an inactive preference or pattern can be removed.                  |
| `userProfileWorkflowStaleDays`       | 30      | Days before an inactive workflow can be removed.                               |
| `userProfileMinEvidenceForRetention` | 3       | Evidence entries (or sightings, for a workflow) that keep an item in any case. |

See [Using memory: How long profile items stay](using-memory.md#how-long-profile-items-stay).

## Profile learning

These six settings control how OpenCode, Pi, Claude Code and Antigravity learn the user profile. They are [global only](#global-only-settings). A project config cannot set them. OMMS ignores the value and writes one log line with the key name.

| Setting                        | Default | Accepted values          | Meaning                                                                                                                       |
| ------------------------------ | ------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `userProfileWithoutEmail`      | `learn` | `learn` or `skip`        | No user email is known. `learn` learns into the profile `unknown`. `skip` makes no model call and leaves the prompts waiting. |
| `userProfileDecayBeforeMerge`  | `false` | `true` or `false`        | Fade old profile items before each merge.                                                                                     |
| `userProfilePromptDetail`      | `full`  | `full` or `prompts-only` | `full` sends the prompts, a summary of the profile, the guidelines and the examples. `prompts-only` sends the prompts only.   |
| `userProfileValidationEnabled` | `false` | `true` or `false`        | Check older profile items against recent prompts. Experimental.                                                               |
| `showUserProfileToasts`        | `true`  | `true` or `false`        | Show a notice when a learning pass ends.                                                                                      |
| `userProfileDuringCatchUp`     | `learn` | `learn` or `pause`       | `learn` keeps live learning running during a profile catch-up run. `pause` stops it until the run ends.                       |

- Every setting applies to every host.
- A value that is not accepted is a config problem. The problem names the key and the accepted values, and OMMS uses the default for that key.
- On the Memory page, **Reset to default** removes the six keys from the global file. A `null` value sent to the settings API removes one key in the same way.
- `userProfileValidationEnabled` and `showUserProfileToasts` were project-overridable before. A project value is now ignored.

## Memory limits

Edit `~/.config/omms/omms.jsonc` directly, or use the **Memory limits** card on the Memory page (**Shared**, `/memory/shared`). File configuration needs no web server.

| Setting                      | Default                                        | Unit               | Accepted values          | Affects                                                                                                                |
| ---------------------------- | ---------------------------------------------- | ------------------ | ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `maxMemories`                | 10                                             | Results            | Positive safe integers   | Maximum memory search results. Manual searches can request fewer.                                                      |
| `autoCaptureMaxContextBytes` | 131072                                         | UTF-8 bytes        | 16384–16777216 inclusive | Conversation input to the shared memory-summary pipeline.                                                              |
| `userProfileMaxContextBytes` | 32768                                          | UTF-8 bytes        | 1024–16777216 inclusive  | OpenCode profile-learning input, including the truncation marker. Other hosts' profile input is outside this control.  |
| `retrievalMaxTokens`         | 2000                                           | Approximate tokens | 256–65536 inclusive      | Automatic memory context across all hosts, including profile text and formatting.                                      |
| `similarityThreshold`        | 0.5 with `qwen3-embedding:0.6b`, otherwise 0.6 | Similarity score   | Numbers from 0 to 1      | Lowest score a memory needs to be returned by search. Lower values return more memories, including less relevant ones. |

All values except `similarityThreshold` must be integers; `similarityThreshold` accepts decimals from 0 to 1. Count limits accept up to `Number.MAX_SAFE_INTEGER` (9007199254740991). Missing values use defaults. Invalid types, fractions on integer settings, and values outside the ranges are refused.

A memory's score is 60% content match and 40% tag match. A memory with no tags, and a memorisation, is scored by its content match alone ([TDR-079](../tdr/079-untagged-memories-scored-below-the-search-threshold.md)).

The threshold default follows the active embedding model: 0.5 for `qwen3-embedding:0.6b` and its aliases, 0.6 for every other embedder including the built-in one. The 0.5 value comes from tests with `qwen3-embedding:0.6b` only (Experiments 24 to 26); other embedders keep 0.6 until someone measures them. A value saved in the file always wins and is never rewritten: a file that still holds the old template's `"similarityThreshold": 0.6` keeps 0.6 until you remove the line or select **Reset to default** on the Memory page.

```jsonc
{
  // Maximum search results.
  "maxMemories": 10,
  // Memory-summary conversation input, in UTF-8 bytes.
  "autoCaptureMaxContextBytes": 131072,
  // OpenCode profile-learning input, in UTF-8 bytes.
  "userProfileMaxContextBytes": 32768,
  // Approximate tokens = ceil(UTF-8 bytes / 4).
  "retrievalMaxTokens": 2000,
  // Lowest similarity score for search results. Leave unset to follow the
  // default for your embedding model (0.5 for qwen3-embedding:0.6b, else 0.6).
  // "similarityThreshold": 0.5,
}
```

Project files at `<project>/.opencode/omms.jsonc` can override these limits. The merge is shallow: a project's `chatMessage` object replaces the global object, and missing keys use defaults.

OMMS ignores the removed keys `chatMessage.maxMemories`, `chatMessage.maxAgeDays` and `chatMessage.injectOn` in old config files. You can delete them. A project `chatMessage` object that holds only these keys still replaces the global one, so `chatMessage.enabled` then takes its default, `true`.

### Automatic context packing

OMMS estimates tokens as `Math.ceil(utf8ByteLength(text) / 4)`. The final emitted memory text fits within `retrievalMaxTokens * 4` UTF-8 bytes. This includes headings, explanatory text, omission markers, delimiters, and retrieval wrappers. Host prompts are outside this allowance. A provider can count more or fewer tokens.

- The allowance covers supported prompt retrieval, the opening context, subagent memory, and memory restoration after compaction or resume.
- Sections added in one host request share one allowance. Claude Code and Antigravity also keep a 9500-character hook limit.
- Profile text uses at most one quarter of the payload space after fixed formatting. Unused profile space goes to memories.
- Memories keep their incoming order. OMMS shortens the first entry that exceeds the remaining space, marks it, and stops.
- Packing preserves valid Unicode and closes generated delimiters. When useful content cannot fit, OMMS emits no section.

Smaller limits can omit conversation input or show fewer or shorter injected memories. Stored memories, profiles, prompts, and manual tool or CLI search content remain complete. These controls do not set a spending limit, limit model replies, or control Graphify output.

## Memorisation

These settings control [memorisations](using-memory.md#memorise-and-recall):
exact notes that the `memorise` mode saves and the `recall` mode fetches. They
are global-only. A project config cannot change them.

| Setting                  | Default      | Accepted values                                                                       | Meaning                                                                   |
| ------------------------ | ------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `memorisationMaxSize`    | `2000`       | Whole number. 100 to 20000 for `characters`, 25 to 5000 for `tokens`                  | Largest memorisation that OMMS accepts.                                   |
| `memorisationSizeUnit`   | `characters` | `characters` or `tokens`                                                              | The unit of `memorisationMaxSize`.                                        |
| `memorisationShortSize`  | `800`        | Whole number from 100 to 20000, in characters. Less than `memorisationMediumSize`.    | Value of the Short note length preset. About 200 tokens.                  |
| `memorisationMediumSize` | `2000`       | Whole number from 100 to 20000, in characters. Between Short and Long.                | Value of the Medium note length preset. About 500 tokens.                 |
| `memorisationLongSize`   | `5000`       | Whole number from 100 to 20000, in characters. Greater than `memorisationMediumSize`. | Value of the Long note length preset. About 1250 tokens.                  |
| `memorisationRepeat`     | `add`        | `add` or `replace`                                                                    | What happens when a session snapshot is saved again for the same session. |
| `memorisationRerank`     | `false`      | `true` or `false`                                                                     | Experimental. Text recall reorders its matches with the reranker server.  |

- `tokens` use the same estimate as the memory context budget: UTF-8 bytes divided by 4, rounded up.
- OMMS checks the size and the unit as a pair. An edit that leaves the number outside the range for its unit is refused, and the previous values stay.
- The three preset values are in characters. Each token value is the character value divided by 4, rounded up. Short must be less than Medium, and Medium must be less than Long. Each preset must also be at least one token above the one below it. For example, 1,997 and 2,000 are both about 500 tokens, so OMMS refuses them. OMMS refuses an edit that breaks a rule, names the rule, and keeps the previous values.
- The note length is the preset whose value, in the saved unit, equals `memorisationMaxSize`. Any other cap is `custom`. The `help` mode of the `memory` tool and `om-memory-system memory help` report it as `memorisation.length`, with `maxSize` and `unit`. See [Using memory: Note shape and length](using-memory.md#note-shape-and-length).
- OMMS measures the stored text, after `<private>` removal and after the snapshot labels are added. A note over the cap is refused and nothing is stored.
- Lowering the cap never changes records that are already stored. They can still be recalled.
- `add` keeps every snapshot, each with its own ID. `replace` deletes the earlier snapshot of the same host session and keeps its ID, so an ID that you quoted still works.
- `replace` applies to session snapshots only. A note saved with `content` is always added.
- If the host gives no session ID, `replace` adds the snapshot and the reply says it could not replace.
- `memorisationRerank` is experimental. It reranks text recall only, and only when the reranker server URL and model from the [Reranker](#reranker) settings are set. The general `rerankerEnabled` switch does not change memorisation recall. Each match keeps its confidence score, matches below `similarityThreshold` are still left out, and recall without text (by ID or labels) never calls the reranker.

```jsonc
{
  // Largest memorisation, in the unit below.
  "memorisationMaxSize": 2000,
  // "characters" or "tokens".
  "memorisationSizeUnit": "characters",
  // Note length presets, in characters. Short < Medium < Long, each 100 to 20000.
  "memorisationShortSize": 800,
  "memorisationMediumSize": 2000,
  "memorisationLongSize": 5000,
  // "add" keeps every snapshot. "replace" overwrites the earlier snapshot of the same session.
  "memorisationRepeat": "add",
  // Experimental: rerank text recall with the reranker server. Needs its URL and model.
  "memorisationRerank": false,
}
```

## Keyword matching

Search finds memories by meaning and by exact words. A memory that contains a word of the prompt (in its text or its tags) gains a boost, and a memory that only matches by word can still be returned. Rare words count more than common ones.

| Setting        | Default | Accepted values       | Effect                                                                                                                                                                                                                                                                         |
| -------------- | ------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `keywordBoost` | 0.1     | Numbers from 0 to 0.5 | Largest score a word match can add. `0` turns keyword matching off and skips the index.                                                                                                                                                                                        |
| `keywordMode`  | `boost` | `boost` or `rrf`      | How word matches join the results. `boost` adds the bonus above. `rrf` (experimental) merges a meaning list and a word list by rank, so a word match below `similarityThreshold` can be returned. `rrf` is ignored while the reranker is on. `keywordBoost: 0` turns both off. |

A project file can override `keywordBoost` and `keywordMode`. OMMS builds the word index (a derived table in each project store) on the first search after you upgrade and keeps it in step with saves, edits, and deletes. If the index fails, search continues with meaning and tag matching, and the log holds a code only.

## Reranker

An optional second stage for memory search, off by default. When on, a search takes the 50 best memories by similarity (with no threshold applied), asks your reranker server to order them, and keeps the top `maxMemories`. OpenCode, Pi, Claude Code, and Antigravity all use it, because prompt retrieval and manual search share one search path.

| Setting             | Default | Accepted values                             | Meaning                                                                                                                                                                         |
| ------------------- | ------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rerankerEnabled`   | false   | Boolean                                     | Turns the stage on. Treated as off while the URL or model is blank.                                                                                                             |
| `rerankerApiUrl`    | unset   | An `http://` or `https://` URL              | The server base URL; OMMS posts to `<url>/rerank`.                                                                                                                              |
| `rerankerModel`     | unset   | A non-empty string                          | Sent as `model` in the request.                                                                                                                                                 |
| `rerankerApiKey`    | unset   | An `env://NAME` or `file://path` reference  | Optional bearer token. Literal keys are refused.                                                                                                                                |
| `rerankerTimeoutMs` | 4000    | Integers from 500 to 30000, in milliseconds | How long the search waits before falling back.                                                                                                                                  |
| `rerankerMinScore`  | unset   | Any finite number                           | Drops reranked candidates whose reranker score is below this number before keeping `maxMemories`. Recall may inject nothing. Never compared with cosine similarity on fallback. |

These six settings are [global only](#global-only-settings): a project file cannot set them, because they decide where memory text is sent.

**Endpoint contract.** `POST <rerankerApiUrl>/rerank` with a JSON body `{model, query, documents, top_n}`; each document is cut to 4,000 characters. A reply is valid only when `{results: [{index, relevance_score}]}` has one entry per document, every index is an integer in range and appears once, and every score is a finite number. Candidates are ordered by score, highest first, with ties broken by memory id.

**Failure never blocks search.** If the server is unreachable, the call exceeds `rerankerTimeoutMs`, the HTTP status is not a success, or the reply is invalid, the search returns exactly what it would with the reranker off, using `similarityThreshold`. Each failure logs one metadata record (a code and the elapsed time); the query, memory text, and key are never logged.

**Timeout and OpenCode V2.** OpenCode waits up to 5 seconds for memories before it sends your prompt. The default, 4000 milliseconds, finishes in time. Over 5000, OpenCode can send your prompt without memories.

**Privacy.** With the switch on, the prompt and the text of candidate memories leave the process and go to `rerankerApiUrl`. A server on the same machine is recommended. OMMS never bundles, downloads, or starts a reranker model or server.

**Example: a local Qwen3-Reranker-0.6B server with llama.cpp.**

```bash
llama-server \
  --reranking \
  -hf Qwen/Qwen3-Reranker-0.6B \
  --host 127.0.0.1 --port 3008
```

Then set:

```jsonc
{
  "rerankerEnabled": true,
  "rerankerApiUrl": "http://127.0.0.1:3008/v1",
  "rerankerModel": "Qwen3-Reranker-0.6B",
  // "rerankerApiKey": "env://OMMS_RERANK_KEY",
  // "rerankerTimeoutMs": 6000,
}
```

The Memory page's [Reranker card](../web-ui/web-ui-memory.md#reranker) edits these settings and tests the server.

Valid edits apply at the next relevant search, injection, capture, or OpenCode profile-learning operation without a restart. An operation already running keeps its original limits. Invalid live edits retain the last valid settings and log a metadata-only error.

### Suggesting a score cutoff

Run `om-memory-system reranker suggest-cutoff [--save]` to test how your configured reranker separates matching and non-matching passages. It sends a fixed coding-project calibration set (with no user memory or prompt text) to the saved global `rerankerApiUrl` and `rerankerModel`, and works even when `rerankerEnabled` is `false`. It prints the lowest matching score, the highest non-matching score, and a midpoint suggestion when the samples separate, or notes that the scores overlap with no suggestion. With `--save`, it writes the suggested value to `rerankerMinScore` in the global config when the samples separate, and leaves the config unchanged otherwise. The command exits non-zero if `rerankerApiUrl` or `rerankerModel` is missing from the global config, or if the reranker server fails.

## Automatic history import and login web app

`autoBackfill` defaults to `true`. About 30 seconds after Pi or OpenCode starts, that host imports its own past chats in the background. For Claude Code, the web app runs the backfill after the first Claude Code session start that reaches it. See [Claude Code history import](../import/claude-code-history-import.md#automatic-import). Antigravity works the same way: the web app runs the backfill after the first Antigravity `SessionStart` hook that reaches it. See [Antigravity history import](../import/antigravity-history-import.md#automatic-import).

- It covers projects whose directories resolve, and it records profile prompts.
- It resumes from the ledger after a restart.
- At the first run for each host, it saves a fixed cutoff. It only imports turns that existed then. Live capture handles newer turns.
- It skips exchanges that live capture already saved.
- Unresolved directories appear in the progress counts and in the Settings page's **Directory maps** list. To include them, save a map there or add it to `importPathMaps`.
- Backfill makes model calls. To avoid them, set `"autoBackfill": false` before you upgrade. If you turn it off during a run, the run stops after the current exchange.

`importPathMaps` is a list of `{ "from": ..., "to": ... }` directory maps.

- `~` is expanded. After that, both paths must be absolute. A bad entry is a config error.
- Automatic backfill, web imports, CLI imports, and slash-command imports all use it.
- A run's own `--map` adds to the list and wins for the same `from`.
- If the `to` directory does not exist, its sessions stay unresolved.

`importIgnoredDirectories` is a list of folders that the Settings page's **Directory maps** list hides.

- `~` is expanded. After that, each path must be absolute. A bad entry is a config error.
- An ignored folder leaves the host lists and every unresolved count on the page.
- Imports do not change. Sessions in an ignored folder stay unimported.
- **Ignore** and **Restore** on the Settings page edit the list.

`smartResolveAiFallback` defaults to `false` (global config only).

- When `true`, pressing **Smart resolve directories** calls the configured external memory model (`memoryProvider`, `memoryModel`, `memoryApiUrl`, `memoryApiKey`) only for missing folders that local rules could not match.
- It sends missing folder paths and existing known project paths and git remotes only, never conversation content.
- Every AI-proposed map target is checked on disk before display. AI proposals carry **Guess** confidence with a short reason and start unticked until confirmed.

On the Settings page you can **Pause** and **Resume** each host's backfill.

- A paused backfill does not start when the host starts. It waits until you resume it.
- Every real import records its progress in `import-ledger.db`. It stores numbers only, no conversation content.
- One import per host runs at a time, across the backfill, the page, the slash commands, and the CLI.

`piBackfillModel` and `opencodeBackfillModel` choose the backfill model. They default to `"inherit"`.

- `"inherit"` on Pi follows Pi's live-capture model rule.
- `"inherit"` on OpenCode uses the configured host model, then the saved external API, then OpenCode's configured default model.
- `"external"` sends that host's backfill to the external API. If the external API is not fully configured, the backfill stops and names the missing setting. With `"external"`, Resume also works in the login web app with no host open.
- A signed-in `provider/model` chooses another backfill model without changing live capture.
- Any other value is a config error.
- If no model is available, the backfill stops and records an error.
- Claude Code and Antigravity have no backfill model setting. Their backfill always uses the external API. There is no `claudeBackfillModel` key and no `antigravityBackfillModel` key.

`webServerAutoStart` defaults to `true`. When `webServerEnabled` is also true, OMMS registers a per-user login item for the web app.

- On macOS it is a LaunchAgent. On Linux it is a systemd user unit. On Windows it is a Startup-folder entry.
- Each OpenCode and Pi start checks the item. If you turn either setting off, the next start removes it. Claude Code and Antigravity never install or remove the item.
- To apply a change at once, run `om-memory-system web install` or `om-memory-system web uninstall`.
- The item needs Node or Bun. It uses the same port and authentication settings as the OpenCode-hosted web app.

`autoBackfill`, `webServerAutoStart`, `autoDeleteOldMemories`, `autoCaptureEnabled` and `userProfileAutoCleanupEnabled` must be `true` or `false`. Text such as `"false"` turns the feature off and shows a problem. See [Troubleshooting](#troubleshooting).

### First-run notice

Each host shows one notice at its first session on a computer. It says what OMMS does on its own and how to turn each part off. OMMS leaves out a part that is already off in your config.

- **Automatic history import.** OMMS reads your past chats and makes model calls to save memories. Turn it off with `"autoBackfill": false` in the global config, or pause it on the Settings page.
- **Login item.** OMMS starts its web app when you sign in. Turn it off with `"webServerAutoStart": false` in the global config. The notice names this part for OpenCode and Pi only, because Claude Code and Antigravity never install the item.
- **Embedding model.** OMMS downloads a local model once, the first time it saves a memory. The download is about 550 MB. Skip it by setting an embedding API URL in Settings. See [Embeddings](#embeddings).

The notice shows once for each host. The record is `first-run-notices.json` in the global storage folder, so switching memory space does not show it again. Claude Code records the notice only after its hook has shown it, so a slow first start shows it at the next session instead of losing it. Antigravity records it when you select **Dismiss** on its Memory page. If OMMS cannot read or write that file, the session still starts. `npx om-memory-system@latest setup` prints the same text before it asks for your answer. See [CLI: setup](../features/cli.md#setup).

Each host shows the notice in its own way:

| Host        | Where you see it                                                                                                                             |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenCode    | The terminal interface. Without a terminal interface (`opencode serve`), the OpenCode log, at each start until one has shown it.             |
| Pi          | A Pi notification.                                                                                                                           |
| Claude Code | A line from the `SessionStart` hook. It does not enter the model context.                                                                    |
| Antigravity | `setup` prints it. The Antigravity page of the Memory page shows it until you select **Dismiss**. Antigravity hooks cannot show text to you. |

## Claude Code folder

`claudeConfigDir` is the folder Claude Code keeps its data in. OMMS reads Claude Code transcripts from `<folder>/projects`.

- Leave it empty (the default) to use `CLAUDE_CONFIG_DIR`, then `~/.claude`.
- Set it when you start Claude Code with `CLAUDE_CONFIG_DIR`. The web app often does not have that variable, for example when a login item starts it.
- The value must be an absolute path or start with `~/`. Any other value is a config error.
- Live capture, history import, and automatic backfill all use it. A CLI `--root` still overrides it for one import.
- Set it on the Settings page, in the **Claude Code folder** section. The page shows the folder in use and where it comes from.

## Skill learning

`skillLearning` records each full turn in `skills.db`, so OMMS can rank your skills and draft better versions. See [ADR-036](../adr/036-skill-learning-stores-full-turns-in-skills-db.md).

```jsonc
{
  "skillLearning": false, // default false
  "skillLearningRedact": true, // default true
  // "skillFolders": ["~/.agents/skills"], // default: unset
}
```

- `skillLearning` is `false` by default. Recording makes no model call.
- A recorded turn holds the prompt, every reply, and every tool call with its outcome and error text. It does not hold tool output.
- `skills.db` is in the global storage path (`~/.omms/data` by default), never inside a project folder. A project config's `storagePath` moves memories only; `skills.db` always uses the global storage path. Treat it as private. The same holds for the active memory space: `skills.db` and the embedding model cache stay in the global storage path.
- `skillLearningRedact` is `true` by default. OMMS then removes `<private>` text and redacts secrets with the capture trace rules before it stores a turn. Set it to `false` to store text as written.
- `skillFolders` lists the folders OMMS reads skills from. Each entry must be an absolute path or start with `~/`. Any other entry is a config error.
- When `skillFolders` is unset, OMMS watches `~/.agents/skills` and the `skills` folder in the [Claude Code folder](#claude-code-folder), each only when it exists.
- Folders with the same real path are watched once, under the first spelling. A `~/.claude/skills` link to `~/.agents/skills` does not list each skill twice.
- All three settings must be set in the global file. A project config can set `"skillLearning": false` to stop recording in that project. A project value of `true` is ignored and logged. A project value for `skillLearningRedact` or `skillFolders` is ignored.

## Visible recall

`visibleRecall` controls whether OMMS draws a row for each memory recall in the OpenCode terminal TUI (the `tui` entrypoint), in Pi's interactive terminal and in Claude Code. Antigravity draws no recall rows. See [OpenCode adapter: Recall rows](../hosts/opencode-adapter.md#recall-rows), [Pi adapter: Recall rows](../hosts/pi-adapter.md#recall-rows) and [Claude Code adapter: Recall rows](../hosts/claude-code-adapter.md#memory-tool-and-recall-rows).

On OpenCode and Pi the setting does not change what OMMS recalls or injects. On Claude Code, the hook command can reach the recall module only through the injected text. While rows are off, each injected section carries one marker line, `<!--omms:rows-off-->` (21 bytes), right after the opening tag. Antigravity sections carry the same marker, because the web app builds them the same way. The marker holds no memory text and counts in the size budget.

```jsonc
{
  "visibleRecall": true, // default true
}
```

- `visibleRecall` is `true` by default.
- Set `"visibleRecall": false` in the global file to turn the rows off everywhere.
- Set `"visibleRecall": false` in a project's `.opencode/omms.jsonc` to turn the rows off for that project only. This wins even when the global value is `true`.
- A project value of `true` is ignored and logged, so the global value decides. A project cannot turn the rows on when the global value is `false`.
- When the setting is `false`, OMMS may still record and serve recall summaries.

## User preferences

Learned user preferences keep your standing rules in `user-preferences.md` inside the active memory space's folder and inject confirmed rules as instructions in `<user-preferences>` on all four hosts. See [User preferences](../features/user-preferences.md) and [ADR-068](../adr/068-learned-user-preferences.md).

| Setting                          | Default  | Accepted values                    | Meaning                                                                                                                                                                                  |
| -------------------------------- | -------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `userPreferences`                | `true`   | `true` or `false`                  | Turns preference learning and `<user-preferences>` injection on or off. When `false`, existing files stay untouched.                                                                     |
| `userPreferencesConfirmSessions` | `2`      | Whole numbers from `2` to `10`     | Distinct pairwise-independent sessions required before a candidate rule becomes Confirmed. Global only.                                                                                  |
| `userPreferencesTokenBudget`     | `400`    | Whole numbers from `100` to `2000` | Approximate token cap (`ceil(characters / 4)`) for the injected `<user-preferences>` block (stops in file order before exceeding it). Global only.                                       |
| `userPreferencesGuard`           | `"full"` | `"full"` or `"strip"`              | Contradiction guard for automatic retirement. `full` requires an English reversal cue and live-item keyword match; `strip` strips quoted text only. There is no `off` mode. Global only. |

```jsonc
{
  "userPreferences": true, // default true; a project config can set false only
  "userPreferencesConfirmSessions": 2, // default 2, whole numbers 2 to 10 (global only)
  "userPreferencesTokenBudget": 400, // default 400, whole numbers 100 to 2000 (global only)
  "userPreferencesGuard": "full", // default "full", "full" or "strip" (global only)
}
```

- **Project config rule:** a project config (`.opencode/omms.jsonc`) can set `"userPreferences": false` to turn preference learning and injection off for that project. It cannot turn `userPreferences` on (a project value of `true` or any non-`false` value is ignored and logged by key name), and it cannot set `userPreferencesConfirmSessions`, `userPreferencesTokenBudget` or `userPreferencesGuard` (ignored and logged).
- **Invalid values:** a wrong type, out-of-range integer or unknown guard mode in the global file is reported as a config problem and falls back to that key's default.
- **Learning gate:** preference learning runs only while both `userPreferences` and `autoCaptureEnabled` are on, using the live-model order in [Choosing the model](#choosing-the-model). Confirmed rules are still injected when `autoCaptureEnabled` or `chatMessage.enabled` is `false`.
- **Settings UI:** edit all four keys on the Settings page's **User preferences** card (always visible regardless of profile count).

## Web app access

- `webServerHost` defaults to `127.0.0.1`. A non-loopback host needs an unexpired API token or a browser password, or the web app refuses to start.
- Manage API tokens on the Settings page. OMMS keeps them in `~/.omms/api-tokens.json`. See [Web UI: Network access](../web-ui/web-ui.md#network-access).
- `webServerApiToken` is no longer read. At the first web app start after the upgrade, OMMS imports its value once as the API token `from config file`, with no expiry. OMMS does not change the config file. Later changes to the key have no effect. See [Upgrading: API tokens](upgrading.md#api-tokens-replace-webserverapitoken).
- `webServerAuthPassword` and `webServerAuthUsername` turn on HTTP Basic Auth. See [Web UI: HTTP Basic Auth](../web-ui/web-ui.md#http-basic-auth).

## Global-only settings

Some settings are read only from the global file.

- OMMS ignores these in a project's `.opencode/omms.jsonc`: `autoBackfill`, `piBackfillModel`, `opencodeBackfillModel`, `importPathMaps`, `importIgnoredDirectories`, `claudeConfigDir`, `webServerAutoStart`, `webServerEnabled`, `captureTraceRetentionDays`, `captureRetryRetentionHours`, `autoDeleteOldMemories`, `autoCleanupRetentionDays`, the seven `memorisation*` settings, the six `reranker*` settings, and the six [profile learning](#profile-learning) settings (`userProfileWithoutEmail`, `userProfileDecayBeforeMerge`, `userProfilePromptDetail`, `userProfileValidationEnabled`, `showUserProfileToasts` and `userProfileDuringCatchUp`). This stops one project from, for example, turning off the shared web server for another, or sending a user's memories to its own reranker server.
- A project config cannot turn `captureTrace` on. See [Capture traces](#capture-traces-opt-in).
- A project config cannot turn `skillLearning` on, and it cannot set `skillLearningRedact` or `skillFolders`. See [Skill learning](#skill-learning).
- A project config cannot turn `visibleRecall` on. It can turn it off. See [Visible recall](#visible-recall).
- A project config cannot turn `userPreferences` on (it can turn it off with `false`), and it cannot set `userPreferencesConfirmSessions`, `userPreferencesTokenBudget` or `userPreferencesGuard`. See [User preferences](#user-preferences).
- A project config cannot turn `openingContext` or `subagentMemory` on, and it cannot set `openingContextQuery`. See [Memory injection](#memory-injection).
- A project config that sets `embeddingApiUrl`, `embeddingApiKey`, `memoryProvider`, `memoryApiUrl`, or `memoryApiKey` is an error. Move those to the global file.

See [Web UI settings](../web-ui/web-ui-settings.md) for backfill status and [CLI](../features/cli.md#web-app-commands) for the login-item commands.

## Choosing the model

Auto-capture, profile learning and preference learning send a background AI request. They summarise technical work, update your user profile and extract standing preferences. OpenCode and Pi choose the model by the same rule:

1. **Host model:** `opencodeProvider` and `opencodeModel` in OpenCode, `piProvider` and `piModel` in Pi.
   - Set the model to `"inherit"` to follow the session's model.
   - Set it to `"external"` to send every call to the external API. The provider value is then ignored.
2. **External API:** if no host model is set, `memoryModel`, `memoryApiUrl`, and `memoryApiKey` (below).
3. **Session model:** if neither is set, the session's own model.

Claude Code and Antigravity use step 2 only. Their hooks cannot call the session
model, so there is no Claude Code or Antigravity host model setting and no
session model path.

- Set `memoryModel`, `memoryApiUrl`, and `memoryApiKey` to turn on Claude Code and Antigravity capture, profile learning and preference learning.
- When the external API is not fully configured, Claude Code and Antigravity capture, profile learning and preference learning make no model calls. The web app logs the missing settings once, and the Settings page shows them.
- Confirmed `<user-preferences>` injection, memory retrieval and the `om-memory-system memory` command work without the external API.

See [Claude Code adapter](../hosts/claude-code-adapter.md#the-external-api-is-required) and [Antigravity adapter](../hosts/antigravity-adapter.md#configuration).

How failures are handled:

- If the host model fails and the external API is configured, OMMS uses the external API instead.
- With `"external"`, the external API is already the main call. A failure is not retried elsewhere.
- With `"external"` and an incomplete external API, auto-capture is off on that host. OMMS reports the missing settings.
- A half-configured external API (for example, a model without a key) also turns auto-capture off and reports the missing settings. OMMS does not switch models silently.

```jsonc
"opencodeProvider": "openai",
"opencodeModel": "gpt-5.6-luna",
"piProvider": "openai-codex",
"piModel": "gpt-5.6-luna",
```

Host models use OpenCode's or Pi's own sign-in. The host handles the login, token refresh, and provider routing, so you need no separate key here.

- The OpenCode provider name must match an entry from `opencode providers list`. The model must support structured JSON output.
- The Pi name must be in Pi's model list.

**Follow the session model:** `"inherit"`, or no setting at all, picks a concrete model at call time.

- In OpenCode, **auto-capture** records each prompt's model in the `context` hook and uses it again.
- In OpenCode, **profile learning** and other structured-output paths are not tied to one user message. They use the model of the latest model request the plugin saw. Before the first request, they use the most recent model in OpenCode's `model.json` recent list, preferring `opencodeProvider` when it is set. Headless OpenCode (`opencode run`, `opencode serve`, OpenChamber) writes no `model.json`. See [TDR-080](../tdr/080-inherit-failed-without-opencode-model-json.md).
- In Pi, `"inherit"` is the session's current model.

**External API** (step 2, and the fallback when a host model fails):

```jsonc
"memoryProvider": "openai-chat",
"memoryModel": "gpt-4o-mini",
"memoryApiUrl": "https://api.openai.com/v1",
"memoryApiKey": "sk-...",
```

**API key formats:**

```jsonc
"memoryApiKey": "sk-..."
"memoryApiKey": "file://~/.config/omms/secrets/memory-api.key"
"memoryApiKey": "env://OPENAI_API_KEY"
```

- A login web app started by the login item does not load your shell profile. An `env://` variable set only there does not resolve in it. The Settings page's External API card reports this.
- A `file://` key file works in every OMMS process.
- If an `env://` or `file://` key does not resolve, OMMS treats `memoryApiKey` as not set. It still loads the rest of the config.

`memoryProvider` modes:

- `openai-chat`: an OpenAI Chat Completions compatible API with tool (function) calling. It can work with compatible proxies such as LiteLLM, but only when the upstream model and the proxy keep tool calls.
- `openai-responses`: the OpenAI Responses API with function-call output.
- `anthropic`: the Anthropic Messages API with tool use.
- `google-gemini`: the Google Gemini API.
- `minimax`: a MiniMax endpoint compatible with Anthropic Messages.
  - Set `memoryApiUrl` to the global endpoint (`https://api.minimax.io`) or the China endpoint (`https://api.minimaxi.com`).
  - OMMS adds the `/anthropic/v1/messages` path and the `x-api-key` header.
  - MiniMax text models such as `MiniMax-M3` support the adaptive thinking modes this plugin uses through `memoryExtraParams`.
- `orcarouter`: an OpenAI-compatible model gateway with namespaced model IDs.
  - `memoryApiUrl` and `memoryModel` are optional. They default to `https://api.orcarouter.ai/v1` and `orcarouter/auto`. `orcarouter/auto` is a routing alias that picks a capable model for each request.
  - If you set `memoryModel`, use a namespaced ID such as `openai/gpt-5.5` or `deepseek/deepseek-v4-flash`. OrcaRouter rejects bare model names.
  - Only `memoryApiKey` is required:
    ```jsonc
    "memoryProvider": "orcarouter",
    "memoryApiKey": "<OrcaRouter API key>",
    ```
  - [OrcaRouter](https://www.orcarouter.ai) also runs gateway-level security for AI agents on the same endpoint. It screens every prompt and response and controls every tool call on a default-deny basis. You do not need to change application code.

### OpenRouter provider routing

OpenRouter sends each request to one of several providers. To choose which providers may see your memory text, set `provider` inside `memoryExtraParams`. OMMS copies `memoryExtraParams` into the body of every memory-model request, so `provider` reaches OpenRouter on every host and in every call.

```jsonc
"memoryProvider": "openai-chat",
"memoryApiUrl": "https://openrouter.ai/api/v1",
"memoryExtraParams": {
  "provider": {
    "data_collection": "deny",
    "zdr": true,
    "order": ["deepinfra"],
    "only": ["deepinfra"],
    "allow_fallbacks": false
  }
}
```

- `data_collection: "deny"`: OpenRouter skips providers that may store or train on prompts.
- `zdr: true`: OpenRouter uses zero data retention endpoints, and also endpoints that keep prompts for abuse checks when your OpenRouter account allows Safety Retention. Self-serve accounts allow it by default. For strict no retention, set **ZDR only** in your OpenRouter privacy settings or in a guardrail.
- `order`: provider slugs in the order OpenRouter tries them. A slug can be a provider (`deepinfra`) or a full endpoint slug (`google-vertex/us-east5`).
- `only`: OpenRouter may use only these provider slugs. It takes the same slugs as `order`.
- `allow_fallbacks: false`: OpenRouter fails the request instead of using another provider.

The **OpenRouter routing** block on the **External API** card of the Settings page sets these five fields. It lists the providers of a model, with their data policy. See [OpenRouter routing](../web-ui/web-ui-settings.md#openrouter-routing).

You can set other OpenRouter `provider` fields by hand, for example `sort`. The card keeps them when it saves. It also keeps every other `memoryExtraParams` member. A project config cannot change `provider`: when the global file has one, OMMS keeps it for every project, even when the project file sets `memoryExtraParams`.

### Reasoning level

Each endpoint reads its own reasoning field. OMMS copies it from `memoryExtraParams` into every memory-model request. The **Reasoning level** control on the **External API** card writes the field that matches the saved endpoint. See [Reasoning level](../web-ui/web-ui-settings.md#reasoning-level).

| Saved endpoint                         | Field in `memoryExtraParams`                         | Levels                  |
| -------------------------------------- | ---------------------------------------------------- | ----------------------- |
| OpenRouter (`openrouter.ai`)           | `"reasoning": { "effort": "low" }`, `"none"` for Off | The levels of the model |
| OpenRouter, model with on and off only | `"reasoning": { "enabled": true }` or `false`        | On, Off                 |
| DeepSeek (`api.deepseek.com`)          | `"thinking": { "type": "enabled" }` or `"disabled"`  | On, Off                 |
| Provider `openai-responses`            | `"reasoning": { "effort": "medium" }`                | Low, Medium, High       |
| Other `openai-chat` endpoint           | `"reasoning_effort": "high"`                         | Low, Medium, High       |

The providers `anthropic`, `minimax`, `google-gemini` and `orcarouter` have no control. Write their field by hand.

- OpenRouter ignores `thinking`, and DeepSeek ignores `reasoning`. The card warns when the saved field does not fit the saved endpoint. Saving a level replaces it.
- A level save removes `reasoning`, `reasoning_effort` and `thinking`, then writes the new field. It keeps every other member, such as `provider`, and the comments of the file.
- Default sends no reasoning field, so the model uses its own default.
- A project config that sets `memoryExtraParams` keeps the global reasoning field, as it keeps `provider`. When the project config sets `reasoning`, `reasoning_effort` or `thinking` itself, the project's field replaces the global one.
- A call that uses an OpenCode or Pi session model goes through the host. It does not send the field.

When OpenRouter chooses the provider (the **Let OpenRouter choose the provider** switch), the saved `provider` has no `order`, `only` or `allow_fallbacks`. The privacy fields `data_collection` and `zdr` stay. With both off, the card saves `provider` as an empty object (`{}`). OpenRouter then picks the provider.

## Embeddings

Embeddings power similarity search for memories and the user profile. Set them in the same global file.

- There is **no MLX backend**. Local embeddings use `@huggingface/transformers` with ONNX, not Apple MLX.
- **Local (default):** set only `embeddingModel`. On first use, OMMS downloads the model from Hugging Face and caches it under `{storagePath}/.cache` (default `~/.omms/data/.cache`). The default model, `Xenova/nomic-embed-text-v1`, downloads 548 MB (`onnx/model.onnx` is 547,552,426 bytes; the tokenizer and config files add about 0.7 MB). That figure comes from one download in a scratch home with `@huggingface/transformers` 4.2.0, the library OMMS uses, on 2026-11-16.
- **Remote (OpenAI-compatible):** set `embeddingApiUrl`. OMMS then calls `{embeddingApiUrl}/embeddings`. `embeddingApiKey` is optional. OMMS sends it as a Bearer token only when it is set. A server on your computer, such as Ollama or llama.cpp, needs no key. OMMS no longer reads the `OPENAI_API_KEY` environment variable for embeddings. To use it, set `"embeddingApiKey": "env://OPENAI_API_KEY"`. `embeddingApiKey` accepts the same formats as `memoryApiKey`: a literal key, `env://…`, or `file://…`.

| Key                   | Role                                                                                      |
| --------------------- | ----------------------------------------------------------------------------------------- |
| `embeddingModel`      | Hugging Face id (local) or API model name (remote). Default: `Xenova/nomic-embed-text-v1` |
| `embeddingDimensions` | Optional override. Usually leave it out; OMMS looks up dimensions in a built-in map       |
| `embeddingApiUrl`     | Base URL for an OpenAI-compatible embeddings API (no trailing path beyond `/v1`)          |
| `embeddingApiKey`     | Optional API key for that endpoint. Sent only when set                                    |

Recommended local models:

| Model                                | Dims | Notes                               |
| ------------------------------------ | ---- | ----------------------------------- |
| `Xenova/nomic-embed-text-v1`         | 768  | Default; multilingual, 8192 context |
| `Xenova/jina-embeddings-v2-base-en`  | 768  | English-only, 8192 context          |
| `Xenova/jina-embeddings-v2-small-en` | 512  | Faster, 8192 context                |
| `Xenova/all-MiniLM-L6-v2`            | 384  | Very fast, 512 context              |
| `Xenova/all-mpnet-base-v2`           | 768  | Good quality, 512 context           |

Example of remote OpenAI embeddings:

```jsonc
{
  "embeddingApiUrl": "https://api.openai.com/v1",
  "embeddingApiKey": "env://OPENAI_API_KEY",
  "embeddingModel": "text-embedding-3-small",
}
```

Change the embedder on the Settings page, in the **Embedding** card. The card tests the new values, writes the four embedding keys in one save, and re-embeds every memory. See [Settings page: Embedding](../web-ui/web-ui-settings.md#embedding). The general settings save refuses these keys.

If you change `embeddingModel` or the dimensions by hand, open the web UI and run the re-embed. OMMS flags a store file for a re-embed when its vector size or its stored model name differs from the configured embedder. A store file with no stored model name, from an older version, is flagged only on size. Choose one model for each data directory and keep it.

**Intel Mac (`darwin/x64`):** `onnxruntime-node@1.21.0` to `1.23.2` can crash OpenCode's embedded Bun `1.3.14` when the process exits after local embeddings (`Ort::Env` teardown, SIGILL).

- The fix shipped in `1.24.1`, but fixed releases still have no x64 native binding.
- So `omms` pins `onnxruntime-node@1.20.1`. It loads transformers through a CJS resolve shim, so OpenCode nested installs keep that binding.
- OMMS resolves transformers to an absolute path before it installs that shim. This stops OpenCode's Bun `--compile` host failing with `Cannot find module '@huggingface/transformers' from ''`.
- After you upgrade, clear OpenCode's nested plugin cache (`~/.cache/opencode/packages/om-memory-system@*`, or `opencode-mem@*` on installs before the migration) and reinstall. Or use a remote endpoint through `embeddingApiUrl`, with `embeddingApiKey` when the server needs one (example above).
- The pin stays until onnxruntime publishes a darwin/x64 build with the teardown fix.

## Memory scope

- `scope: "project"`: query only the current project. This is the default.
- `scope: "all-projects"`: query `search` / `list` across all project shards.
- `memory.defaultScope` sets the default query scope when no explicit scope is provided.

## Memory cleanup

OMMS deletes memories by age only when you turn it on. It is off by default.

```jsonc
{
  // Warning: this deletes memories. Global config only.
  "autoDeleteOldMemories": true, // default false
  "autoCleanupRetentionDays": 30, // default 30, whole numbers of 1 or more
}
```

- With `autoDeleteOldMemories` set to `true`, OMMS deletes each unpinned memory that nobody updated for `autoCleanupRetentionDays` days, in every project of the active [memory space](../features/memory-spaces.md). It also deletes saved prompts older than that, together with the memories captured from them, in the same run. It keeps pinned memories and memorisations. You cannot restore a deleted memory.
- The deletion runs at most once a day per OMMS process, on all four hosts: OpenCode after the idle capture, Pi after a turn settles, and the web app on a daily timer, which covers Claude Code and Antigravity.
- Turn it on with the switch on the **Memory cleanup** card of the Settings page. The page first shows how many memories it would delete now and asks you to confirm.
- Both keys are global only. A project file cannot change them.
- `autoCleanupEnabled` was removed in 7.0.0. OMMS ignores it, `true` or `false`, with no error and no warning. A config file written by an older OMMS therefore never deletes memories. OMMS does not change the file. You can delete the line. See [Upgrading](upgrading.md#automatic-memory-deletion-is-off-until-you-turn-it-on).
- The **Cleanup** button on the memory list does not change. After you confirm, it deletes the unpinned memories older than `autoCleanupRetentionDays`, whatever `autoDeleteOldMemories` says.
- Each run that deletes something, daily or from the **Cleanup** button, writes one log line, `Cleanup: old memories deleted`, with the number of memories and prompts, `retentionDays` and the trigger. It never holds memory text, ids or project names.

Daily housekeeping is separate and always runs, once a day per process, on all four hosts. It removes capture attempt records older than `captureAttemptRetentionDays`, capture retry rows older than `captureRetryRetentionHours` and expired cleanup undo records, and compacts the prompt database. It never deletes a memory or a prompt, and neither cleanup key changes it.

## Capture diagnostics

Every capture attempt, on Pi, OpenCode, Claude Code, and Antigravity, for live capture and history
imports, writes one `Capture attempt` line to `~/.omms/omms.log`. The line
holds metadata only: host, source (`live-capture` or `history-import`),
session ID, extraction path (`host-model` or `external-api`), provider, model,
the model's stop reason, the reply's content block types, prompt and reply
sizes in characters, duration, and the outcome. Each record also carries
`inputTokens`, `outputTokens`, `cacheReadTokens`, and `cacheWriteTokens`, summed
across loop iterations and set to `null` when the extraction path cannot observe
them; older rows keep `null`. It never holds prompt or reply text. A field the
path cannot observe is `null`; for example, OpenCode's own model reports no
block types for some server versions.

The outcome is `saved`, `skipped`, or `failed`. A failed attempt carries one
reason code:

| Reason            | Meaning                                                                 |
| ----------------- | ----------------------------------------------------------------------- |
| `call-error`      | The model call failed or threw before a reply was available.            |
| `empty-text`      | The reply had no text, for example only reasoning blocks.               |
| `truncated`       | The model stopped at its output length limit and the JSON is cut off.   |
| `invalid-json`    | The reply had text, but no JSON object could be read from it.           |
| `schema-mismatch` | The JSON is not a valid capture summary (for example an empty summary). |
| `persist-error`   | The summary was valid, but the memory could not be stored.              |

To count failures by reason:

```bash
grep '"Capture attempt' ~/.omms/omms.log | grep -o '"reason":"[a-z-]*"' | sort | uniq -c
```

### Capture traces (opt-in)

To see the full prompt and raw reply of each attempt, turn on tracing in the
**global** config:

```jsonc
{
  "captureTrace": true,
  "captureTraceRetentionDays": 7, // default 7, minimum 1
}
```

Each attempt then appends one JSON line to
`~/.omms/traces/capture-YYYY-MM-DD.jsonl` (next to the log file, so
`OMMS_LOG_FILE` moves it too). A trace entry has every field of the log line
plus `systemPrompt`, `userPrompt`, and `reply`.

**Traces can contain conversation content.** Before writing, OMMS replaces
text inside `<private>` tags, your configured API keys and tokens, and common
key formats (`sk-…`, `ghp_…`, `AKIA…`, JWTs, `Bearer` tokens, private key
blocks) with `[REDACTED]`. Pattern matching cannot catch every secret, so the
directory and files are readable only by you, and files older than
`captureTraceRetentionDays` are deleted each day and at every start, even
after you turn tracing off. Delete `~/.omms/traces/` at any time.

A project config (`.opencode/omms.jsonc`) can set `"captureTrace": false` to
stop tracing in that project. It cannot turn tracing on: a project value of
`true` is ignored and logged, so a cloned repository cannot start recording
your conversations. `captureTraceRetentionDays` is global only.

### Capture retry queue

When a live capture fails because the capture model cannot be reached, OMMS
keeps a copy of the turn and tries it again later. It queues a turn only for a
network failure, a timeout, or HTTP 408, 429 or 5xx. It does not queue a bad
key, a bad request or a bad model reply.

```jsonc
{
  "captureRetryRetentionHours": 72, // default 72, whole hours from 0 to 720
}
```

- The queue is in `~/.omms/data/user-prompts.db`, never in a project folder.
- OMMS removes `<private>` text and redacts secrets with the trace rules before
  it stores a turn. A turn over 256 KB is not queued. The queue holds at most
  20 MB.
- A turn is deleted when its retry saves a memory, when the retry skips it, when
  the retry fails for good, or after `captureRetryRetentionHours`.
- `0` turns the queue off. OMMS queues nothing, retries nothing, and deletes
  the waiting turns.
- `captureRetryRetentionHours` is global only. A project value is ignored.
- Running hosts use a changed value from their next retry pass or cleanup run.

## Removed settings

OMMS no longer reads `maxProfileItems`, `userProfileDisplayPreferences`, `userProfileDisplayPatterns` and `userProfileDisplayWorkflows`. An old file that sets them loads with no error and no warning. You can delete them.

## Troubleshooting

- **The config file cannot be read.** OpenCode and Pi show a notice when they start, Claude Code shows a message at session start, and the Settings page shows a banner. Each names the file, the line and the column of the first mistake, such as a missing comma. At start, OMMS uses its default settings until you fix the file. After a live edit, OMMS keeps the last settings it could read. The Settings page cannot save while the global file is broken. Its cards then show the last settings the web app could read, and its banner says so in the page language.
- **A value is out of range.** The same notice names the key, its line and the values it accepts, for example `autoCleanupRetentionDays` accepts whole numbers of 1 or more. OMMS uses that key's default and loads every other setting from the file, at start and after a live edit. Neither message quotes the value or the file text. The notice points to the Settings page only for a key the page can change.
- **A value that would turn on something risky.** For these keys a bad value turns the feature off for that load, and the notice says so:
  - `autoDeleteOldMemories` or `autoCleanupRetentionDays`: automatic memory deletion is off.
  - `autoBackfill`, `opencodeBackfillModel` or `piBackfillModel`: automatic import of past chats is off.
  - `autoCaptureEnabled`: automatic memory capture is off.
  - `userProfileAutoCleanupEnabled` or `userProfileAutoCleanupInterval`: automatic profile tidying is off.
  - `webServerAutoStart`: the web app does not start at login.
  - A switch written as text, such as `"false"`, counts as a bad value.
- Auto-capture failures do not block manual `memory` tool usage.
- If Claude Code captures nothing, look for `Claude Code capture is off` in `~/.omms/omms.log`. It names the missing external API settings. See [Claude Code adapter: Troubleshooting](../hosts/claude-code-adapter.md#troubleshooting).
- If Antigravity captures nothing, look for `Antigravity capture is off` in `~/.omms/omms.log`. It names the missing external API settings. See [Antigravity adapter: Troubleshooting](../hosts/antigravity-adapter.md#troubleshooting).
- To find out why captures fail, read the `reason` in the `Capture attempt` log lines, or turn on a capture trace. See [Capture diagnostics](#capture-diagnostics).
- If auto-capture reports that a provider is not connected, confirm the provider name with `opencode providers list` and configure that provider in opencode first.
- If a proxy or custom provider returns plain text instead of structured/tool output, choose another model/provider or use one of the manual provider modes above.
- For models that reject `temperature`, add `"memoryTemperature": false` when using manual API configuration.
- **Intel Mac (darwin/x64) local embedding:** if embedding init fails or OpenCode exits with SIGILL after local memory use, clear `~/.cache/opencode/packages/om-memory-system@*` (or `opencode-mem@*` on pre-migration installs) after upgrading so the nested install picks up the pinned `onnxruntime-node@1.20.1`, or switch to a remote embedding endpoint via `embeddingApiUrl` + `embeddingApiKey`. See [Embeddings](#embeddings). MLX is not supported.
