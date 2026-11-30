# web-memory Specification

## Purpose

Give memory operations a dedicated page that explains what each action reads and updates, so users can import history or learn a profile without decoding technical skip flags.

## Requirements

### Requirement: Memory has its own page and sidebar section

The application SHALL expose `/memory` as a top-level Memory page. Its sidebar children SHALL be Pi, OpenCode, Claude Code and Shared, which open `/memory/pi`, `/memory/opencode`, `/memory/claude-code` and `/memory/shared`. A child SHALL show a warning marker when its host card shows a warning. The Shared child SHALL list its five rows nested beneath it as a contents tree: Profile learning, Memory limits, Keyword matching, Reranker and Directory maps. Each SHALL link to `/memory/shared#<row>`, and following one SHALL open that row and scroll it into view. Settings SHALL NOT render the Memory sections. Project memories and User profile SHALL keep their existing routes and browsing functions.

#### Scenario: Opening Memory directly

- **WHEN** the user opens or reloads `/memory`
- **THEN** the Memory overview SHALL render and its sidebar entry SHALL be marked current
- **AND** the Pi, OpenCode, Claude Code and Shared views SHALL be reachable from the sidebar

#### Scenario: Using the Shared contents list

- **WHEN** the user selects Reranker under Shared in the sidebar from any Memory view
- **THEN** the application SHALL open `/memory/shared`, open the Reranker row and scroll it into view
- **AND** the mobile drawer SHALL close

#### Scenario: Settings after the move

- **WHEN** the user opens Settings
- **THEN** it SHALL retain model/API configuration, credentials, diagnostics, health, app configuration, and existing profile identity controls
- **AND** it SHALL contain no second copy of the Memory sections

#### Scenario: Desktop and mobile navigation

- **WHEN** the desktop sidebar is collapsed or the mobile drawer is used
- **THEN** Memory SHALL remain reachable with an accessible label
- **AND** its view navigation SHALL follow the existing focus and mobile-dismissal rules

### Requirement: Old memory-operation links reach the new sections

Links to old Settings anchors and old Memory section anchors SHALL open the view that now holds the section. Import, automatic import and host-specific unresolved-folder links SHALL open the matching host view, or the overview when no host is named. Profile learning, memory limits, keyword matching, reranker and directory-map links SHALL open the Shared view at the matching row. Following a link SHALL NOT save config or start model work.

#### Scenario: Saved links to the moved cards

- **WHEN** the user opens `/settings#settings-section-profile`, `/settings#settings-section-memory`, or `/settings#settings-section-directory-maps`
- **THEN** the application SHALL open `/memory/shared` and reveal the matching row after mount

#### Scenario: An old Memory section anchor

- **WHEN** the user opens `/memory#memory-section-reranker`
- **THEN** the application SHALL open `/memory/shared` and reveal the Reranker row

#### Scenario: An old import anchor

- **WHEN** the user opens `/settings#settings-section-import` or `/memory#memory-section-auto-import`
- **THEN** the application SHALL open the Memory overview

#### Scenario: A host-specific unresolved-folder link

- **WHEN** the user follows a Pi, OpenCode, or Claude Code unresolved-folder link from another page
- **THEN** Memory SHALL open that host's view with its group of sessions that need a folder focused

#### Scenario: An unrelated Settings link

- **WHEN** the user opens a Settings anchor that has not moved
- **THEN** the application SHALL keep Settings open and reveal that existing card

### Requirement: The page explains the two import outputs

Import chat history SHALL explain that conversations populate project memories and user prompts populate a user profile. It SHALL name the profile parts as preferences, patterns, and workflows. It SHALL link to the existing browsing pages and explain that profiles follow the existing user identity rules.

#### Scenario: Understanding the outputs before importing

- **WHEN** the user opens Import chat history
- **THEN** the visible explanation SHALL distinguish project facts from personal preferences, recurring patterns, and workflow steps
- **AND** reading it SHALL require neither a tooltip nor Advanced options

### Requirement: Imports use positive output choices

The import form SHALL show Project memories and User profile choices, both selected by default. User profile SHALL name preferences, patterns, and workflows beside it. A deselected output SHALL be skipped. With neither selected, Preview and Start SHALL be disabled and requests SHALL be rejected. CLI skip flags SHALL retain their meanings.

#### Scenario: Default import

- **WHEN** the user opens a new import form
- **THEN** both outputs SHALL be selected
- **AND** the preview SHALL state that both will be populated

#### Scenario: Profile-only import

- **WHEN** only User profile is selected
- **THEN** the import SHALL analyse user prompts without extracting project memories
- **AND** stored project memories SHALL remain unchanged

#### Scenario: Memory-only import

- **WHEN** only Project memories is selected
- **THEN** the import SHALL extract project memories and skip its profile step

#### Scenario: No output selected

- **WHEN** the user deselects both outputs or submits both corresponding skip options
- **THEN** no job SHALL start
- **AND** an accessible message SHALL ask the user to choose an output

### Requirement: Hosts and project scope are visible choices

A host view's import SHALL cover that host only. The multi-host import opened by **Import all hosts** SHALL show individual Pi, OpenCode, and Claude Code choices, an All hosts shortcut, and Current project or All projects scope. Current project SHALL remain the default scope. A host selection SHALL NOT imply a wider project scope. Every selected host SHALL have its own source status and session selection. The multi-host import SHALL keep the user's host choices and scope after a reload of the page in the same browser.

#### Scenario: Choosing all histories for one project

- **WHEN** the user chooses All hosts and leaves Current project selected
- **THEN** the form SHALL include all three hosts for that project only

#### Scenario: Including every project

- **WHEN** the user chooses All hosts and All projects
- **THEN** the session lists SHALL cover the resolvable matching history of each selected host
- **AND** each host SHALL retain its own missing-folder count

#### Scenario: Restricting the hosts

- **WHEN** the user deselects a host
- **THEN** that host SHALL be excluded from the preview and the import
- **AND** its history SHALL remain unchanged

#### Scenario: Host choices survive a reload

- **WHEN** the user ticks OpenCode and Pi in the multi-host import and reloads the page
- **THEN** OpenCode and Pi SHALL still be ticked

### Requirement: Import preview explains the work before it starts

The form SHALL require a successful preview of the current selection and options before enabling a real import. Preview SHALL show per-host and combined session counts, memory work, profile prompts, unresolved sessions, and source/model blockers. Profile analysis-call estimates SHALL exclude trivial prompts and SHALL not claim to include every matching, retry, or deduplication call.

#### Scenario: Changing an option after preview

- **WHEN** the user changes hosts, source, sessions, scope, dates, output choices, re-analysis, batch size, maps, or model choice after preview
- **THEN** the old preview SHALL cease to authorise Start
- **AND** the page SHALL ask for another preview

#### Scenario: Confirming a paid import

- **WHEN** a valid preview is ready and the user starts a real import
- **THEN** the confirmation SHALL name the hosts, scope, outputs, configured model sources, and work counts
- **AND** it SHALL warn that the run makes model calls

#### Scenario: No pending work

- **WHEN** a preview finds no pending work for a selected host
- **THEN** its row SHALL say that there is no work to process
- **AND** it SHALL not be reported as an unavailable or failed host

### Requirement: Profile learning distinguishes backlog analysis from history re-analysis

Profile learning SHALL visibly distinguish Analyse waiting prompts from Re-analyse chat history. The first action SHALL read waiting prompts inside OMMS. The second SHALL open the history import flow with User profile selected, Project memories deselected, and force enabled. It SHALL preserve the existing profile and explain that matching can merge findings.

#### Scenario: Analysing the backlog

- **WHEN** the user chooses Analyse waiting prompts
- **THEN** the existing catch-up confirmation and run SHALL process only prompts still waiting for profile learning
- **AND** no host history SHALL be re-listed by that action

#### Scenario: Recovering findings from history

- **WHEN** the user chooses Re-analyse chat history
- **THEN** the page SHALL offer host and project scope choices with a forced profile-only import preset
- **AND** it SHALL require preview and confirmation before starting
- **AND** project memories SHALL remain unchanged

#### Scenario: Re-analysis is not a profile reset

- **WHEN** a forced profile-only run succeeds
- **THEN** its findings SHALL use the existing merge and retention rules
- **AND** the page SHALL not promise a larger workflow count or a freshly empty profile

#### Scenario: The prompts were already forcibly re-analysed

- **WHEN** the forced replay ledger already records selected prompts as rebuilt
- **THEN** preview SHALL show them as already handled
- **AND** the page SHALL explain the existing once-per-prompt forced replay rule

### Requirement: Automatic import explains its existing boundaries

Automatic import SHALL explain that it imports older conversations in the background when a host starts, populating memories and profile input. It SHALL show that the first backfill fixes a cutoff and later turns rely on live capture. Its existing enable switch, model choices, per-host actions, and operational states SHALL remain available.

#### Scenario: Reading automatic import

- **WHEN** the user opens Automatic import
- **THEN** the visible explanation SHALL name both outputs and the fixed-cutoff behaviour
- **AND** it SHALL warn that automatic import makes model calls

### Requirement: Technical controls remain available without hiding basic choices

Source overrides, inclusive prompt dates, profile batch size, and per-run map overrides SHALL remain in Advanced options. Hosts, project scope, output choices, preview, progress, and the normal import action SHALL be visible outside it. Existing source safety and date semantics SHALL remain unchanged.

#### Scenario: A normal import without advanced controls

- **WHEN** Advanced options is collapsed
- **THEN** the user SHALL be able to choose hosts, scope, outputs, and sessions, then preview and confirm an import

#### Scenario: A source from another volume

- **WHEN** the user opens Advanced options
- **THEN** each selected host SHALL offer its supported source override with the existing path validation and browsing restrictions

### Requirement: Memory controls remain usable in every supported language

New Memory headings, explanations, actions, feedback, and accessible names SHALL be translated into English, Chinese, and Arabic. Theme and language changes SHALL preserve in-page drafts and the active job. Paths and model identifiers SHALL remain readable left-to-right. Controls SHALL remain usable at narrow widths and 200% zoom.

#### Scenario: Arabic with a selected import

- **WHEN** the user changes the page language to Arabic while an import draft is open
- **THEN** its host and output choices SHALL remain selected
- **AND** the page SHALL use right-to-left layout with readable technical paths

#### Scenario: Narrow layout and zoom

- **WHEN** the Memory page is viewed at 320px width or 200% zoom
- **THEN** its actions and feedback SHALL remain reachable without whole-page horizontal overflow
- **AND** wide tables SHALL scroll within their sections

### Requirement: Sidebar entries and page titles use normal capitals

In English, every sidebar entry and every page title SHALL use a capital first letter and lower case after it, as in "Memory", "Project memories", "User profile", "Chat", "Preferences", "Patterns" and "Workflows". The interface SHALL NOT force capitals with a style or store these labels in capitals. This SHALL NOT change the labels in other languages. The Memory views in the sidebar SHALL each show an icon: the host's avatar for Pi, OpenCode and Claude Code, and the Shared mark for Shared, all at the same size.

#### Scenario: English sidebar

- **WHEN** the language is English and the sidebar is open
- **THEN** the entries read Spaces, Chat, Project memories, User profile, Skills, Memory and Settings
- **AND** no label has a capitals style applied

#### Scenario: Page title

- **WHEN** the user opens Memory or Settings in English
- **THEN** the page title reads "Memory" or "Settings" without a capitals style

#### Scenario: Shared in the sidebar

- **WHEN** the Memory entry is open
- **THEN** Pi, OpenCode, Claude Code and Shared each show an icon of the same size beside their name

### Requirement: An empty memory space shows a welcome panel

When the active memory space holds no memories and no search or filter is active, the Memory page SHALL show a welcome panel in place of the bare empty-list line. The panel SHALL say in plain words that memories appear after the first sessions. When the space holds any memory, or a search or filter returns no rows, the page SHALL keep the existing empty-list line.

#### Scenario: New install

- **WHEN** the user opens the Memory page and the active space has no memories
- **THEN** the page SHALL show the welcome panel

#### Scenario: Search with no results

- **WHEN** the active space holds memories and a search returns none
- **THEN** the page SHALL show the existing empty-list line and no welcome panel

#### Scenario: Project filter with no rows

- **WHEN** the user picks a project in the project filter and that project has no memories
- **THEN** the page SHALL show the existing empty-list line and no welcome panel

### Requirement: The welcome panel shows each host's readiness

The welcome panel SHALL list OpenCode, Pi and Claude Code, each with its capture readiness in words: "Ready", or "Needs setup" with the reason, from the existing readiness data. It SHALL give a link that opens the External API card on the Settings page, and SHALL say that Claude Code capture needs it. A failed readiness request SHALL hide the host list and keep the rest of the panel.

#### Scenario: Claude Code not ready

- **WHEN** the external API has no key
- **THEN** the Claude Code line SHALL read "Needs setup" with the missing setting in plain words, such as "API key", and SHALL NOT show a config key name
- **AND** the External API link SHALL open the Settings page at the External API card

#### Scenario: Readiness request fails

- **WHEN** the readiness request fails
- **THEN** the panel SHALL show without the host list

### Requirement: The welcome panel works in every language and on a phone

Every string in the welcome panel SHALL exist in English, Chinese and Arabic. The panel SHALL mirror for Arabic, and SHALL fit a 390 px wide screen without sideways scrolling.

#### Scenario: Arabic on a phone

- **WHEN** the language is Arabic and the screen is 390 px wide
- **THEN** the panel SHALL show Arabic text, right-to-left, with no sideways scrolling

### Requirement: Shared Memory page saves confirm first

On the shared Memory page these actions SHALL use the shared settings confirm dialog before they send a request: Save memory limits and each row's Reset to default, keyword mode, the reranker card's Save, profile learning Save, profile auto cleanup Save, catch-up Pause, and the directory maps Save removals and Restore. The dialog content, Cancel and page checks SHALL follow the Settings rules.

#### Scenario: Memory limits

- **WHEN** the user changes the maximum memories and selects **Save memory limits**
- **THEN** a confirm dialog lists the change and nothing is sent before the user confirms

#### Scenario: Reset one row

- **WHEN** the user selects **Reset to default** on the similarity threshold row
- **THEN** a confirm dialog shows the saved value and the default, and nothing is sent before the user confirms

#### Scenario: Reranker switch

- **WHEN** the user turns the reranker off and selects **Save**
- **THEN** a confirm dialog opens, and Cancel leaves the saved reranker settings unchanged

#### Scenario: Restore an ignored folder

- **WHEN** the user selects **Restore** on an ignored folder
- **THEN** a confirm dialog names the folder, and the folder stays ignored until the user confirms

### Requirement: Web Markdown rendering uses a strict sanitisation allowlist

`renderMarkdown` in `web/src/lib/markdown.ts` SHALL pass explicit `ALLOWED_TAGS` and `ALLOWED_ATTR` lists to `DOMPurify.sanitize`, forbidding `<style>`, inline `style`, `<form>`, `<input>`, `<button>`, `<dialog>`, external media beacons (`<img>`, `<audio>`, `<video>`), and `data-*` attributes prior to citation linking.

#### Scenario: Memory contains style injection or spoofed citation button

- **WHEN** rendered Markdown contains `<style>body{display:none}</style>`, `<img src="https://evil.example/x">`, or `<button data-cite="S1">`
- **THEN** `renderMarkdown` SHALL strip those elements and attributes completely

### Requirement: Web UI prevents stale polling, silent delete failures, and cross-space staleness

`App.tsx` SHALL read view and search state without stale mount-closure values; `bulkDelete()` SHALL inspect API outcomes and surface errors; `fetchAPI` SHALL clear timers in `finally`, compose caller signals, and check `response.ok`; space switches SHALL reset filters, selection, migration flags, and keyed views; async hooks SHALL use latest-request cancellation gates; and `ProfileView` shall render top-level card components and refresh without triggering confidence-decay mutations.

#### Scenario: Bulk delete fails or user switches spaces

- **WHEN** `POST /api/memories/bulk-delete` fails, or the user switches spaces while a filter or profile view is open
- **THEN** `bulkDelete()` SHALL show an error toast without clearing selection, and switching spaces SHALL clear stale keywords, selections, and Space A profile/cleanup state

### Requirement: Web Settings shares a single snapshot across cards

`/settings` and `/memory/shared` SHALL share one cached snapshot store (or mount only active card data) so opening Settings does not fan out 14 duplicate `GET /api/settings` requests, `use-record-past` SHALL stop polling if a job vanishes, `pageModelTests` SHALL clear on settings saves, and `i18n` interpolation SHALL escape `$` sequences and translate before concatenation.

#### Scenario: Opening Settings page

- **WHEN** the user opens `/settings`
- **THEN** mounted cards SHALL share one snapshot fetch rather than firing 14 redundant `GET /api/settings` requests

### Requirement: Single memory deletion protects memorisations and sequences prompt cleanup under scope locking

`DELETE /api/memories/:id` (`handleDeleteMemory` in `src/services/api/memory-write.ts`) SHALL reject requests targeting a memorisation ID with `MEMORISATION_EDIT_REFUSAL`, wrap shard row deletion and shard count decrement in `withMemoryScopeWriteLock` checking the boolean result of `deleteMemoryRow`, and delete linked user prompts only after memory deletion succeeds.

#### Scenario: Deleting a memorisation ID through the memories endpoint

- **WHEN** a client sends `DELETE /api/memories/:id` for a row whose type is `"memorisation"`
- **THEN** the endpoint SHALL return `{ success: false, error: MEMORISATION_EDIT_REFUSAL }` without deleting the memorisation or modifying shard counts or linked prompts
