## ADDED Requirements

### Requirement: Setup adds the Antigravity CLI statusLine entry to an existing settings.json

When `agy` is found and `~/.gemini/antigravity-cli/settings.json` exists without `statusLine`, `setup` SHALL merge a `statusLine` object (`type: "command"`, `command` running `~/.omms/bin/omms-launch.mjs` with `antigravity-statusline`, `stack_with_default: true`). It SHALL re-read before writing, preserve other keys, comments, formatting, symlinks, and permissions, and name the file in the plan.

#### Scenario: Existing settings.json without statusLine

- **WHEN** `~/.gemini/antigravity-cli/settings.json` holds `{"colorScheme": "dark"}` and the user runs `setup --yes`
- **THEN** after `setup` the file SHALL still hold `"colorScheme": "dark"` and SHALL hold `"statusLine"` with `"type": "command"`, `"stack_with_default": true`, and `"command"` invoking `omms-launch.mjs` with `antigravity-statusline`

#### Scenario: Status line already configured for OMMS

- **WHEN** `~/.gemini/antigravity-cli/settings.json` already has a `statusLine` object whose `command` includes `antigravity-statusline` (even if `enabled` is `false` or `padding` is customised)
- **THEN** `setup` SHALL leave the file unchanged and report the entry as present

#### Scenario: settings.json is a symbolic link

- **WHEN** `~/.gemini/antigravity-cli/settings.json` is a symbolic link to a file in a dotfiles folder and lacks `statusLine`
- **THEN** after `setup` the link SHALL remain a symbolic link and its target file SHALL hold the merged `statusLine` entry

### Requirement: Setup leaves custom Antigravity statusLine entries untouched

When `~/.gemini/antigravity-cli/settings.json` already defines a `statusLine` command that does not reference `antigravity-statusline`, `setup` SHALL leave the file unchanged and print a note with a one-line snippet showing how to include OMMS from the user's own script.

#### Scenario: User already has a custom statusLine script

- **WHEN** `~/.gemini/antigravity-cli/settings.json` holds `{"statusLine": {"type": "command", "command": "~/.gemini/antigravity-cli/my-status.sh"}}`
- **THEN** `setup` SHALL leave `settings.json` unchanged
- **AND** `setup` SHALL NOT prompt to change Antigravity when the plugin is already installed
- **AND** `setup` SHALL print a note with the one-line command snippet to call `antigravity-statusline`

### Requirement: Setup never creates or repairs Antigravity settings.json

When `~/.gemini/antigravity-cli/settings.json` does not exist, cannot be parsed as a JSON object, or holds a non-object `statusLine` value, `setup` SHALL NOT create or modify it and SHALL print the manual step.

#### Scenario: No settings.json yet

- **WHEN** `agy` is found and `~/.gemini/antigravity-cli/settings.json` does not exist
- **THEN** `setup` SHALL NOT create `settings.json`
- **AND** `setup` SHALL print a note explaining how to initialise Antigravity CLI and run `setup` again

#### Scenario: Broken settings.json

- **WHEN** `~/.gemini/antigravity-cli/settings.json` contains invalid JSON or a non-object `statusLine` value
- **THEN** `setup` SHALL leave the file unchanged and print the manual step

## MODIFIED Requirements

### Requirement: Doctor checks Node and each host found

`doctor` SHALL check the Node version against the package minimum. For each host found it SHALL check the version against the host's minimum (OpenCode 2.0.22, Claude Code 2.1.295, Pi 0.86.1, Antigravity CLI 1.3.2) and whether OMMS is registered. For OpenCode it SHALL check the `cli.json` entry. For Antigravity it SHALL check the `statusLine` entry in `~/.gemini/antigravity-cli/settings.json`. It SHALL print no row for a host that is not found.

#### Scenario: Pi only

- **WHEN** only Pi is installed and OMMS is registered with Pi
- **THEN** `doctor` SHALL print Pi rows and no OpenCode, Claude Code or Antigravity row

#### Scenario: Old host

- **WHEN** OpenCode 2.0.10 is found
- **THEN** the OpenCode version row SHALL fail and its fix SHALL say to update OpenCode to 2.0.22 or later

#### Scenario: Missing cli.json entry

- **WHEN** OpenCode is found and `cli.json` lacks the entry
- **THEN** the OpenCode auto-update row SHALL warn and its fix SHALL give the `setup` command or the manual step

#### Scenario: Antigravity statusLine present

- **WHEN** `agy` is found and `~/.gemini/antigravity-cli/settings.json` has the OMMS `statusLine` entry
- **THEN** the Antigravity status line row SHALL pass

#### Scenario: Antigravity statusLine unset or custom

- **WHEN** `agy` is found and `~/.gemini/antigravity-cli/settings.json` lacks `statusLine` or holds a custom non-OMMS `statusLine`
- **THEN** the Antigravity status line row SHALL warn with a plain reason and fix (the `setup` command when unset, or the one-line inclusion snippet when custom)
- **AND** that warning alone SHALL NOT cause `doctor` to exit with code `1`

### Requirement: Setup writes no host data

`setup` SHALL NOT write to OpenCode's database, to Pi session files, to any Antigravity plugin or conversation folder, or to any host file except the OpenCode `cli.json` entry and the Antigravity CLI `settings.json` `statusLine` entry.

#### Scenario: Antigravity install

- **WHEN** `setup` installs the Antigravity plugin and `~/.gemini/antigravity-cli/settings.json` does not exist
- **THEN** it SHALL run only `agy plugin install`
- **AND** it SHALL write no file under `~/.gemini`

#### Scenario: Antigravity install with existing settings.json

- **WHEN** `setup` runs with an existing `~/.gemini/antigravity-cli/settings.json` that has no `statusLine`
- **THEN** `setup` SHALL modify only the `statusLine` key in that `settings.json` file and SHALL write no other file under `~/.gemini`
