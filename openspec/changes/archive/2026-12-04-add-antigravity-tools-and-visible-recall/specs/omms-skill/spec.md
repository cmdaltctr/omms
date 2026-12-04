## MODIFIED Requirements

### Requirement: The skill tells the agent when and how to search

The skill description SHALL name the triggers: before debugging or investigating a problem; when the user refers to earlier work ("we fixed this before", "last time", "remember", "did we"); and before a decision about project conventions. The instructions SHALL say to search the full store before investigating, with several keyword searches when the first finds nothing, and to widen to all projects when the project search finds nothing. They SHALL use the host's `memory` tool when it is in the tool list (`memory` in Pi, OpenCode and Antigravity, and `mcp__omms__memory` in Claude Code), and `om-memory-system memory` only when no `memory` tool is listed. They SHALL say when to save a memory and SHALL forbid storing secrets.

#### Scenario: A host with the memory tool

- **WHEN** the skill loads in Pi or OpenCode
- **THEN** its instructions SHALL direct searches to the `memory` tool with mode `search`

#### Scenario: Claude Code with the OMMS plugin

- **WHEN** the skill loads in Claude Code and `mcp__omms__memory` is in the tool list
- **THEN** its instructions SHALL direct searches to that tool with mode `search`, not to Bash

#### Scenario: Antigravity with the OMMS MCP server

- **WHEN** the skill loads in Antigravity and the `memory` tool is in the tool list
- **THEN** its instructions SHALL direct searches to the `memory` tool with mode `search`, not to `run_command`

#### Scenario: A host without the memory tool

- **WHEN** the skill loads in Claude Code with hand-written hooks and no `memory` tool
- **THEN** its instructions SHALL direct searches to `om-memory-system memory search`

### Requirement: omms-remember saves with memorise and reports the ID

The omms-remember skill SHALL tell the agent to save the snapshot with the `memory` tool in mode `memorise`, or text the user names with `content`, and to tell the user the returned ID. It SHALL name Pi, OpenCode and Antigravity as using `memory`, and Claude Code with the OMMS plugin as using `mcp__omms__memory`. It SHALL use `om-memory-system memory memorise` only when no `memory` tool is listed, and SHALL forbid storing secrets.

#### Scenario: Claude Code with the OMMS plugin

- **WHEN** the skill runs in Claude Code and `mcp__omms__memory` is in the tool list
- **THEN** the agent saves through that tool with mode `memorise` and replies with the `ms-` ID

#### Scenario: Antigravity with the OMMS MCP server

- **WHEN** the skill runs in Antigravity and the `memory` tool is in the tool list
- **THEN** the agent saves through that tool with mode `memorise` and replies with the `ms-` ID

## ADDED Requirements

### Requirement: The skill has a section on using OMMS in Antigravity

The `omms-memory` skill SHALL keep one section titled "Using OMMS in Antigravity" covering the `memory` tool, refused modes, `run_command` fallback, inline recall visibility, background capture, and external API notices.

#### Scenario: Antigravity loads the skill

- **WHEN** Antigravity loads `omms-memory`
- **THEN** the "Using OMMS in Antigravity" section SHALL tell the agent to call the `memory` tool when listed (passing `directory` when needed) and list refused modes `import`, `export`, `migrate`, and `list-shards`
- **AND** it SHALL keep the `run_command` fallback (`om-memory-system memory`), inline recall ID guidance for `forget`, background capture note, and external API notice rule
