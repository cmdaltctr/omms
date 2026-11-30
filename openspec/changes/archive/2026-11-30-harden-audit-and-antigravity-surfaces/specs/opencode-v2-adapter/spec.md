# Spec Delta

## MODIFIED Requirements

### Requirement: OpenCode capture runs from the v2 event stream

The plugin SHALL run automatic capture, skill-turn recording, and profile learning from v2 session events after a 10-second idle delay, skipping OMMS internal sessions. Idle timers SHALL be tracked in a per-session map keyed by `sessionID` so a second idle session never cancels or clears another session's pending capture.

#### Scenario: A session goes idle

- **WHEN** a user session goes idle and capture is on
- **THEN** capture SHALL run for that session after 10 seconds
- **AND** profile learning and the cleanup check SHALL run after capture

#### Scenario: Skill learning only

- **WHEN** a session goes idle, capture is off, and `skillLearning` is on
- **THEN** the turn SHALL record for skill learning with no memory capture or profile learning

#### Scenario: A session is created

- **WHEN** a user session is created and capture is on
- **THEN** the capture retry drain SHALL start for OpenCode

#### Scenario: An OMMS internal session

- **WHEN** an idle or created event names a session that OMMS created for its own model calls
- **THEN** no capture, retry drain or profile learning SHALL start for it

#### Scenario: Two OpenCode sessions go idle within 10 seconds

- **WHEN** session A goes idle and session B goes idle 3 seconds later in the same directory
- **THEN** both session A and session B SHALL complete their idle capture after their respective 10-second delays

## ADDED Requirements

### Requirement: OpenCode v2 cleans up timers and handles on dispose

On `dispose()`, the OpenCode V2 plugin SHALL clear all per-session idle timers, stop the 6-hour service self-update interval, clear toast retry timers, reset the global `opencodeHost` singleton, release keymap layer handles cleanly on re-render, bound `tui-recall` maps, and avoid static imports of lazy `opencode-provider.ts`.

#### Scenario: Plugin unloads with pending timers

- **WHEN** `dispose()` runs while idle timers, toast retries, and the service update interval are active
- **THEN** all timers and intervals SHALL be cleared and `opencodeHost` SHALL be reset
