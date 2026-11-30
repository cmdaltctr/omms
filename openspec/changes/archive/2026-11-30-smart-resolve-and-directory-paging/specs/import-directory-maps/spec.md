## ADDED Requirements

### Requirement: Directory map lists page with the shared paged list

Each host's unresolved directories list, the **Saved maps** target-group list, and the **Ignored directories** list SHALL page with the shared paged-list toolbar and footer at a default page size of 5. Each list SHALL keep its own saved page size and sort choice. Changing page, page size, or sort order SHALL keep unsaved target edits and pending removals.

#### Scenario: Unresolved directories start at 5 per page

- **WHEN** OpenCode has 22 unresolved directories
- **THEN** the OpenCode unresolved list SHALL show 5 rows on page 1 with the shared page-size selector, custom size box, sort control, and page navigation
- **AND** selecting a larger page size or another page SHALL display the matching rows

#### Scenario: Paging preserves unsaved target edits

- **WHEN** the user types a target for a row on page 1 and moves to page 2
- **THEN** the summary count of rows with a target SHALL keep counting the page 1 edit
- **AND** returning to page 1 or opening Smart resolve SHALL preserve that edit

#### Scenario: Saved maps and Ignored directories page at 5 per page

- **WHEN** Saved maps has 8 target groups and Ignored directories has 12 entries
- **THEN** expanding either disclosure SHALL show 5 entries per page using the shared paged-list toolbar and footer

### Requirement: Unresolved sibling worktrees group in Smart resolve

In the Smart resolve dialog's **No target** section, unmatched directories in the same parent folder that share a repository prefix (such as `repo-feat-a` and `repo-feat-b`) SHALL group into one family entry showing its directory count and combined session count. Choosing a target or Ignore on the group SHALL apply to every directory in the group, while expanding the group SHALL allow per-directory overrides.

#### Scenario: Grouping sibling deleted worktrees

- **WHEN** 6 unmatched directories live under `/code` with names starting with `rag-mcp-`
- **THEN** the Smart resolve dialog SHALL group all 6 into one `rag-mcp-*` family entry showing 6 directories and their summed session count

#### Scenario: Mapping a worktree family in one step

- **WHEN** the user selects `/code/omrs` as the target for the `rag-mcp-*` family and presses Confirm
- **THEN** all 6 directories in that family SHALL be saved to `importPathMaps` pointing to `/code/omrs` in one settings save

#### Scenario: Overriding one directory inside a group

- **WHEN** the user assigns `/code/omrs` to a family and then expands the family and marks one member to ignore
- **THEN** Confirm SHALL map the other members to `/code/omrs` and add that one member to `importIgnoredDirectories`

### Requirement: Unresolved rows are actionable in Smart resolve

Inside the Smart resolve dialog, every mappable row or worktree family in **No target** SHALL let the user pick an existing known project, type a custom target directory path, mark it to ignore, or leave it unmapped. The dialog SHALL also offer **Ignore remaining** to mark every still-unassigned mappable directory to ignore. **No directory recorded** SHALL stay non-actionable.

#### Scenario: Choosing a known project inside the dialog

- **WHEN** an unmatched directory has no automatic suggestion and the user picks an existing known project from the row's selector in Smart resolve
- **THEN** Confirm SHALL become enabled
- **AND** pressing Confirm SHALL save that directory map to `importPathMaps`

#### Scenario: Ignoring remaining unmatched rows

- **WHEN** 4 mappable directories remain unassigned in **No target** and the user activates **Ignore remaining**
- **THEN** all 4 directories SHALL be marked to ignore in the review
- **AND** pressing Confirm SHALL add them to `importIgnoredDirectories`

#### Scenario: Leaving an unmatched row untouched

- **WHEN** the user resolves one unmatched directory and leaves another unassigned in **No target**
- **THEN** Confirm SHALL save only the resolved item
- **AND** the unassigned directory SHALL remain unresolved

### Requirement: Optional AI-assisted fallback for Smart resolve

Global config SHALL accept a boolean `smartResolveAiFallback` (default `false`), toggleable from the Directory maps UI and saved through global settings. When enabled, pressing **Smart resolve directories** SHALL call the configured external memory model only for rows left without a local suggestion, sending only missing directory paths and existing known project paths and git remotes, never conversation content.

#### Scenario: AI fallback disabled makes no model call

- **WHEN** `smartResolveAiFallback` is `false` and the user presses Smart resolve
- **THEN** OMMS SHALL open the review dialog using local rules only without calling any AI model

#### Scenario: AI fallback sends metadata only

- **WHEN** `smartResolveAiFallback` is `true` and 3 directories have no local suggestion
- **THEN** pressing Smart resolve SHALL send only those 3 paths and known existing project paths and git remotes to the external memory model
- **AND** it SHALL NOT include session transcripts, prompts, or memory bodies

#### Scenario: Model unavailable falls back safely

- **WHEN** `smartResolveAiFallback` is `true` and the external memory model is unconfigured or fails
- **THEN** the review dialog SHALL still open with local results and interactive controls
- **AND** it SHALL show a clear non-blocking notice explaining that AI fallback did not run

### Requirement: AI-assisted suggestions stay safe and reviewable

Every map target returned by AI fallback SHALL be verified to exist as a directory on disk before it is shown; non-existent or invalid targets SHALL be discarded. AI-proposed maps SHALL carry **guess** confidence with a short reason and start unticked. AI-proposed ignores SHALL carry a short reason and start unticked until the user ticks them and confirms.

#### Scenario: AI proposes an existing project directory

- **WHEN** AI fallback proposes mapping `/code/rag-mcp-exp1` to existing `/code/om-systems/omrs/omrs`
- **THEN** the dialog SHALL display the proposal with Guess confidence, its short reason, and an unticked checkbox
- **AND** pressing Confirm without ticking it SHALL NOT save it

#### Scenario: AI proposes a missing directory

- **WHEN** AI fallback returns a target path that does not exist on disk
- **THEN** OMMS SHALL discard that target and keep the source directory in **No target**

## MODIFIED Requirements

### Requirement: Smart resolve fills in suggested targets

Each host card SHALL offer **Smart resolve directories** at the top of its expanded list, with a description of its review-and-confirm flow and a toggle for `smartResolveAiFallback`. Smart resolve SHALL be the only way to save maps for unresolved directories. Pressing it SHALL open a dialog for that host with three parts: proposed source-to-target maps with session counts and each map's confidence; a **Suggested to ignore** group with each directory's reason and session count; and an interactive **No target** section for rows without a suggestion. Edited targets SHALL win over suggestions and count as exact. Each map and each ignore proposal SHALL have its own checkbox. When the dialog opens, exact and name maps and local ignore proposals SHALL be ticked, and guess maps and AI proposals SHALL start unticked. Opening the dialog SHALL change neither the config nor page drafts. The user SHALL review or assign rows and press Confirm to save the selected items, or press Cancel to leave everything unchanged.

#### Scenario: Resolving deleted worktrees

- **WHEN** the Pi card lists `/code/app-feat-x` and `/code/app-feat-y`, `/code/app` is a Git repository, and `/tmp/scratch` is a temporary folder
- **THEN** Smart resolve SHALL open a dialog showing `/code/app` as the ticked target for both worktree directories
- **AND** it SHALL show `/tmp/scratch` ticked under Suggested to ignore, with the temporary-folder reason
- **AND** `importPathMaps`, `importIgnoredDirectories`, and page drafts SHALL remain unchanged until Confirm

#### Scenario: Keeping an edited target

- **WHEN** the user has edited a directory's target before opening Smart resolve
- **THEN** the dialog SHALL show the edited target rather than replacing it with a suggestion
- **AND** an explicitly cleared target SHALL remain unmapped

#### Scenario: A guess starts unticked

- **WHEN** the dialog proposes a map with guess confidence
- **THEN** the map SHALL show the label Guess and start unticked
- **AND** pressing Confirm without ticking it SHALL NOT save it

#### Scenario: Unticking a proposed map

- **WHEN** the dialog proposes three ticked maps and the user unticks one and presses Confirm
- **THEN** only the two ticked maps SHALL be saved
- **AND** the unticked row SHALL stay in the host list with its target text

### Requirement: Suggestion actions explain when no work is done

The Smart resolve dialog SHALL report the proposed maps, the ignore proposals, and the rows without targets. When no map is ticked and no ignore is selected (including any assignments made in **No target**), it SHALL disable Confirm and explain how to proceed: pick a known project, enter a target path, or mark rows to ignore. Confirmation success SHALL report the number of saved maps and ignored directories and say that they apply to the next import or backfill run. It SHALL NOT claim sessions were imported or folders recreated.

#### Scenario: No suggested targets exist

- **WHEN** the user presses Smart resolve and no row has a suggested or edited target or an ignore proposal
- **THEN** the dialog SHALL disable Confirm until the user assigns a target or ignore in **No target**
- **AND** it SHALL explain how to pick a target or ignore rows directly in the dialog

#### Scenario: Suggestions are already selected

- **WHEN** a row already shows a suggested or edited target and the user presses Smart resolve
- **THEN** the dialog SHALL show that row's map, ticked unless it is a guess
- **AND** Confirm SHALL save it with no further save step

#### Scenario: Everything unticked

- **WHEN** the user unticks every map and every ignore proposal and leaves **No target** rows unassigned
- **THEN** Confirm SHALL be disabled

### Requirement: Suggestions follow known projects, moves, and renames

Each suggestion SHALL be either a map to an existing target directory or an ignore proposal. Each map suggestion SHALL carry a confidence: **exact**, **name**, or **guess**. For a missing directory, the page SHALL apply these local rules in order and use the first that gives a result:

1. **Not a project**: a directory inside a system temporary folder (`/tmp`, `/private/tmp`, `/private/var/folders`, or the operating system's temporary folder), with a `node_modules` part in its path, inside `~/Library/Application Support`, or inside a skills folder (`~/.agents/skills`, or `skills` in Claude Code's folder: the `claudeConfigDir` setting, then `CLAUDE_CONFIG_DIR`, then `~/.claude`) SHALL get an ignore proposal with a reason.
2. **Same remote**: when the memory store records the missing directory as a path of a project whose stored git remote equals the stored git remote of exactly one existing known project, the page SHALL suggest that project with exact confidence.
3. **OpenCode record**: for OpenCode sessions, the project folder OpenCode recorded for the session's project, read without writing OpenCode's database, SHALL be suggested with exact confidence when it exists. When it does not exist, the page SHALL apply rules 2 and 4 to 7 to that recorded folder, and SHALL use the result with that rule's confidence.
4. **Saved map sibling**: when an existing saved map in `importPathMaps` maps a missing source directory to an existing target directory, and the missing directory is a sibling deleted worktree whose name shares the saved map's leading repository prefix (for example saved `/code/old-repo` or `/code/old-repo-feat-a` to `/code/new-repo` when resolving `/code/old-repo-feat-b`), and only one existing target matches, the page SHALL suggest that target with name confidence.
5. **Deleted worktree**: the existing directory whose name is the longest leading part of the missing directory's name or of one of its parent directories' names (for example `app` for `app-feat-x` or for `workspaces/app/feat-x`) SHALL be suggested with name confidence, searching known project parents up to 2 levels deep. When that candidate is a linked Git worktree, the page SHALL suggest its main working tree instead.
6. **Moved folder**: when exactly one existing known project (or project found up to 2 levels under known project parents) has the same folder name as the missing directory, it SHALL be suggested with name confidence. When more than one has that name, this rule SHALL give no suggestion.
7. **Rename guess**: when exactly one existing project directory beside the missing directory or beside a known project has a name whose parts each match, in order, either one part of the missing name or the initials of consecutive parts, with at least two parts matching exactly, it SHALL be suggested with guess confidence.

Known projects SHALL include existing project directories recorded in the memory store, saved map targets, and OpenCode's recorded project folders. Page load (`GET /api/settings/import-maps`) SHALL read them without writing to the store, OpenCode's database, or Git, and SHALL NOT make network requests. When no local rule gives a result, page load SHALL show no suggestion.

#### Scenario: A live linked worktree is not a target

- **WHEN** `/code/app` is a Git repository, `/code/app-feat-x` is its live linked worktree, and sessions were recorded in the deleted `/code/app-feat-x-2`
- **THEN** the page SHALL suggest `/code/app` with name confidence

#### Scenario: A moved repository

- **WHEN** sessions were recorded in the deleted `/clients/shop-2025` and the memory store records an existing project at `/projects/templates/shop-2025`
- **THEN** the page SHALL suggest `/projects/templates/shop-2025` with name confidence

#### Scenario: Two projects with the same folder name

- **WHEN** two existing known projects are named `shop-2025` and no earlier rule gives a result
- **THEN** the page SHALL show no suggestion for `/clients/shop-2025`

#### Scenario: OpenCode's recorded folder is also missing

- **WHEN** OpenCode sessions were recorded in a deleted OpenCode worktree folder, OpenCode records the project folder `/clients/team/shop-2025`, which is also missing, and the store records an existing project at `/projects/templates/shop-2025`
- **THEN** the page SHALL suggest `/projects/templates/shop-2025` with name confidence

#### Scenario: Same stored remote

- **WHEN** the memory store records `/old/tool` and the existing `/new/tool-renamed` with the same git remote
- **THEN** the page SHALL suggest `/new/tool-renamed` for `/old/tool` with exact confidence

#### Scenario: Saved map sibling worktree inherits target

- **WHEN** `importPathMaps` already maps `/code/rag-mcp-feat-a` to existing `/code/om-systems/omrs/omrs` and sessions were recorded in deleted `/code/rag-mcp-deps-major`
- **THEN** the page SHALL suggest `/code/om-systems/omrs/omrs` with name confidence

#### Scenario: Repository moved into a nested subfolder

- **WHEN** sessions were recorded in deleted `/code/tool-feat-x` and `/code/group/tool` is a Git repository two levels under `/code`
- **THEN** the page SHALL suggest `/code/group/tool` with name confidence

#### Scenario: A renamed repository

- **WHEN** sessions were recorded in the deleted `/ext/opinionated-modular-pi-subagents-system-ompss` and `/ext/om-pi-subagents` is the only matching Git repository
- **THEN** the page SHALL suggest `/ext/om-pi-subagents` with guess confidence

#### Scenario: A folder that is not a project

- **WHEN** sessions were recorded in `~/.pi/agent/npm/node_modules/pi-mcp-adapter`
- **THEN** the page SHALL propose ignoring it, with a reason that names the `node_modules` folder
- **AND** it SHALL NOT suggest a map for it

#### Scenario: Suggestions never write

- **WHEN** the page builds suggestions
- **THEN** the memory store, OpenCode's database, Git metadata, and history files SHALL be unchanged

#### Scenario: Skills in a moved Claude Code folder

- **WHEN** `claudeConfigDir` is `~/.claude-work` and sessions were recorded in `~/.claude-work/skills/s-x`
- **THEN** the page SHALL propose ignoring it, with a reason that names the skills folder
