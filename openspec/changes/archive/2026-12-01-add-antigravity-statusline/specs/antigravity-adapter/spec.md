## ADDED Requirements

### Requirement: Antigravity CLI shows OMMS status through a status-line command

OMMS SHALL provide `om-memory-system antigravity-statusline` for the Antigravity CLI `statusLine` setting. It SHALL probe `/api/health` within 1,000 ms without starting the web app, print one line using the shared glyph table (`omms: ✔`, `omms: ✔ capture off`, or `omms: ✘ web app off`), ignore stdin, send logs and notices to stderr, and always exit `0`.

#### Scenario: Web app running and capture ready

- **WHEN** `om-memory-system antigravity-statusline` runs and `/api/health` answers `{"success": true, "status": "ok", "claudeCapture": "ready"}`
- **THEN** standard output SHALL contain one green line reading `omms: ✔`
- **AND** the command SHALL exit with code `0`

#### Scenario: External API capture needs setup

- **WHEN** `om-memory-system antigravity-statusline` runs and `/api/health` answers `{"success": true, "status": "ok", "claudeCapture": "needs-setup"}`
- **THEN** standard output SHALL contain one yellow line reading `omms: ✔ capture off`
- **AND** the command SHALL exit with code `0`

#### Scenario: Web app behind Basic Auth or older health payload

- **WHEN** `/api/health` answers HTTP `401` or omits the `claudeCapture` field while reporting `success: true`
- **THEN** standard output SHALL contain one green line reading `omms: ✔`

#### Scenario: Web app stopped or disabled

- **WHEN** no OMMS web app answers on the configured port, or `webServerEnabled` is `false`
- **THEN** standard output SHALL contain one red line reading `omms: ✘ web app off`
- **AND** the command SHALL NOT start the web app
- **AND** it SHALL exit with code `0`

#### Scenario: First run with no OMMS config file

- **WHEN** `om-memory-system antigravity-statusline` runs in a home directory with no `omms.jsonc`
- **THEN** standard output SHALL contain only the single status line and no config creation notice
- **AND** the command SHALL exit with code `0`

### Requirement: Antigravity status-line colours respect NO_COLOR

`om-memory-system antigravity-statusline` SHALL colour its output with standard ANSI codes (green for connected, yellow for `capture off`, red for `web app off`, dim for an update suffix). When `NO_COLOR` is non-empty, it SHALL emit plain text with no ANSI escape codes.

#### Scenario: NO_COLOR set

- **WHEN** `NO_COLOR=1` is set in the environment and `om-memory-system antigravity-statusline` runs
- **THEN** standard output SHALL hold plain text with no ANSI escape codes

### Requirement: Antigravity status-line caches npm update checks

When `OMMS_DISABLE_UPDATE_CHECK` is not `1`, `om-memory-system antigravity-statusline` SHALL cache npm `latest` lookups in `~/.omms/antigravity-statusline-update.json` (6-hour TTL for a version, 10-minute TTL after failure). On cache miss it SHALL query npm within 1,500 ms alongside `/api/health` and append ` · <version> available` when newer.

#### Scenario: Fresh cache with newer release

- **WHEN** `~/.omms/antigravity-statusline-update.json` holds a newer stable version checked less than 6 hours ago
- **THEN** `om-memory-system antigravity-statusline` SHALL make no npm network request
- **AND** standard output SHALL append ` · <version> available`

#### Scenario: Offline failure does not stall repeated calls

- **WHEN** the npm registry is unreachable on a cache miss
- **THEN** `om-memory-system antigravity-statusline` SHALL print the health status line within budget, exit `0`, and cache the failed check so the next invocation within 10 minutes makes no npm request

#### Scenario: Update check turned off

- **WHEN** `OMMS_DISABLE_UPDATE_CHECK` is `1`
- **THEN** `om-memory-system antigravity-statusline` SHALL make no npm request and SHALL NOT append an update suffix
