# Spec Delta

## MODIFIED Requirements

### Requirement: Hooks never block Claude Code

Every `claude-hook` command SHALL exit with code 0 and print exactly one JSON object to stdout, even on fresh installs before a config template exists, or when stdin hangs, the web app is unreachable, or a request times out. All template notices, logs, and warnings SHALL go to stderr.

#### Scenario: The web app is down and cannot start

- **WHEN** `UserPromptSubmit` runs while the web app is not running and the on-demand start fails
- **THEN** the hook SHALL exit with code 0 within its timeout
- **AND** the prompt SHALL reach Claude without added context
- **AND** the OMMS log SHALL record one metadata line with the event name and the failure code

#### Scenario: Fresh install with no config file

- **WHEN** `claude-hook` runs in a home directory with no `omms.jsonc`
- **THEN** stdout SHALL hold only one valid JSON object and template creation notices SHALL go to stderr

#### Scenario: Standard input never closes

- **WHEN** the hook receives no EOF on stdin
- **THEN** it SHALL stop waiting after its time limit and exit with code 0

### Requirement: The Claude plugin updates itself when npm has a newer release

At `SessionStart`, Claude plugin self-update SHALL resolve `claude` (including `~/.local/bin`), check npm `latest` within a bounded timeout matching the hook budget, and share the non-throwing atomic marker flow that writes cooldown markers only after detached spawn succeeds.

#### Scenario: A release is approved before the session starts

- **WHEN** the plugin is 4.12.0 and npm `latest` is 4.13.0
- **THEN** a new session SHALL start the background plugin update
- **AND** the log SHALL hold a `Claude plugin self-update` record with code `started`

#### Scenario: The plugin is current

- **WHEN** the plugin and npm `latest` are both 4.13.0
- **THEN** OMMS SHALL NOT start an update

#### Scenario: Two sessions start close together

- **WHEN** a session started the update for 4.13.0 one minute ago and another session starts
- **THEN** the second session SHALL NOT start another update

#### Scenario: The check is turned off

- **WHEN** `OMMS_DISABLE_UPDATE_CHECK` is `1`
- **THEN** OMMS SHALL NOT contact npm and SHALL NOT start an update

#### Scenario: Claude CLI installed in ~/.local/bin

- **WHEN** `claude` resides in `~/.local/bin` and a newer OMMS release exists
- **THEN** self-update SHALL locate `claude`, start the detached update within the hook budget, and exit 0
