## MODIFIED Requirements

### Requirement: The Memory overview shows one card per host and a Shared card

`/memory` SHALL show five cards of equal size in this order: Pi, OpenCode, Claude Code, Antigravity and Shared. Each host card SHALL show the host's avatar, its name and one status line built from that host's import, backfill and live capture state. A host that is set up, not paused and not failed SHALL read `Running` while automatic import is on, and `Automatic import off` while it is off, followed by the date of its last history import and the time of its last live save when each is known, for example `Running · history imported 19 Oct · last saved today 18:52`. A paused host SHALL read for example `Paused · 0 pending`. The Shared card SHALL say that its settings apply to every host. Activating a card SHALL open its view. Below the cards, an **Import all hosts** panel SHALL hold the readiness checklist and the **Import all hosts** button defined by the one-button import requirement, for every host that is set up, and SHALL say that it makes model calls that can cost money. On a viewport narrower than 640 px the cards SHALL form a two-column grid without horizontal scrolling.

#### Scenario: Opening the overview

- **WHEN** the user opens `/memory`
- **THEN** the page SHALL show the Pi, OpenCode, Claude Code, Antigravity and Shared cards in that order
- **AND** each host card SHALL show a status line for that host

#### Scenario: A host that finished its last run

- **WHEN** OpenCode is set up, not paused, not failed, automatic import is on, and its last run ended with nothing pending
- **THEN** the OpenCode card SHALL read `Running` and SHALL show the date of the history import as a second detail, for example `history imported 19 Oct`
- **AND** the card SHALL NOT read only `Imported` with a date

#### Scenario: Automatic import is off

- **WHEN** the user turned off **Import past chats automatically** and no run is active for Pi
- **THEN** the Pi card SHALL read `Automatic import off` and SHALL NOT read `Running`

#### Scenario: Opening a host from the overview

- **WHEN** the user activates the OpenCode card with a pointer or with Enter or Space
- **THEN** the page SHALL navigate to `/memory/opencode`

#### Scenario: Phone width

- **WHEN** the viewport is 390 px wide
- **THEN** the cards SHALL show in two columns: two rows of two and a last row with the Shared card
- **AND** the page SHALL NOT scroll horizontally

#### Scenario: Antigravity card

- **WHEN** Antigravity is set up, the external API is set up and automatic import is on
- **THEN** the Antigravity card SHALL show its avatar, the name `Antigravity` and a status line such as `Running · history imported 19 Oct · last saved today 18:52`
- **AND** activating it SHALL open `/memory/antigravity`

### Requirement: A host view shows only that host

`/memory/pi`, `/memory/opencode`, `/memory/claude-code` and `/memory/antigravity` SHALL show only the named host's content, in this order: the status header, the import panel (readiness checklist, model line, **Import new chats**, progress, result and the closed **Customise** section), the host's sessions that need a folder, and the host's own settings (backfill model and automatic import). A compact card switcher SHALL stay at the top with the current host marked, and SHALL include Shared. The same switcher SHALL stay at the top of the Shared view, with Shared marked. The chosen view SHALL survive a reload, and the browser Back action SHALL return to the previous view. A host view SHALL NOT show another host's sessions, models or state.

#### Scenario: Reloading a host view

- **WHEN** the user reloads `/memory/opencode`
- **THEN** the OpenCode view SHALL open again

#### Scenario: Switching from Shared

- **WHEN** the user is on `/memory/shared`
- **THEN** the five cards SHALL show at the top with Shared marked as current
- **AND** activating Pi SHALL open `/memory/pi`

#### Scenario: Switching hosts

- **WHEN** the user is on `/memory/opencode` and activates Pi in the switcher
- **THEN** the page SHALL show only Pi's content at `/memory/pi`
- **AND** Back SHALL return to `/memory/opencode`

#### Scenario: Opening a host view

- **WHEN** the user opens `/memory/pi`
- **THEN** **Import new chats** SHALL be visible without opening any section
- **AND** the **Customise** section SHALL be closed

### Requirement: The Memory overview shows a Memory injection section below the host cards

`/memory` SHALL show a "Memory injection" section below the host cards and the **Import all hosts** row, with: an "Inject memories at session start" switch noting it adds to the first message of a new session; a 500-character text area for `openingContextQuery`; a "Subagent memory" switch; and a "Restore memories after compaction or resume" switch with its memory limit. It SHALL say the options apply to OpenCode V2, Pi and Claude Code, that Antigravity uses only the session-start option, and which ones a project can turn on.

#### Scenario: Where the section sits

- **WHEN** the user opens `/memory`
- **THEN** the Memory injection section SHALL come after the Pi, OpenCode, Claude Code, Antigravity and Shared cards and after the Import all hosts row
- **AND** the Settings page SHALL show no Memory injection section

#### Scenario: The section shows current values

- **WHEN** the global file sets `openingContext` to `true` and a custom query
- **THEN** the section SHALL show the switch on and the custom query

#### Scenario: The section shows defaults

- **WHEN** the global file sets none of the options
- **THEN** the section SHALL show "Inject memories at session start" off, the query `project architecture, setup, conventions and key decisions`, "Subagent memory" on, and "Restore memories after compaction or resume" on with limit 10

#### Scenario: The host note

- **WHEN** the user reads the section
- **THEN** it SHALL name OpenCode V2, Pi and Claude Code, and SHALL say Antigravity uses only the session-start option
- **AND** it SHALL NOT mention OpenCode V1

#### Scenario: The project note

- **WHEN** the user reads the section
- **THEN** it SHALL say a project configuration can only turn off the session-start and subagent options, and can turn the restore on or off

#### Scenario: Phone width

- **WHEN** the viewport is 390 px wide
- **THEN** the switches, the text area and the limit field SHALL fit the width
- **AND** the page SHALL NOT scroll horizontally

#### Scenario: Translations

- **WHEN** the user picks Chinese or Arabic
- **THEN** every label, note and message in the section SHALL show in that language
