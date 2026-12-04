---
name: omms-memory
description: Search and save OMMS project memory. Use before you debug or investigate a problem, when the user refers to earlier work ("we fixed this before", "last time", "remember", "did we"), and before a decision about project conventions. Use after the user makes a decision, you fix a bug, or the user states a preference.
---

# OMMS project memory

OMMS keeps memories for each project: earlier fixes, decisions, and conventions. At the start of a session OMMS adds the closest matches to the context. That list is partial. Search the full store before you work out an answer again.

## How to call OMMS

- If your tool list has a `memory` tool, use it. Pi, OpenCode, and Antigravity call it `memory`. Claude Code with the OMMS plugin calls it `mcp__omms__memory`.
- If no `memory` tool is listed, run the `om-memory-system memory` command with your command tool (Bash, or `run_command` in Antigravity) from the project directory. Each command prints one JSON document. A result with `"success": false` has an `error` field.

## Using OMMS in Claude Code

- Recall arrives as added context. The user sees it as `▸ ● memory [mode=…]` rows at the top of your reply. The context holds the closest matches only.
- When `mcp__omms__memory` is listed, call it. Do not run the command through Bash.
- The tool refuses the `import`, `export`, `migrate` and `list-shards` modes. Tell the user to run them with `om-memory-system memory` in a terminal.
- With hand-written hooks or an older plugin, no `memory` tool is listed. Then run `om-memory-system memory` through Bash.
- Each injected memory shows its id. When the user asks you to remove that memory, pass the id to `forget`.
- Memory spaces keep separate stores. The context line `Active memory space: <name>` names the one in use. Use `space` mode to list or switch spaces when the user asks. Deleting a space and moving memories between spaces are only possible in the web app. Export and import of a space run in the web app or with `om-memory-system space` in a terminal; the tool refuses them.
- Capture runs after each reply in the background. Do not save the same turn again, unless it holds a decision, a fix or a preference that the user asked you to keep.

## Using OMMS in Antigravity

- When the `memory` tool is listed, call it instead of `run_command`. Pass `directory` with the workspace path when needed so OMMS resolves that project's store.
- The tool refuses the `import`, `export`, `migrate` and `list-shards` modes. Tell the user to run them with `om-memory-system memory` in a terminal.
- When no `memory` tool is listed, run `om-memory-system memory` with the `run_command` tool from the workspace folder.
- Recall arrives once per prompt as a system message wrapped in the OMMS retrieval tag, holding the closest matches only. When `visibleRecall` is on, Antigravity also renders an inline visible recall summary showing each recalled memory's ID; pass the ID from recall or a search to `forget` when the user asks to remove a memory.
- Capture runs after each reply in the background. Do not save the same turn again, unless it holds a decision, a fix or a preference that the user asked you to keep.
- User-only notices may appear inline when capture needs the external API or profile learning finishes. If a system message says capture needs the external API and no inline notice was shown, tell the user once. Searching and saving with `memory` or the command still work.

## When to search

Search first:

- before you debug or investigate a problem;
- when the user refers to earlier work, for example "we fixed this before", "last time", "remember", or "did we";
- before a decision about project conventions, tools, or structure.

Use `recall` instead when the user quotes a memorisation ID or asks what was planned or memorised, for example "what were we gonna do with the release notes" or "what did I memorise". Recall searches memorisations only. When the user asks for the memorisation labelled X, use `recall` with `tags: "X"`, not `search`. Use `search` for other questions about earlier work.

```text
memory({ mode: "recall", query: "<ms- ID or topic>" })
memory({ mode: "recall", tags: "<label1,label2>" })
```

With the command:

```bash
om-memory-system memory recall "<ms- ID or topic>"
om-memory-system memory recall --tags "<label1,label2>"
```

A labelled recall returns only memorisations that carry every label. Add a query to narrow by text as well.

With the `memory` tool:

```text
memory({ mode: "search", query: "<keywords>" })
```

With the command:

```bash
om-memory-system memory search "<query>"
```

- Use technical keywords, for example `"database choice"` or `"webhook retry policy"`.
- If the first search finds nothing, try two or three other keyword sets: the error text, the file name, the tool name.
- If the project search finds nothing, search every project: `scope: "all-projects"` with the tool, or `--scope all-projects` with the command.
- Each result has `id`, `content`, `similarity` (0 to 100), and `type` when the memory has one. Add a limit (`limit: N` or `--limit N`) to get fewer results.

## When to save

After the user makes a decision, after you fix a bug, or after the user states a preference, save one short memory.

With the `memory` tool:

```text
memory({ mode: "add", content: "<one or two sentences>", type: "<type>", tags: "<tag1,tag2>" })
```

With the command:

```bash
om-memory-system memory add --content "<one or two sentences>" --type <type> --tags "<tag1,tag2>"
```

- Write the content so that it makes sense without the conversation. Name the files, tools, and reasons.
- Save a personal working preference that applies to all projects with mode `profile` (`om-memory-system memory profile --content "<preference>"`).

Types:

| Type            | Use for                                   |
| --------------- | ----------------------------------------- |
| `decision`      | A choice and its reason                   |
| `bug-fix`       | A bug, its cause, and the fix             |
| `feature`       | A feature that was added                  |
| `refactor`      | A change of structure with no new feature |
| `configuration` | A setting, environment, or build change   |
| `analysis`      | A finding from an investigation           |
| `discussion`    | A conclusion from a discussion            |
| `other`         | Anything else                             |

## Modes

| Mode          | Options                                                                                                                                      |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `search`      | query, limit, scope                                                                                                                          |
| `memorise`    | content, or topic, done, doing and next for a session snapshot; tags (labels)                                                                |
| `recall`      | query (a memorisation ID or topic), tags (labels), limit                                                                                     |
| `add`         | content, type, tags                                                                                                                          |
| `list`        | limit, scope                                                                                                                                 |
| `forget`      | the memory id                                                                                                                                |
| `space`       | action (`list`, `status`, `create`, `use`, `archive`, `unarchive`, `preview`, `copy`, `link`, `unlink`), name, to, since, until, project, in |
| `profile`     | no options to show the profile; content to save a preference                                                                                 |
| `list-shards` | none                                                                                                                                         |
| `migrate`     | the old path or hash, dry run                                                                                                                |
| `export`      | the output file                                                                                                                              |
| `import`      | the input file, dry run                                                                                                                      |
| `help`        | none                                                                                                                                         |

The command takes each option as a flag, for example `--query`, `--limit`, `--scope`, `--id`, and `--directory <path>` for a different project. Run `om-memory-system memory --help` for the full list.

Space options: `to` names the target space of a preview or copy; `since` and `until` are inclusive ISO 8601 dates; `project` is the project tag; `in` names the space that owns a link (the active space by default). A recalled memory from a linked space carries `space="<name>"`. `forget` and `edit` refuse such a memory and name its space.

## Safety

- Never store secrets: API keys, tokens, passwords, or private keys.
- OMMS removes text inside `<private>...</private>` tags before storage. Content that is fully private is not stored.
- Do not use `forget` unless the user asks you to remove a memory.
