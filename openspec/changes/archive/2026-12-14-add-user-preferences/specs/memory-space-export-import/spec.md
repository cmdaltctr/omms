## MODIFIED Requirements

### Requirement: The profile and personal memories need an opt-in

Export SHALL leave out the learned user profile, the user preferences and the personal (user-scope) memories by default. Export SHALL include them only when the user ticks or passes an explicit opt-in. The profile and the preferences in the file SHALL hold no user name, display name, email address or absolute path.

#### Scenario: Default export

- **WHEN** the user exports without the opt-in
- **THEN** the file SHALL hold no profile, no user preference and no user-scope memory

#### Scenario: Opt-in export

- **WHEN** the user exports with the opt-in
- **THEN** the file SHALL hold the profile facts, the user preferences and the user-scope memories, with the identity fields removed

## ADDED Requirements

### Requirement: Exported preferences keep state and drop paths

With the opt-in, the export file SHALL hold each item's id, text, state and support count, and its evidence events (time, kind including `manual` with `action`, and text). Events with a non-empty project path SHALL replace it with `projectTag` and drop file names; `manual` events with an empty path SHALL omit `projectTag` (or set `null`). Preference text SHALL get the same path and email scrub as memory text.

#### Scenario: Evidence from a manual web action

- **WHEN** an exported evidence event has `kind: "manual"`, an `action`, and an empty `projectPath`
- **THEN** the exported event SHALL keep `kind` and `action` and SHALL omit `projectTag` (or set it to `null`) without stamping the web server's working directory tag

#### Scenario: Evidence with a project path

- **WHEN** an evidence event names project `/Users/jo/work/app` and changed file `src/main.py`
- **THEN** the exported event SHALL hold the project tag of that project
- **AND** it SHALL hold neither the path nor `src/main.py`

#### Scenario: A preference that names a home path

- **WHEN** a confirmed item says "Keep notes in /Users/jo/notes"
- **THEN** the exported text SHALL say "Keep notes in ~/notes"
