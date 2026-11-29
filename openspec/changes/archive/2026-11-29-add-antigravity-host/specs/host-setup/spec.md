## MODIFIED Requirements

### Requirement: Setup finds each host and prints a plan

The terminal command SHALL offer `setup` (also `npx om-memory-system@latest setup`). It SHALL look for OpenCode, Pi, Claude Code and Antigravity (`agy`). For each host found it SHALL check, through the host's own configuration or command, whether OMMS is registered. Before any change it SHALL print a plan: each host found with its version, the commands it will run and the files it will change, each host already set up, each absent host, and the first-run notice text.

#### Scenario: Plan for three cases

- **WHEN** OpenCode is found without OMMS, Pi is found with OMMS, and Claude Code is not found
- **THEN** the plan SHALL list the OpenCode command, say Pi is already set up, and say Claude Code was not found

#### Scenario: Old host version

- **WHEN** OpenCode 2.0.10 is found
- **THEN** the plan SHALL warn that OpenCode 2.0.22 or later is needed for every feature

#### Scenario: Antigravity set up after a Claude Code import

- **WHEN** `agy plugin list --json` lists an `omms` plugin whose `source` reads `claude-code` but whose folder holds `.antigravity-plugin/plugin.json`
- **THEN** the plan SHALL say Antigravity is already set up

#### Scenario: Antigravity found

- **WHEN** `agy` is on the `PATH` and `agy plugin list --json` lists no `omms` plugin
- **THEN** the plan SHALL list the command `agy plugin install https://github.com/cmdaltctr/omms/tree/stable`

### Requirement: Setup installs only through each host's own command

`setup` SHALL install OMMS with `opencode plugin add om-memory-system` for OpenCode, `pi install npm:om-memory-system` for Pi, and `claude plugin marketplace add https://github.com/cmdaltctr/omms.git` then `claude plugin install omms@omms` for Claude Code, and `agy plugin install https://github.com/cmdaltctr/omms/tree/stable` for Antigravity. It SHALL skip the marketplace step when Claude Code already lists the `omms` marketplace.

#### Scenario: Two hosts found

- **WHEN** OpenCode and Pi are on the `PATH`, Claude Code is not, and the user answers yes
- **THEN** `setup` SHALL run `opencode plugin add om-memory-system` and `pi install npm:om-memory-system`
- **AND** it SHALL run no Claude Code command and no Antigravity command

#### Scenario: Claude Code marketplace already added

- **WHEN** Claude Code lists the `omms` marketplace but not the `omms@omms` plugin
- **THEN** `setup` SHALL run only `claude plugin install omms@omms` for Claude Code

### Requirement: Setup prints the next step for each host

After the run, `setup` SHALL print one result line and the next step for each host: restart OpenCode and run `opencode service restart`; restart Pi; start a new Claude Code session; or start a new Antigravity conversation. When Claude Code or Antigravity capture is not ready, that host's next step SHALL say that capture needs the external API and give the Settings page link to the External API card. A host that `setup` did not change SHALL get no restart or new-session step.

#### Scenario: Claude Code without an external API

- **WHEN** `setup` installs the Claude Code plugin and the external API is not configured
- **THEN** the Claude Code next step SHALL name the external API and give the Settings link

#### Scenario: Pi installed

- **WHEN** `setup` installs OMMS into Pi
- **THEN** the Pi next step SHALL say to restart Pi

#### Scenario: Pi already set up

- **WHEN** `setup` installs OMMS into OpenCode and Pi was already set up
- **THEN** the Pi result line SHALL say it was already set up
- **AND** `setup` SHALL NOT tell the user to restart Pi

#### Scenario: Antigravity without an external API

- **WHEN** `setup` installs the Antigravity plugin and the external API is not configured
- **THEN** the Antigravity next step SHALL name the external API and give the Settings link

### Requirement: Doctor checks Node and each host found

`doctor` SHALL check the Node version against the package minimum. For each host found it SHALL check the version against the host's minimum (OpenCode 2.0.22, Claude Code 2.1.295, Pi 0.86.1, Antigravity CLI 1.3.2) and whether OMMS is registered. For OpenCode it SHALL check the `cli.json` entry. It SHALL print no row for a host that is not found.

#### Scenario: Pi only

- **WHEN** only Pi is installed and OMMS is registered with Pi
- **THEN** `doctor` SHALL print Pi rows and no OpenCode, Claude Code or Antigravity row

#### Scenario: Old host

- **WHEN** OpenCode 2.0.10 is found
- **THEN** the OpenCode version row SHALL fail and its fix SHALL say to update OpenCode to 2.0.22 or later

#### Scenario: Missing cli.json entry

- **WHEN** OpenCode is found and `cli.json` lacks the entry
- **THEN** the OpenCode auto-update row SHALL warn and its fix SHALL give the `setup` command or the manual step

### Requirement: Each host shows the first-run notice in its own way

Pi SHALL show the notice as a Pi notification. OpenCode SHALL show it through its terminal interface, and SHALL write it to the OpenCode log while no terminal interface has shown it. Claude Code SHALL show it to the user at the first `SessionStart` in the hook answer, and SHALL NOT add it to the model's context. `setup` SHALL print the same text before it asks.

#### Scenario: Claude Code first session

- **WHEN** the first Claude Code `SessionStart` runs with a hook that can show user lines
- **THEN** the user SHALL see the notice and the model context SHALL NOT contain it

#### Scenario: OpenCode without a terminal interface

- **WHEN** OpenCode runs as `opencode serve` with no terminal interface
- **THEN** the notice SHALL appear in the OpenCode log

## ADDED Requirements

### Requirement: Setup writes no host data

`setup` SHALL NOT write to OpenCode's database, to Pi session files, to any Antigravity folder, or to any host file except the OpenCode `cli.json` entry.

#### Scenario: Antigravity install

- **WHEN** `setup` installs the Antigravity plugin
- **THEN** it SHALL run only `agy plugin install`
- **AND** it SHALL write no file under `~/.gemini`

### Requirement: Antigravity shows the first-run notice outside the conversation

Antigravity SHALL NOT show the first-run notice in the conversation, because its hooks can only add text to the model's context or show it as an error. For Antigravity, `setup` and the `/memory/antigravity` view SHALL show the notice.

#### Scenario: Antigravity first conversation

- **WHEN** the first Antigravity `SessionStart` runs after setup
- **THEN** the hook SHALL NOT add the first-run notice to the conversation
- **AND** `/memory/antigravity` SHALL show the notice until the user dismisses it
