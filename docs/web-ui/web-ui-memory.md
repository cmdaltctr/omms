# Memory page

Open `http://127.0.0.1:4747/memory` or select **Memory** in the sidebar. The page opens on an overview of five cards of the same size. Choose one to see only what belongs to it. The arrow beside **Memory** in the sidebar lists the same five views. User profile, Memory and Settings remember their expanded lists separately. Memory remains available in the collapsed desktop sidebar and mobile drawer.

| View        | App URL               | What it shows                                                                                                                                         |
| ----------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview    | `/memory`             | The five cards, [Import all hosts](#import-chat-history) and [Memory injection](#memory-injection).                                                   |
| Pi          | `/memory/pi`          | Pi's [status and main action](#a-host-view), [sessions](#import-chat-history), [folders that need a map](#resolve-missing-project-folders), settings. |
| OpenCode    | `/memory/opencode`    | The same for OpenCode.                                                                                                                                |
| Claude Code | `/memory/claude-code` | The same for Claude Code.                                                                                                                             |
| Antigravity | `/memory/antigravity` | The same for Antigravity, with the [first-run notice](#antigravity-first-run-notice) until you dismiss it.                                            |
| Shared      | `/memory/shared`      | [Profile learning](#profile-learning), [Memory limits](#memory-limits), [Keyword matching](#keyword-matching), [Reranker](#reranker), saved maps.     |

Every view starts with the same five cards, including **Shared**, so one click reaches any other view. Under **Shared** in the sidebar, a contents list links to each of its five rows. Choosing one opens the row and scrolls to it. A refresh keeps the view you chose, and Back returns to the previous one.

Browse stored results on **Project memories** (`/project-memories`), **User profile** (`/user-profile`) and **User preferences** (`/user-preferences`, reached from the switcher at the top of User profile; see [User preferences view](#user-preferences-view)). `/` opens Project memories. Settings retains models, access controls, diagnostics, user preferences controls and profile identity controls. See [Settings page](web-ui-settings.md).

Every save and every job action on this page asks you to confirm first, as on the Settings page. The dialog lists each setting the save changes, or says in one sentence what the job does. **Cancel** sends nothing. See [Each save asks first](web-ui-settings.md#each-save-asks-first).

## Welcome panel

A new install has no memories. In that case the **Project memories** page shows a welcome panel in place of the plain "No memories found" line. The panel says that memories appear after your first sessions in OpenCode, Pi or Claude Code, and lists each host, Antigravity included, with its capture state:

- **Ready**: the host can save memories now.
- **Needs setup**, with the missing settings in plain words, such as "Missing: model, API key".

Claude Code and Antigravity capture use the external API only, so the panel says that they need those settings and gives a link that opens the **External API** card on the Settings page (`/settings#settings-section-external-api`). OpenCode and Pi are ready without it, because they follow the session model. The panel reads the same readiness data as the Settings page (`effective` in `GET /api/settings`). When that request fails, the panel still shows and leaves out the host list.

The panel shows only when the active memory space has no memories and no search, label or project filter is on. A search, a label or a project with no matching rows keeps the plain line. The panel fits a 390 px wide screen and mirrors in Arabic. It is translated into English, Chinese and Arabic.

## The overview

Each host card shows the host's avatar, its name and one line of state, such as `Running · history imported 9 Oct · last saved today 18:52` or `Paused · 0 pending`.

- **history imported** is when the one-off import of older chats last finished. It does not change once that history is done.
- **last saved** is the newest live capture that saved a memory. It shows `today` or `yesterday` with the time, or the date and time when older. The card reads it again every minute. A host with no saved capture in the kept records (30 days by default, `captureAttemptRetentionDays`) shows no `last saved` part. **Shared** says that its settings apply to every host. A host whose history is not on this computer shows **Not set up** and its card is greyed.

**Import all hosts** opens the multi-host import described under [Import chat history](#import-chat-history). It makes model calls and can cost money.

### Memories not saved

The page checks that a new memory can be saved when it opens, every five minutes while the tab is visible, and when you select **Check again**. The check opens the memory store and embeds one fixed test string. It sends no conversation text. The server reuses a result for 30 seconds, so open tabs cause few calls. If your embedding service is remote, each check is one very small call to it.

When the check fails, each set-up host card turns amber and reads **Memories not saved** with a short reason, such as `Embedding server error (500)`. Each host view shows a strip with the reason and **Check again**. The sidebar marks the hosts with a dot. Fix the service named in the reason, then select **Check again**.

### Host avatars

Use the pencil on a host card, **Change icon**. **Upload image** accepts PNG, JPEG, WebP and GIF up to 20 MB. SVG is refused. OMMS crops the middle square, redraws it at 128 × 128 pixels in your browser, and saves only that PNG, so any image size gives the same avatar size and photo location data is dropped. **Choose icon** offers a searchable set of about 60 icons. **Reset to default** restores the host's two-letter mark.

The choice is saved in `appearance.json` and `<host>.png` under `host-appearance/` in the OMMS data folder (`~/.omms/data/host-appearance/` by default). It applies in every project.

### Memory injection

The **Memory injection** section sits below the host cards and the **Import all hosts** row on the overview (`/memory#memory-injection`). It sets how OMMS adds memories to the model's context. It applies to OpenCode V2, Pi and Claude Code. Antigravity uses only the first-message option. The **Shared** view holds one **Memory injection** row that shows the switch states and links here, so the controls exist in one place only.

| Control                                 | Key                      | Default                                                      |
| --------------------------------------- | ------------------------ | ------------------------------------------------------------ |
| **Add memories to the first message**   | `openingContext`         | Off                                                          |
| **Opening search text**                 | `openingContextQuery`    | `project architecture, setup, conventions and key decisions` |
| **Give subagents memories**             | `subagentMemory`         | On                                                           |
| **Add memories back after a summary**   | `compaction.enabled`     | On                                                           |
| **Memories added back after a summary** | `compaction.memoryLimit` | 10                                                           |

Each row leads with its plain name and a one-line description, then the default and what the setting affects. The config key shows as small text below the name, so you can find it in the file. If the project file sets one of these keys, the row says that the project file decides it there.

- A green note at the top of the card lists when memories are added:
  - With every message: the memories that match that message. On by default. `chatMessage.enabled` in the config file turns it off, and the first-message and subagent options with it.
  - With the first message of a new session: the memories that match the query. Needs the first switch.
  - For a subagent: the memories that match its task. Claude Code adds them once, when the subagent starts. OpenCode V2 and Pi add them with each prompt the subagent gets. Antigravity adds none. Needs the **Give subagents memories** switch.
  - After a compaction or resume: the memories that session captured. Needs the restore switch. Antigravity has no restore.
  - Nothing is added when a new session opens, including a fresh or cleared Claude Code session.
- Claude Code can add memories when a session opens. Pi and OpenCode V2 cannot. To keep every host the same, OMMS adds them with the first message on every host. Antigravity does the same. The panel shows this as a note under the switch.
- The first-message option adds memories once, with the first message of a new session, on every host. Claude Code does this on its first prompt, not at its `SessionStart` hook. OMMS searches with the query and adds only matching memories. The **Opening search text** holds up to 500 characters. An empty text runs no search. The text area shows a counter.
- Subagents get the memories that match their task, and no recall rows. Claude Code adds them once, when the subagent starts. OpenCode V2 and Pi add them with each prompt the subagent gets. On Pi, a subagent gets memories only when its agent maps the OMMS extension in om-pi-subagents. Turn it on in `/omps-settings`, Agent capabilities, Memory.
- The restore switch adds the memories that the session captured when it resumes or compacts. **Memories added back after a summary** takes a positive whole number.
- **Save** lists each change in a dialog first. After you confirm, it writes only the changed keys to the global file, through the [safe global save](web-ui-settings.md#how-saving-works). A rejected value shows a message that names the key and the rule.
- **Reset to default** returns the form to the defaults and opens no dialog. Select **Save** after it. The dialog lists each key the save removes, with its default. The save removes the five keys from the file, so each value follows its default again.
- A project config can turn the first-message and subagent options off, never on. It can turn the restore on or off. See [Configuration: Memory injection](../start/configuration.md#memory-injection).

## A host view

A host view shows only that host. From the top:

1. A switcher of the five cards, with the current one marked.
2. The write-health strip, when memories cannot be saved.
3. The **status header**: the host's state, one main action, and one sentence that explains them.
4. **Import chat history**: the checklist, the model line, **Import new chats**, progress and the result, then a closed **Customise** section.
5. **Sessions that need a folder**: the host's unresolved directories, open and ready to edit.
6. The host's own settings: backfill model and the automatic-import switch.

The status header has a status line, for example `History imported up to 28 Sep · 12 chat exchanges waiting · Automatic import on`. A part that is not known yet is left out. Under it, one line says how the two imports differ: automatic import brings in chats up to the cutoff date by itself, and **Import new chats** brings in every chat not yet imported, newer chats included.

While **Import past chats automatically** is on, a host that is set up, not paused and not failed reads **Running** with **Pause**, even when no run is going. While the switch is off and no run is active, the host reads **Off** and the main action reads **Turn on**, also when the server reports that the host could not start a run. **Turn on** asks first: a dialog says that automatic import will run for every host and makes model calls. Nothing is saved until you select **Turn on** in the dialog. A run you start yourself while the switch is off still reads **Running** with **Pause**. The main action reads **Resume** while paused, **Retry** after a failure and **Resume** after a run was cut short with exchanges still pending. **Stopped** shows only for a cut-short run, or for a run the server says cannot start while the switch is on. When the action is unavailable, the sentence under it gives the reason. For a host that needs itself open, the sentence offers **Use external API**, which saves the saved external API as that host's backfill model so Resume can run on its own. A host with nothing to import says `Automatic import is on. Nothing was waiting before <date>`. Newer chats come in through **Import new chats**.

### Antigravity first-run notice

Antigravity hooks can only add text to the model's context, so they cannot show you the first-run notice. `npx om-memory-system@latest setup` prints it. The **Antigravity** view (`/memory/antigravity`) also shows it in an information box that starts with **First-run notice**. Select **Dismiss** to record it as seen. The box then stays hidden, also on the next visit. A failed read of the notice shows nothing. See [Configuration: First-run notice](../start/configuration.md#first-run-notice).

## Import chat history

Conversations populate project memories with technical facts. User prompts feed profile learning for preferences, recurring patterns and workflow steps.

### Import new chats

To import your chats:

1. Open **Memory**, then the host's card. On the overview, use **Import all hosts** instead.
2. Read the three checks under **Before you import**. Each one must not read failed.
3. Select **Import new chats**.
4. Read the dialog: sessions, hosts, model calls and time.
5. Select **Import**.

That is two clicks and one decision after the page opens. The button does the rest:

- It tests the saved external API with one short call, once per model on this page load. While the model is untested, a line under the button says `Checks the model with one short call first.` The page keeps the result with the provider, model and address it tested, never the key. When you change the model in Settings and come back in the same tab, the new model counts as not tested. The call sends no chat text. A connected OpenCode model is not test-called.
- It lists the sessions of each chosen host in all projects.
- It runs a preview (dry run) of every session not yet imported, with **Project memories** and **User profile** ticked (and **Skill turns** while **Record agent turns** is on), and the model on the model line.
- When the preview finds nothing, the panel says **Nothing new to import** and opens no dialog. Profile prompts that wait inside OMMS do not count on their own: the server runs no host that has no sessions to import. Use **Analyse waiting prompts** in [Profile learning](#analyse-waiting-prompts) for them.
- The button never re-analyses chats already imported, even when **Re-analyse handled history** is on in **Customise**.

The dialog names only the hosts the preview found sessions for. It says that chats already imported are skipped, so running an import again is safe. A re-analyse from **Start import** in **Customise** says instead that chats already imported are analysed again, which can cost more model calls. The model calls are memory units plus profile analysis calls. The server imports the hosts one after another, so the time adds up each host's own calls at that host's own speed. A host's speed comes from its last finished run with at least 5 units over at least one minute. When any host with work has no such run, the dialog says the time is known once the import starts. These numbers are estimates. **Cancel** starts nothing; the preview counts stay under **Details**.

If the session list changes between the list and the preview, the panel lists again once. If it changes again, it says so; select the button again. If a new chat arrives after the dialog opened, **Import** closes the dialog, runs the preview again once and opens the dialog with the new numbers. If that happens a second time, the panel says `New chats appeared. Select Import new chats again.`

### Before you import

Three checks sit above the button. Each says its result in words. A fourth row, **Profile**, shows only when it fails.

| Check           | Passes when                                                                      | When it fails                                                                  |
| --------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Model           | Each chosen host's import model is ready, and the model test on this page passed | It says in plain words what is missing and links the external API settings     |
| Memories saving | The last write check passed                                                      | It gives the reason and offers **Check again**                                 |
| History found   | Each chosen host's history exists here and its reader loads                      | It says to install the host and use it once, or to untick Pi in **Customise**  |
| Profile         | **User profile** is off, or an email names your profile                          | It says to set `git config --global user.email`, or to untick **User profile** |

A ready model that was not tested yet reads **Ready, not tested** and does not block. **Customise** shows the same model state. A failed model test reads as one plain sentence, for example that the model service did not accept your API key, with the error code as small text. The page never shows the raw reply. A failed check disables the button.

Profile learning names your profile with the profile email setting (`userEmailOverride`, see [Settings: Profiles](web-ui-settings.md#profiles)), else the git `user.email` of the folder the web app runs in. With neither, the **Profile** row fails before the run. If the profile step still fails for this reason, the result says to set the email and import again. Manual `memory` operations and **Customise** keep working. After a failed model test, fix the settings and reload the page to test again.

**Import all hosts** chooses each host whose history exists on this computer, and the line under the button names them, for example `Imports chats from Pi, OpenCode.` The **History found** row names each host it leaves out.

### The model line

One line names the import model, for example `Model: Saved external API (deepseek/deepseek-flash) · Change`. **Change** opens **Customise** and moves the focus to the import model choice. When a host's automatic import uses a different model, a second sentence names it and says to change it in the host's settings card further down the page.

The import model starts from the host's backfill model when a connected OpenCode lists it. Otherwise it is the saved external API. Claude Code and Antigravity always use the external API.

### Progress and the result

While a real import runs, the panel shows a green progress bar for the active host, with the step (**Saving memories**, **Skill turns** or **Learning your profile**), the done count out of the total, and the time left. The time reads **not known yet** until the run has measured its speed. **Stop after the current step** stops the import at a safe point. **Details** keeps the exact counters (memory units and profile batches). A preview shows no bar.

When the import ends while you are on the page, a dialog shows up to three lines. Each line says only what is true:

- **Memories saved: N**
- **Profile updated from N prompts** when the profile step recorded prompts, or **Profile learning failed** when that step failed. No profile line shows when the step did not run.
- **Failed: N** when memory units failed, **Nothing failed.** when nothing did, or **The import stopped before it finished.** when the run stopped with no reason. When the run stopped with a reason, the reason shows above the lines instead.

A successful run says **Import successful 🎉** (the 🎉 shows in English only). A failed run names the host and the reason. When something failed, **Retry failed** lists the same hosts again, previews them and opens the same confirm dialog. On a host view it retries that host only, even after an all-hosts run. The import ledger skips the work that finished. A closed **Details** section holds each host's counters and reports. **OK** reloads readiness, host status and the job without a page reload.

A cancelled run shows **Import cancelled** and opens no dialog. If a run ended while the page was closed, a banner shows the result with **Dismiss**. The page remembers the dismissed run in your browser.

### Sessions with a missing folder

When the list or the preview finds sessions whose project folder no longer exists, the panel shows one notice, for example `5 sessions skipped: folder missing. Resolve` (`1 session skipped` for one). **Resolve** opens that host's **Sessions that need a folder** list. On the overview the notice names the host and opens its host view. Map the folder there, or let **Smart resolve** suggest it, then import again.

The page has no run-only directory map box. Saved maps from **Sessions that need a folder** apply to every import. In a terminal, `--map old=new` still applies to one run.

### Customise

**Customise** is closed by default. Open it to choose by hand:

- Hosts (overview only), **All hosts**, and the badges of each host's latest import.
- Outputs: **Project memories**, **User profile** and **Skill turns**.
- **Scope**: **All projects** by default. The web app runs from your home folder, so **Current project** would list that folder only.
- **Show handled sessions** and **Advanced options**.
- Each host's session list, selection and **Import model**.
- **Preview (dry run)** and **Start import**. **Start import** opens the same confirm dialog.

The overview remembers the ticked hosts and scope in your browser once you change one of them. It stores nothing before the host checks load or before you make a choice, so a default is never kept as your choice. When the scope default changed to **All projects**, the saved choice moved to a new storage key, so every user sees the new default once. After that, your saved choice wins.

| Project memories | User profile | Result                                                             |
| ---------------- | ------------ | ------------------------------------------------------------------ |
| Selected         | Selected     | Extract memories and learn the profile.                            |
| Deselected       | Selected     | Learn from prompts; leave project memories unchanged.              |
| Selected         | Deselected   | Extract memories; skip profile learning.                           |
| Deselected       | Deselected   | Preview and Start are unavailable; the server refuses the request. |

**Skill turns** records each turn the import reads into `skills.db` for skill learning.

- The box is ticked by default while **Record agent turns** is on in the **Skill learning** card on the Settings page.
- While recording is off, the box is cleared and disabled. A note links to the **Skill learning** card.
- Skill turns also come from sessions and turns that the import ledger marks as handled, and from turns that live capture saved. The memory ledger does not change for them.
- With only **Skill turns** ticked, the run makes no model call and needs no import model.
- With only **Skill turns** ticked, a session whose project folder no longer exists can be selected. Its turns are recorded under the recorded folder path.

Host identity rules remain unchanged. **All hosts** does not merge profiles with different git emails. [Profiles in Settings](web-ui-settings.md#profiles) lets you choose or merge identities when more than one active profile exists.

### Choosing sessions by hand

1. Open **Customise**.
2. Select **List sessions** for each host.
3. Tick sessions, or select **Select all matching** to include matching sessions across every page.
4. Select **Preview (dry run)** and check the counts and blockers.
5. Select **Start import**, then **Import** in the dialog.

Lists show dates, session IDs, project folders and **Resolved by**, without prompts or replies. An OpenCode row also shows the session title OpenCode stores, cut to 80 characters, with text inside `<private>` tags removed. Pi, Claude Code and Antigravity rows show the ID only. You can select up to 1,000 sessions one by one; use **Select all matching** for more.

The list hides sessions that are already handled for the outputs you ticked. The check reads the import ledger only and never reads transcripts. A session with a failed or in-progress row, with no row of a ticked kind, or with no session ID stays listed. Turn on **Show handled sessions** to see them marked **Handled**. **Re-analyse handled history** shows them as well. Changing the ticked outputs, **Show handled sessions**, **Re-analyse handled history** or the scope clears the lists and the selection. The hiding is a hint. Preview always decides what work is pending.

Preview makes no model calls or memory-store writes. OpenCode listing or preview can create a temporary database snapshot. Changing hosts, sources, sessions, scope, dates, outputs, re-analysis, batch size or models invalidates the preview.

The server checks every child's source, pinned selection, options and model readiness before paid work. It checks each queued child again before that child starts. The server never silently widens the selection.

### Models and pinned history

**Saved external API** uses the endpoint configured in Settings. Its label adds **not ready** when settings are incomplete. A key saved as `env://NAME` must resolve in the web app process; a login item does not load your shell profile.

Pi and OpenCode can use a connected OpenCode model where one is listed. Pi sign-in alone cannot provide a web-import model. The shared standalone web app has no OpenCode session, so use **Saved external API** there. Claude Code and Antigravity always use the external API. Choosing import models changes no live-capture or backfill model settings.

The listing pins the source, session selection and turn cutoff. An all-matching selection becomes stale when its matching set changes. An explicit selection becomes stale when a selected session disappears or resolves to another project. New turns after listing wait for the next run; results count held-back turns.

**Resolved by** means:

- **recorded:** the recorded folder still exists.
- **mapped:** a saved directory map points to another folder.
- **project root:** OpenCode uses its recorded project folder when the session folder is gone.
- **missing:** no project folder resolves; map it before importing.

### Advanced options

| Option                           | Effect                                                                                                                                                                                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Source                           | Pi: sessions folder or one `.jsonl` file. OpenCode: database file. Claude Code: transcripts folder (`claude-projects`). Antigravity: the Gemini folder (`~/.gemini`) that holds the app data folders (`antigravity-folder`). Defaults use each host's store. |
| Project directory                | Absolute project path for **Current project**; an empty field uses the server's working directory.                                                                                                                                                           |
| Prompt date from, Prompt date to | Inclusive whole days in your browser's time zone. These filter turns inside sessions, not the session list. Empty limits include every turn. Untimed turns remain included and counted.                                                                      |
| Profile batch size               | Positive integer of prompts per profile analysis request; default 50.                                                                                                                                                                                        |
| Re-analyse handled history       | Force processing for the selected outputs. Each profile prompt can be forcibly re-analysed once. Also shows handled sessions in the list.                                                                                                                    |

**Browse** lists one folder at a time on a loopback-bound server. On a network address, type the path. Original history files remain unchanged.

### Imports outside the web page

| Host        | Terminal                                      | Inside the host                               |
| ----------- | --------------------------------------------- | --------------------------------------------- |
| Pi          | `om-memory-system import-pi-history`          | `/memory-import-pi-history`                   |
| OpenCode    | `om-memory-system import-opencode-history`    | `/memory-import-opencode-history`             |
| Claude Code | `om-memory-system import-claude-history`      | None: Claude Code hooks cannot call the model |
| Antigravity | `om-memory-system import-antigravity-history` | None: Antigravity hooks cannot call the model |

An import with an OpenCode signed-in model runs from the terminal or with `/memory-import-opencode-history` in OpenCode.

### Group progress, cancellation and retry

The server owns the queue. Selected hosts run in **Pi, OpenCode, Claude Code, Antigravity** order. A child finishes its memory and profile phases before the next starts. Navigation or reload reconnects to the current job without resubmitting it. One web preview or import can run at a time. A host view shows only the results of its own host. The overview shows the whole job.

Results under **Details** show the current host and phase, each host's state, and combined counts. Hosts can be queued, running, done, failed, cancelled, no-work or not-run. Memory units and profile batches are separate measures. **Unresolved sessions** counts source sessions with missing project folders, excluding ignored directories. Results also show **Skipped memory units**, **Held-back turns**, **Untimed turns** and **Load errors**.

A thrown error, failed memory unit or profile error fails the group. Later children become **not-run**. Completed results and ledger progress remain. Each child honours the existing per-host claim, so a competing CLI import or backfill can refuse that child.

To continue after a failure or a cancellation:

1. Fix the named host's source, model or competing-run problem.
2. Select **Retry failed**, or **Import new chats** again.
3. Read the dialog and select **Import**.

Normal retries use existing host ledgers to skip completed work. **Re-analyse handled history** forces the selected outputs again; leave it off for an ordinary retry. A server restart ends the in-memory group and never restarts its queued children. Start again after a restart; completed ledger work survives.

### Record past turns

**Record past turns** records the turns of all past history into `skills.db` in one run. The **Skill learning** card on the Settings page offers it after you turn on **Record agent turns**. The Skills page offers it too while no turns are recorded.

- The run is a grouped import with **Skill turns** only. It reads every set-up host (Pi, OpenCode, Claude Code and Antigravity), all projects and every session, with no date limit.
- It also reads sessions whose project folder no longer exists. Their turns use the recorded folder path for the project name.
- It makes no model call.
- It runs as the current import job, so this page shows its progress bar with the phase **Skill turns**. When it ends, it shows the count of turns recorded.
- It is safe to run again. A second run with no new history records no turns and reports them as already present.
- `om-memory-system skills record-past --yes` runs the same group in a terminal. See [CLI: Record past turns](../features/cli.md#record-past-turns).

### Historical import badges

The badges in **Customise** on the overview describe each host's latest import and backfill records. They are separate from the current grouped job's outcome.

- **Imported ✅:** the latest run finished with no pending exchanges or unresolved sessions.
- **Partly imported (N unresolved):** the latest run finished with unresolved sessions. Select it to reveal that host in Resolve missing project folders.
- **Running** or **Learning profile:** work or profile learning is active.
- **Stopped (N pending)**, **Paused**, **Failed ⛔️** or **Not started:** the host's recorded state.

Ignored folders leave unresolved counts without importing their sessions. Historical badges retain their existing rules: a finished run with failed exchanges can await retry without a Failed badge. The current group still reports failed units or profile work as failure. Check its results before treating a grouped run as successful.

## Automatic import

Automatic import, or backfill, reads older conversations in the background and populates project memories and user profile input. It makes model calls. It starts about 30 seconds after Pi or OpenCode starts. Claude Code and Antigravity start it after the first session start that reaches the web app.

**Import past chats automatically** keeps the existing global `autoBackfill` switch. Turning it on opens the same question as **Turn on**, and only the dialog's **Turn on** saves. Turning it off asks you to confirm in a dialog, and **Cancel** leaves the switch on. Confirming stops a running backfill after its current exchange. The first backfill fixes each host's cutoff; later starts resume pending work with that cutoff and ledger. Live capture handles newer turns. A model change applies at the next run.

Each host's view holds its own automatic-import controls: the status header, the run facts below it, and the host's settings. The overview card shows the state in one line. Unsaved model choices stay while counts refresh.

The Pi and OpenCode **Backfill model** choices remain. **Save model** lists the change in a dialog before it saves:

- **Same as live capture:** saves `inherit` to `piBackfillModel` or `opencodeBackfillModel`.
- **External API:** saves `external` and can run with no host open.
- A listed or typed `provider/model`: uses that host's sign-in for backfill only.

Live capture keeps its own model. Claude Code and Antigravity have no backfill-model setting and always use the external API. Missing settings block **Resume** and **Retry** with a reason.

The status header shows the model, cutoff, errors and active run's starting surface. During memory extraction they show a progress bar, percentage, done/total and minutes left. The time estimate uses the recent rate and stays unknown until enough progress exists. **Learning profile** shows batches done/total after the exchanges. When idle, **Last run** shows its finish time, starting surface and imported, skipped and failed counts, without a progress bar.

Counts refresh every three seconds during a run. Operational progress leaves already handled exchanges out of pending model work. Unresolved counts are sessions, excluding ignored folders. Their links open that host's **Sessions that need a folder**. Overall historical badges appear once, in Import chat history.

### Pause and Resume

- **Pause**, **Resume** and **Retry** each ask you to confirm first, with one sentence on what they do. **Resume** and **Retry** make model calls. **Use external API** asks first too, and then sets the host's backfill model to the external API.
- **Pause** stops after the current exchange, including a run in another process. With no run going, it saves the pause so no automatic run starts. The pause survives host restarts.
- **Resume** clears the pause and starts the host's backfill from the ledger, with its existing cutoff, maps and model rule.

Only one import runs per host across automatic, web, terminal and in-session surfaces. Resume and Retry execute in the web app. Pi needs an open host or an external backfill model; standalone OpenCode web backfill needs the external API. Claude Code and Antigravity always run in the web app with the external API. See the [Pi](../import/pi-history-import.md#automatic-import), [OpenCode](../import/opencode-history-import.md#automatic-import), [Claude Code](../import/claude-code-history-import.md#automatic-import) and [Antigravity](../import/antigravity-history-import.md#automatic-import) guides.

## Profile learning

On **Shared**, the **Profile learning** row opens with the **Learning settings** table. The table is above the catch-up controls. It shows how learning behaves. One learning pass runs the same steps on OpenCode, Pi, Claude Code and Antigravity, so the settings apply to every host. The settings are global only. A project config cannot change them.

The summary line of the row reads **Default settings** or **Custom settings**. It reads **Custom settings** when at least one of the six keys is in the global file.

### Learning settings

Each row shows a plain name, a one-line description, the default, and the config key as small text. On a narrow screen, each row stacks its name above its control. In Arabic the table reads right to left. The config keys stay left to right.

| Row                       | Config key                     | Options (first is the default)                                                    |
| ------------------------- | ------------------------------ | --------------------------------------------------------------------------------- |
| **No user email**         | `userProfileWithoutEmail`      | **Learn anyway** (`learn`), **Skip** (`skip`)                                     |
| **Fade old items**        | `userProfileDecayBeforeMerge`  | **Off** (`false`), **On** (`true`)                                                |
| **Model input**           | `userProfilePromptDetail`      | **Prompts with profile and guidance** (`full`), **Prompts only** (`prompts-only`) |
| **Check older items**     | `userProfileValidationEnabled` | **Off** (`false`), **On** (`true`)                                                |
| **Notice when done**      | `showUserProfileToasts`        | **On** (`true`), **Off** (`false`)                                                |
| **During a catch-up run** | `userProfileDuringCatchUp`     | **Keep learning** (`learn`), **Pause** (`pause`)                                  |

Four more rows show a fixed value as text. They have no dropdown and no config key:

| Row                           | Fixed value                            |
| ----------------------------- | -------------------------------------- |
| **History entry**             | `<Host> analysis of N prompts`         |
| **When the host model fails** | Use the external API and show a notice |
| **Reply check**               | On                                     |
| **Save clash**                | 3 tries, then wait 10 minutes          |

To change a setting:

1. Choose a value in one or more dropdowns. Nothing saves yet.
2. Select **Save**. The page writes only the keys that changed to the global config file. The next learning pass uses them.
3. Select **Cancel** to show the saved values again.

**Save** is off while nothing changed, and while the settings view is read-only because the config file has an error. If another process changed the file before the save, OMMS writes nothing. The section reloads the values and asks you to save again. Your choices stay in the dropdowns.

**Reset to default** removes the six keys from the global file after you confirm. Every row then shows its default. **Reset to default** is off while none of the six keys is in the file, and while the settings view is read-only. Save and Reset use the [safe global save](web-ui-settings.md#how-saving-works) of the other settings. They keep comments and other keys in your config file, and they never write a project config. See [Configuration](../start/configuration.md) for the keys and [Using memory](../start/using-memory.md) for what each behaviour does.

### Analyse waiting prompts

This action reads prompts already waiting inside OMMS. Completed history stays handled. The card shows waiting prompts and estimated profile analysis calls, excluding trivial prompts. The saved external API analyses eligible prompts oldest first, in batches of 50.

1. Select **Analyse waiting prompts**.
2. Review the estimate and confirm model calls.
3. Watch batches done and remaining prompts.

**Pause** stops after the current batch. **Resume** continues. A failed batch stops with its reason code, such as `timeout` or `http-429`. Finished batches stay learned; another run continues from waiting prompts.

One catch-up run works across processes. A claim on each batch stops a live pass and a catch-up run from taking the same prompt. A second start in the same web app gets `409`. A new terminal run takes over from a page run after its current batch; the page shows **A newer catch-up run took over.** A stale run record expires after ten minutes. An explicit catch-up ignores the live-pass failure wait. A live pass keeps learning beside a catch-up run, or pauses, as **During a catch-up run** says.

Open the page on the computer running OMMS to start, pause or resume catch-up. The endpoints are `GET /api/settings/profile/catch-up` and `POST /api/settings/profile/catch-up/start`, `/pause`, `/resume`. POST requires a local caller and the token file `~/.omms/.auth-token`; other callers get `403`. For another model, use [CLI: Profile catch-up](../features/cli.md#profile-catch-up).

### Automatic profile cleanup

The **Profile learning** card also holds the controls of the automatic cleanup. OMMS merges duplicate profile items and removes vague ones by itself, in the background, after a learning pass. See [Using memory: Automatic cleanup](../start/using-memory.md#automatic-cleanup).

| Control                            | Config key                       | Default | Allowed                          |
| ---------------------------------- | -------------------------------- | ------- | -------------------------------- |
| **Tidy the profile automatically** | `userProfileAutoCleanupEnabled`  | on      | on or off                        |
| **Profile tidy interval**          | `userProfileAutoCleanupInterval` | 500     | a whole number from 50 to 100000 |

Both rows show a one-line description and the config key as small text, like the other Memory cards.

1. Clear or select the switch, or type a whole number for the interval. Nothing saves yet.
2. Select **Save**. An interval outside the range shows a message beside the field and writes nothing.
3. The change applies to the next learning pass. You do not restart anything.

Each run makes about one model call for every 100 profile items, so a longer interval costs less. The page does not accept an interval below 50, because each run is paid for. A project config cannot override these two settings; the page shows and saves the global value. **Undo last automatic cleanup** is on the Profile page. Saving uses the [safe global save](web-ui-settings.md#how-saving-works) of the other settings, and keeps comments and other keys in your config file.

### Re-analyse chat history

Select **Re-analyse chat history** to open the overview's import panel with **Customise** open, **User profile** selected, **Project memories** deselected and **Re-analyse handled history** on. This presets the form; it starts no model work. List sessions and preview in **Customise**, then select **Start import** and confirm. The dialog says that chats already imported are analysed again, which can cost more model calls. **Import all hosts** never re-analyses; it imports new chats only. The preset lasts for this visit to the overview. Host views keep their own options.

The run preserves the existing profile and leaves project memories unchanged while the preset outputs remain selected. Findings use existing matching and retention rules. Similar findings can merge. Each profile prompt can be forcibly re-analysed once; later forced runs report it as already handled. Re-analysis does not guarantee more workflows. Profile identity selection and merging remain in [Settings](web-ui-settings.md#profiles).

### Analysis-call estimates

Preview estimates use eligible, non-trivial history prompts after privacy filtering and ledger checks. History prompt reports and the shared waiting backlog remain separate from the analysis-call estimate. The combined estimate deduplicates overlapping prompt identities and counts waiting prompts once across selected hosts. Per-host estimates can include that same backlog; adding them would count it repeatedly.

Analysis calls use `ceil(total eligible prompts / profile batch size)`. Memory units and profile batches remain separate counts. Matching, deduplication, retries and newly waiting prompts can add calls. Estimates provide no spending cap.

## Memory limits

Open **Shared** (`/memory/shared`) and expand **Memory limits**. The table has **Setting**, **Value**, **Default**, **Unit** and **Affects** columns. Each row in the **Setting** column leads with a plain name and a one-line description. The config key shows below them as small text. Effects remain visible beside each input.

| Plain name                            | Config key                   | Default                                        | Unit               | Accepted values          | Affects                                                                                                                                                     |
| ------------------------------------- | ---------------------------- | ---------------------------------------------- | ------------------ | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Memories per search**               | `maxMemories`                | 10                                             | Results            | Positive safe integers   | Maximum search results; manual searches can request fewer. Prompt retrieval uses this ceiling.                                                              |
| **Conversation size when saving**     | `autoCaptureMaxContextBytes` | 131072                                         | Bytes              | 16384–16777216 inclusive | Conversation input sent through the shared memory-summary pipeline.                                                                                         |
| **Conversation size for the profile** | `userProfileMaxContextBytes` | 32768                                          | Bytes              | 1024–16777216 inclusive  | OpenCode profile-learning input, including its truncation marker. Other hosts' profile input is outside this control.                                       |
| **Memory text per prompt**            | `retrievalMaxTokens`         | 2000                                           | Approximate tokens | 256–65536 inclusive      | Automatic memory context across all hosts, including profile text, formatting and retrieval wrappers.                                                       |
| **Match strictness**                  | `similarityThreshold`        | 0.5 with `qwen3-embedding:0.6b`, otherwise 0.6 | Similarity score   | Numbers from 0 to 1      | Lowest score a memory needs to be returned by search. Lower values return more memories, including less relevant ones. The default depends on the embedder. |

The card explains sizes in plain words. Text sizes are counted in bytes: an English letter is one byte, and some languages use more. A word piece, shown as approximate tokens, is a small part of a word. OMMS estimates one for about four bytes, and a provider can count a few more or fewer for the same text. Count limits accept up to 9007199254740991. Blank, negative, fractional or out-of-range values are refused; `similarityThreshold` accepts decimals from 0 to 1 and is the only row that does. Smaller limits can omit input or inject fewer or shorter memories. Stored data and manual search content remain unchanged. Limits do not set a spending cap, limit model replies or control Graphify output.

The threshold default follows the active embedding model: 0.5 for `qwen3-embedding:0.6b` (the only embedder measured; see [Configuration: Memory limits](../start/configuration.md#memory-limits)), 0.6 for every other embedder. The **Default** column shows the default for the current embedder, so it changes when you switch embedder.

1. Change the global values you need.
2. Correct validation messages beside the inputs.
3. Select **Save memory limits** when a valid draft differs from loaded values.

**Cancel** restores loaded values without writing. Saving prevents duplicate submissions and shows its outcome. A successful save refreshes the shared revision used by Memory and Settings.

A project override shows its effective value and source. Inputs still edit global values; the project override stays in force.

Saving edits only the keys in the table. Comments and unrelated keys retain their values and order. Invalid or stale saves write nothing. If another editor changed the file, check refreshed values and save again.

### Reset to default

Every row has a **Reset to default** button. Selecting it opens a dialog with the saved value and the default. Confirming removes that key from the global file through the same safe save flow, so the value follows the default again. Reset never writes a project file. A row whose key is absent from the file has its Reset button disabled.

A row whose saved value differs from its default shows a **Differs from default** marker. This is how a file that still holds the old template's `"similarityThreshold": 0.6` becomes visible: with the `qwen3-embedding:0.6b` embedder the row shows the marker, and Reset removes the line so the default 0.5 applies again. A value equal to the default, or no saved value, shows no marker.

Memory uses the existing [safe global save](web-ui-settings.md#how-saving-works), including authentication, origin, validation, conflict and legacy-file rules. It never writes project config. Edit `~/.config/omms/omms.jsonc` directly for file-only configuration. Valid edits apply at the next relevant operation; an active operation keeps its original limits. Invalid live edits retain the last valid settings. See [Configuration: Memory limits](../start/configuration.md#memory-limits) for packing rules and host coverage.

## Keyword matching

Open **Shared** and expand **Keyword matching**, below Memory limits. The card has one row, **How word matches join the results**, which sets `keywordMode`. The row shows the plain name, a one-line description, the default and what it affects, with `keywordMode` as small text.

| Choice                                 | Value   | Effect                                                                                                                                                                                                                              |
| -------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add a bonus for word matches (default) | `boost` | A memory that holds a word of your prompt gets a small bonus in the order of the results (`keywordBoost`).                                                                                                                          |
| Merge two ranked lists (experimental)  | `rrf`   | Ranks a list by meaning and a list by words together, so a memory that holds a word of your prompt can be returned although its meaning score is below `similarityThreshold`. It has not been shown to find more relevant memories. |

**Save** is enabled only when the choice differs from the saved value. **Cancel** restores it. The card writes the global config. A project file (`<project>/.opencode/omms.jsonc`) can still override the mode, and the row then says that the project file decides it there. See [Configuration: Where the settings live](../start/configuration.md#where-the-settings-live) for the global and project file locations on macOS and Windows. While the reranker is on, search uses the bonus, and the card says that when you choose merging. `keywordBoost` stays a config-file setting: see [Configuration: Keyword matching](../start/configuration.md#keyword-matching). The card uses the same safe global save as the other Memory cards.

## Reranker

Open **Shared** and expand **Reranker**, below Keyword matching. The card configures the opt-in reranker stage: a switch and five more rows. Each row leads with a plain name and a one-line description, shows the default and what it affects, and shows the config key as small text.

The reranker settings are global only: they live in the global file, and a project file cannot change them. The global file is `~/.config/omms/omms.jsonc` on macOS and `%USERPROFILE%\.config\omms\omms.jsonc` on Windows. A project file is `<project>/.opencode/omms.jsonc`. See [Configuration: Where the settings live](../start/configuration.md#where-the-settings-live).

| Row                                 | Setting             | Notes                                                                                                                                                   |
| ----------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Reorder results with a reranker** | `rerankerEnabled`   | Off by default. Search is unchanged while it is off.                                                                                                    |
| **Reranker server address**         | `rerankerApiUrl`    | Required before the switch can be saved on. Accepts only `http://` or `https://`. Non-loopback URLs show a notice that memory text leaves this machine. |
| **Reranker model**                  | `rerankerModel`     | Required before the switch can be saved on.                                                                                                             |
| **Reranker key**                    | `rerankerApiKey`    | Optional. Chosen with the shared key-entry control (see below).                                                                                         |
| **Reranker wait time**              | `rerankerTimeoutMs` | Milliseconds, default 4000, from 500 to 30000.                                                                                                          |
| **Minimum score**                   | `rerankerMinScore`  | Optional finite number. Leaving it blank removes the key. Setting it may leave a prompt with no injected memories.                                      |

The card states what the reranker does, that it sends the prompt and candidate memory text to the server URL, that a server on the same machine is recommended, and that a project file cannot change these settings. Beside the wait time it says: OpenCode waits up to 5 seconds for memories before it sends your prompt. The default, 4000 milliseconds, finishes in time. Over 5000, OpenCode can send your prompt without memories.

### Key choices

The **Reranker key** row uses the same key-entry control as the External API and Embedding cards. Pick how OMMS gets the key:

- **Environment variable**: type the variable name. A login web app does not see variables set only in a shell profile, so the card warns about that. A key file works everywhere.
- **Key file**: type the path of a file that holds the key.
- **Save key to a private file**: paste the key and give the file a name (default `reranker`). OMMS writes it to a file only you can read, in `~/.config/omms/secrets/`, and sets `rerankerApiKey` to that file. The key is never shown again. If a file with that name exists, a dialog asks before it replaces the file.
- **No key**: sends no key. Choosing it when a key is saved removes `rerankerApiKey`.

The row shows the saved key source and whether the web app can read it, never the key. A key value never goes into the config file, the log or any reply.

### Save, Test and messages

- **Save** writes the key first when you chose a new one, then the other reranker keys, through the same [safe global save](web-ui-settings.md#how-saving-works) as Memory limits, and refreshes the shared revision. It is disabled while the switch is on with a blank URL or model, while the URL does not start with `http://` or `https://`, while the chosen key is incomplete (for example an empty pasted key or a bad variable name), or while the wait time is out of range. A pasted key leaves the form after a successful save.
- **Test** sends two fixed sample documents to the server address, model, key and wait time in the form, whether or not you saved them, and says so while it runs. For a pasted key, the key goes in the test request only and nothing is saved. When the web app listens on a network address without a browser password, a test with a pasted key is refused with a reason, as on the External API card. No prompt or memory text leaves during a test.
- A failed test shows a sentence, not a code. For example, if the server cannot be reached the card says that OMMS could not reach the reranker server, and suggests that you check the URL and that the server runs. A code that OMMS does not know shows a general sentence with the code as small text beside it.
- **Suggest** runs the fixed calibration set (no user memory or prompt text) against the values in the form without saving. When the samples separate, it shows the lowest matching score, the highest non-matching score, and the suggested value, along with a **Use this value** button to fill **Minimum score** without saving. When the scores overlap, it offers no **Use this value** button and recommends leaving **Minimum score** empty.
- **Cancel** restores the saved values without writing.

See [Configuration: Reranker](../start/configuration.md#reranker) for the endpoint contract, a `llama-server --reranking` example, and the fallback rules.

## Resolve missing project folders

A directory map links a recorded project folder to its current folder, for example after moving a repository or deleting a worktree. Saved maps apply globally to every host at the next import or backfill run.

- **Saved maps** starts collapsed and shows the `importPathMaps` count. Maps are grouped by target folder, largest group first, and paged five groups to a page using the shared page-size, sort and page controls. Each target group is collapsed.
- **Remove** marks a saved map for removal; **Keep** undoes it. **Save removals** shows how many saved maps remain, and saves after you confirm.
- Keep maps after importing their sessions. Resolution happens before ledger checks. Removing a needed map makes its sessions unresolved again. Previously stored memories remain.
- **Ignored directories** lists `importIgnoredDirectories`, paged five folders to a page. **Restore** names the folder in a dialog, and saves its removal from that list after you confirm. The folder returns to each host list that reported it.
- Each host view lists its **Unresolved directories** open, paged five folders to a page with the shared toolbar and footer, with a folder field on every row. Its summary counts all directories, unresolved sessions and rows with targets across every page. Paging and collapsing keep unsaved targets. **Shared** keeps **Saved maps**, **Ignored directories** and the **AI fallback for unmatched folders** toggle.
- **Ignore** names the folder in a dialog, and saves it to `importIgnoredDirectories` after you confirm. Its sessions leave unresolved counts and stay unimported. Maps, ledger and history files remain unchanged.
- **Ignore all** lists every directory it will ignore, with session counts, and saves them in one global save after you confirm. Cancel saves nothing. It never covers **No directory recorded**.
- Sessions with **No directory recorded** cannot be mapped or ignored.

A Partly imported badge or status-header folder link opens the matching host view at its folder list. Navigation saves nothing and starts no import.

### Suggestions

For each missing folder, the first matching rule supplies a proposal:

1. **Not a project.** Temporary folders, paths containing `node_modules`, `~/Library/Application Support`, `~/.agents/skills` and Claude Code's skills folder get an ignore proposal with a reason. Temporary locations include `/tmp`, `/private/tmp`, `/private/var/folders` and the system temporary folder.
2. **Same remote.** Exactly one existing known project with the recorded git remote gives an **Exact** target.
3. **OpenCode record.** OpenCode's recorded project folder gives an **Exact** target. When missing, the other project-resolution suggestion rules apply to it.
4. **Saved map sibling.** When an existing saved map in the same parent folder covers the same repository or a sibling deleted worktree and points to one existing target, that target gives a **Name match**.
5. **Deleted worktree.** The main repository gives a **Name match**, searching known project parent folders up to two levels deep. For `~/code/app-feat-x` or `~/workspaces/app/feat-x`, the suggestion is `~/code/app`. A linked worktree's `.git` file leads to its main repository; a live linked worktree is never the target.
6. **Moved folder.** Exactly one known project (or project found up to two levels under known project parents) with the same folder name gives a **Name match**. Multiple matches give no suggestion.
7. **Rename guess.** Exactly one neighbouring project whose name parts match gives a **Guess**. Parts must equal old parts or their initials in order, with at least two exact parts. For example, `om-pi-subagents` can match `opinionated-modular-pi-subagents-system-ompss`.

Known projects come from the memory store, saved map targets and OpenCode's recorded folders. Local suggestions read local data without changing the store, history or Git, and make no network requests on page load. Claude Code's folder follows `claudeConfigDir`, then `CLAUDE_CONFIG_DIR`, then `~/.claude`.

When `smartResolveAiFallback` is turned on (default off), pressing **Smart resolve directories** calls the configured external memory model for rows left without a local suggestion, sending missing folder paths and existing known project paths and git remotes only, never conversation content. Every AI target is checked to exist on disk before display, and AI proposals start unticked with **Guess** confidence and a short reason. If the model is unconfigured or unavailable, the dialog still opens with local rules and interactive controls.

### Smart resolve

**Smart resolve directories** opens the host's review dialog. It is the way to save unresolved-folder maps. Review shows **Proposed maps**, **Suggested to ignore** and an interactive **No target** section. Maps include target, session count and confidence; ignores include reason and session count. An edited target counts as Exact; a cleared target stays empty.

Local Exact and Name match proposals and local ignore proposals start ticked. Guess proposals and AI suggestions start unticked. Inside **No target**, sibling deleted worktrees sharing a repository prefix group into one family card so choosing a known project, typing a target path, or clicking **Ignore** resolves the whole group at once; expanding the group lets you override individual folders. **Ignore remaining** marks every still-unassigned mappable folder to ignore, while **No directory recorded** stays non-actionable. **Confirm** saves all ticked proposals and interactive choices to `importPathMaps` and `importIgnoredDirectories` in one global save. It stays disabled until at least one map or ignore is selected.

1. Expand the host, and optionally turn on **AI fallback for unmatched folders**.
2. Expand a row to type or edit a target, if needed.
3. Select **Smart resolve directories**.
4. Review the ticks and targets, and resolve any grouped or standalone folders in **No target** (or leave them unmapped).
5. Tick any Guess or AI suggestion only after checking its target.
6. Select **Confirm**.

Existing maps and ignored folders stay. Unrelated target drafts and pending removals stay unsaved. A confirmed source has one global map across hosts. Cancel, Escape and closing the dialog change nothing. A rejected save keeps the review, ticks and error. If settings changed elsewhere, review again before confirming. Saving prevents duplicate submissions and dismissal.

After a successful save with a failed refresh, select **Refresh list** without saving again. Opening review, confirming maps, ignoring and restoring start no import. Saving does not recreate folders. A missing target leaves sessions unresolved. Per-run `--map` overrides a saved map for the same folder; memories already imported remain after removing it.

The host lists reflect session listings and full-history scans, which find unresolved sessions across the whole source in both scopes. An automatic backfill sees only history before its cutoff, so it never replaces a whole-history list; it is used only while the host has none. A current-project import or explicit session selection does not replace the full unresolved list.

## Old Settings links

Existing Markdown section anchors in the [Settings guide](web-ui-settings.md) link here. Bookmarked app URLs redirect as follows:

| Old URL                                                                               | Current URL                            |
| ------------------------------------------------------------------------------------- | -------------------------------------- |
| `/settings#settings-section-import`, `/memory#memory-section-import`                  | `/memory`                              |
| `/settings#settings-section-auto-import`, `/memory#memory-section-auto-import`        | `/memory`                              |
| `/settings#settings-section-profile`, `/memory#memory-section-profile`                | `/memory/shared#shared-profile`        |
| `/settings#settings-section-memory`, `/memory#memory-section-limits`                  | `/memory/shared#shared-limits`         |
| `/memory#memory-section-keywords`                                                     | `/memory/shared#shared-keywords`       |
| `/memory#memory-section-reranker`                                                     | `/memory/shared#shared-reranker`       |
| `/settings#settings-section-directory-maps`, `/memory#memory-section-project-folders` | `/memory/shared#shared-directory-maps` |
| `/settings#directory-maps-<host>`, `/memory#directory-maps-<host>`                    | `/memory/<host>#host-unresolved`       |

Import and automatic import name no host, so they open the overview. A Shared row opens when a link names it. Legacy navigation replaces the old history entry, so Back does not cycle between the two URLs. Unrelated Settings anchors remain there; profile identities use `/settings#settings-section-profiles`.

## Memorisation page

Open `http://127.0.0.1:4747/memorisation` or select **Memorisation** in the sidebar. The entry sits directly after **User profile**. The page works in English, Chinese and Arabic. A reload keeps the page.

A memorisation is an exact note that you save on purpose, with an ID such as `ms-4k7q2p`. Agents and the terminal save it with the `memorise` mode. See [Using memory](../start/using-memory.md). This page lists, finds, copies and deletes them. It shows the memorisations of every project in the active space and in linked spaces, whatever folder the web app runs in. A memorisation belongs to the space, not to a project.

| Part                    | What it does                                                                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Recall**              | Runs the same recall as the `recall` mode. An ID shows that one record. Words show the best matches, each with a confidence score. |
| **Saved memorisations** | Lists the records, newest first, five to a page. The toolbar changes the sort and the page size.                                   |
| **Settings**            | Sets what a repeat does, the size cap and whether text recall uses the reranker. All are global settings.                          |

### The list

Each row shows the title of the note (the topic, for a session snapshot), the ID, the time it was saved, and coloured labels for the kind, the host and the linked space. Memorisations never appear on **Project memories**, in its keyword list, in the **Total** and type counts, or in automatic recall. The **Project memories** page cannot edit a memorisation. To change one, delete it here, or replace it by memorising again.

**Show full text** renders the whole note as Markdown, with the same renderer and the same sanitising as the cards on **Project memories**. A session snapshot shows its `## Done`, `## Doing` and `## Next` sections as headings and bullet lists. The title in the row is plain text, so Markdown symbols are removed from it. A saved memorisation that starts with a `Topic:` line keeps that topic as its title. OMMS never rewrites old records, so they show the text they were saved with.

| Button             | What it does                                                                                                                                                                                                            |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Show full text** | Opens the stored text in the row, shown as formatted Markdown. **Hide full text** closes it.                                                                                                                            |
| **Copy ID**        | Puts the ID on the clipboard and says so. If the browser refuses, select the ID in the row and copy it.                                                                                                                 |
| **Delete**         | Asks first, then removes the record. The row disappears and a line confirms it. A record in a linked space is read-only, so **Delete** is off and the row says which space holds it. Switch to that space to delete it. |

With no records, the page shows how to make the first one.

### Recall

Type an ID or words from the note and select **Recall**. A match shows its confidence score as a percentage. One clear match is shown alone. Otherwise the page shows up to three. An ID that does not exist gives a clear message. **Clear search** returns to the list. Add `label:name` to narrow by label, for example `label:release token refresh`. Use quotes for a label with spaces: `label:"two words"`. Repeat `label:` for more labels. Or type labels separated by commas, with or without spaces, such as `runpod, server, 4090`. A comma means AND: a record needs every label. A bar `|` means OR: `server | reactjs, api` finds records that have `api` and either `server` or `reactjs`. A search with labels and no words returns the newest records with those labels. The `label:` words in the box do not change the list filter.

### Labels

Each card shows the labels of the record as coloured pills, beside the kind and host pills. A label always has the same colour. The fixed tag `memorisation` is not shown. A label is whatever you name when you memorise ("label it release, wip") plus the one to three labels the agent adds.

| Control             | What it does                                                                                                                                                                                                                                                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Label pill**      | Adds that label to the filter. A label already in the filter shows as pressed.                                                                                                                                                                                                                                                        |
| **Filter chips**    | A bar above the list shows each label of the filter with an x. The x removes that label. **Clear labels** removes all of them.                                                                                                                                                                                                        |
| **Filter by label** | Opens a picker. It lists every label in use with its record count and a check box. Tick labels in a group to match any of them. **Add group** adds a group, and groups combine with AND. A line under the groups shows the filter, such as "Showing: (server or reactjs) and (api)". **Apply** sets the filter. **Cancel** leaves it. |

- The list shows only records that carry every label in the filter. A label written `a|b` counts as met when the record carries `a` or `b`. Case does not matter.
- The filter goes in the address as `?labels=release,auth`. A reload keeps it, and you can share the address. Changing the filter does not add a history entry.
- A new filter returns the list to page 1.
- The picker builds the same filter as the typed `server | reactjs, api`. The terminal and agents have no picker: they type the same groups in `--tags` and in the `tags` value of `recall`.
- When no record has all the labels, the page says so. The chips stay, so you can clear them.
- A label pill in the recall results adds to the same filter.

### Select and delete several

Select **Select** above the list to turn on select mode. Each card gets a checkbox.

| Control             | What it does                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------ |
| **Select all**      | Ticks every selectable card on the current page. It does not reach other pages.            |
| **Delete selected** | Off until one card is ticked. Opens one confirmation that states how many records will go. |
| **Cancel**          | Leaves select mode and drops every tick.                                                   |

- A card from a linked space cannot be selected. Its checkbox is off and the card says which space holds it.
- A tick on a card that a new filter hides is dropped, so you never delete a card you cannot see.
- After you confirm, the page leaves select mode, reloads the list and shows a result line: "Deleted 2." and one line for each skipped ID with its reason.
- A skipped record stays as it was. The reasons are: it no longer exists, it is in a linked space (read-only), or it is not a memorisation.
- If the request fails, the dialog stays open with an error and the ticks stay. Try again or select **Cancel**.
- Bulk delete works on the active space only, and reaches memorisations of any project in it.

### Repeat choice

Every save on this page asks first. Each dialog names the setting, says what it does, and offers **Cancel** and a confirm button. Nothing is sent until you confirm. The dialog shows progress while it saves, shows a server error inside itself and stays open, and closes when the save succeeds.

**Repeat memorisation** sets `memorisationRepeat`. Selecting a choice opens a **Change the repeat choice?** dialog that says what the choice does. It saves when you confirm. **Cancel** leaves the saved choice selected.

| Choice                      | Key value | Effect                                                                                   |
| --------------------------- | --------- | ---------------------------------------------------------------------------------------- |
| **Add a new memorisation**  | `add`     | Each snapshot of a session gets its own ID. Earlier snapshots stay. This is the default. |
| **Replace the earlier one** | `replace` | The new snapshot keeps the ID of the earlier one from the same session.                  |

### Size cap

**Size cap** sets `memorisationMaxSize` and `memorisationSizeUnit`. Pick a note length or enter a number. Choose **Characters** or **Tokens**, then select **Save**. A **Change the size cap?** dialog then says what the new cap does, for example that new memorisations above 1,000 characters are refused and saved records stay as they are. The two values save together when you confirm, because the allowed range depends on the unit.

Above the number box, a **Short**, **Medium**, **Long** or **Custom** choice shows the note length. The agent reads this length and sizes its notes to it. See [Using memory: Note shape and length](../start/using-memory.md#note-shape-and-length).

| Choice     | Default characters | Default tokens | Effect                                                   |
| ---------- | ------------------ | -------------- | -------------------------------------------------------- |
| **Short**  | 800                | 200            | Fills the number box with the Short value.               |
| **Medium** | 2,000              | 500            | Fills the number box with the Medium value. The default. |
| **Long**   | 5,000              | 1,250          | Fills the number box with the Long value.                |
| **Custom** | any number         | any number     | Shows when the number you typed matches no preset.       |

- Selecting a preset fills the number box. It does not save. Select **Save** to keep it.
- Typing a number that matches no preset switches the choice to **Custom**.
- Switching the unit while a preset is selected refills the box with that preset in the new unit.

| Unit       | Allowed range | Note                                                       |
| ---------- | ------------- | ---------------------------------------------------------- |
| Characters | 100 to 20,000 | The default is 2,000 characters.                           |
| Tokens     | 25 to 5,000   | An estimate: about one token for every four bytes of text. |

A number outside the range saves nothing and opens no dialog. The page shows the range for the unit you chose. Lowering the cap does not change records that you saved before. Both settings are global. A project config file cannot change them. Saving uses the [safe global save](web-ui-settings.md#how-saving-works).

### Edit presets

**Edit presets** on the Size cap card opens three number boxes, one each for Short, Medium and Long. Each box is in characters, with "about N tokens" beside it. N is the characters divided by 4, rounded up.

| Button            | What it does                                                                                                                                                          |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Save presets**  | Opens a **Save the note length presets?** dialog. On confirm, saves the three values as `memorisationShortSize`, `memorisationMediumSize` and `memorisationLongSize`. |
| **Cancel**        | Closes the boxes and drops your edits.                                                                                                                                |
| **Reset presets** | Fills the boxes with 800, 2,000 and 5,000. It does not save.                                                                                                          |

- Each value is a whole number from 100 to 20,000. Short must be less than Medium, and Medium must be less than Long. Each preset must also be at least one token above the one below it. OMMS refuses a bad edit, shows the rule on the page, opens no dialog, and keeps the previous values.
- The dialog lists the three values. When the selected preset changed, it also says that the size cap moves to the new value. The boxes stay open until the save succeeds. **Cancel** in the dialog keeps the boxes and your edits.
- Saving the selected preset also writes the size cap to the new value.
- Editing a different preset leaves the size cap alone.
- The presets are global settings. A project config file cannot change them. Saving uses the [safe global save](web-ui-settings.md#how-saving-works).

### Rerank text recall

**Rerank text recall (experimental)** sets `memorisationRerank`. It is off by default. Turning it on or off opens a **Turn on reranking?** or **Turn off reranking?** dialog. It saves when you confirm. **Cancel** leaves the switch as saved.

- With the switch on, text recall asks your reranker server to reorder the matches. Each match keeps its own confidence score, and the one-clear-match rule reads the first two in the new order. A match below the similarity threshold is still left out, so a recall that matches nothing still says so. Linked-space matches still follow own-space matches and are never reranked.
- The reranker server is the one from the Memory settings page (`rerankerApiUrl` and `rerankerModel`). While its URL or model is missing, the switch stays visible but disabled, with the reason. Set the server first on the Memory settings page.
- The general reranker switch (`rerankerEnabled`) no longer changes memorisation recall. Only this switch does.
- If the reranker server fails, text recall falls back to the confidence order.
- The setting is global and experimental. A project config file cannot change it. Saving uses the [safe global save](web-ui-settings.md#how-saving-works).

### API

| Route                                           | Returns                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/memorisations`                        | `data.memorisations`: `id`, `content`, `createdAt`, `host`, `kind`, `space` and `tags` (the labels, without the fixed tag). Optional `tags=a,b` keeps only records that carry every label (`tags=a\|b,c` needs `c` and either `a` or `b`), from every project of the active and linked spaces. The filter runs before the cap of 200 rows. |
| `GET /api/memorisations/labels`                 | `data.labels`: every label in use, as `label` and `count` (records that carry it), from the active and linked spaces. Case and surrounding spaces merge into one label. Most records first, then name. The fixed tag is left out. The label picker reads it.                                                                               |
| `GET /api/memorisations/recall?q=&tags=&limit=` | `data.count` and `data.matches`. Give `q`, `tags` or both. A match has `confidence` when `q` is text. With `tags` and no `q` it returns the newest labelled records. Status 400 when both are empty, 404 for an unknown ID.                                                                                                                |
| `POST /api/memorisations/bulk-delete`           | Body `{"ids": ["ms-4k7q2p"]}` with 1 to 500 `ms-` IDs, else status 400. Returns `data.deleted` (IDs) and `data.skipped` (`id` and `reason`: `not-found`, `linked` or `not-memorisation`). It deletes memorisations of any project from the active space only, handles a repeated ID once, and never changes a linked space.                |
| `DELETE /api/memories/:id`                      | The existing memory delete route. It removes a memorisation too.                                                                                                                                                                                                                                                                           |

`PUT /api/memories/:id` and `POST /api/memories/bulk-delete` refuse a memorisation. `POST /api/memories` refuses the type `memorisation`. Each refusal returns an error that names the Memorisation page.

The routes need the same web token as the other `/api/` routes.

## User preferences view

Open `http://127.0.0.1:4747/user-preferences`, select **User preferences** in the **Profile views** switcher at the top of **User profile** (`/user-profile`), or select **Open Preferences view** on the [User preferences](web-ui-settings.md#user-preferences) card in Settings. The page works in English, Chinese and Arabic, and reloads keep the view.

Standing user preferences complement the broader user profile. They hold short, explicit rules learned across independent sessions in the active memory space (`user-preferences.md`), together with an append-only evidence log (`user-preferences-evidence.jsonl`). Only items under **Confirmed** are injected into agent sessions.

From the top, the view shows:

1. The **User profile** / **User preferences** switcher, plus **Add preference**, **Preference settings** (which opens `/settings#settings-section-user-preferences`) and **Refresh**.
2. The path of the active space's `user-preferences.md` file, and an **Off in settings** badge whenever `userPreferences` is turned off for the global config or current project.
3. Three sections — **Confirmed**, **Candidates** and **Retired** — each showing its item count and one card per rule.

Each card shows a coloured state badge, its stable ID (such as `p1`), the rule text, the number of independent supporting sessions (`Support: N sessions`), an **Evidence (N)** button, and the item's actions.

| Action             | Where shown              | What it does                                                                                                                                                                                                                                                |
| ------------------ | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Add preference** | Header                   | Opens a dialog and adds a new rule straight under **Confirmed**. Text must be 1 to 200 characters on a single line, without line breaks or control characters; `<private>` regions are redacted and fully private text is refused.                          |
| **Edit**           | Every card (pencil icon) | Changes the rule's text while keeping its ID, state and supporting session count, applying the same validation and `<private>` redaction as **Add preference**.                                                                                             |
| **Confirm**        | **Candidates** cards     | Promotes a candidate rule to **Confirmed** at once, without waiting for more sessions.                                                                                                                                                                      |
| **Retire**         | Active cards             | Moves a confirmed or candidate rule to **Retired** so it is no longer injected, recording its previous state on the manual evidence event.                                                                                                                  |
| **Restore**        | **Retired** cards        | Returns a retired rule to the state recorded when it was retired. For an item retired by hand in the file with no recorded retirement state, it falls back to earlier `confirm` events, else candidate.                                                     |
| **Delete**         | Every card (bin icon)    | Asks first, then removes both the line in `user-preferences.md` and every matching record in `user-preferences-evidence.jsonl`.                                                                                                                             |
| **Evidence (N)**   | Every card               | Opens a dialog listing the item's recorded evidence events in chronological order: event kind (including the manual action for web changes), date, rule text, session ID (or **Manual change in web app** for web edits) and project folder where recorded. |

Every manual add, edit, confirm, retire and restore writes through the shared store lock and appends a `manual` event with an empty project path (`""`). Manual events record what changed in the UI and never add to an item's independent session support count.

### User preferences API

| Route                                    | Effect                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/user-preferences`              | Returns `data.path`, `data.spaceId`, `data.exists`, `data.settings` and `data.items` (each with `id`, `text`, `state`, `support`, optional `restoreState` and `evidence`).                                                                                                                                                           |
| `POST /api/user-preferences/items`       | Body `{"text": "...", "spaceId"?: "..."}`. Strips `<private>` regions (refusing fully private text with `400`), validates 1 to 200 single-line characters, creates a confirmed item, records a `manual` `add` event and returns `200` with `data.item`, or `409` (`space-mismatch`) if `spaceId` no longer matches the active space. |
| `PATCH /api/user-preferences/items/:id`  | Body `{"action": "edit", "text": "...", "spaceId"?: "..."}` (with the same `<private>` and single-line checks) or `{"action": "confirm" \| "retire" \| "restore", "spaceId"?: "..."}`. Returns `200` with `data.item`, `404` if `:id` is missing on disk, or `409` (`space-mismatch`) if the active space changed.                   |
| `DELETE /api/user-preferences/items/:id` | Optional body `{"spaceId": "..."}`. Removes the item from `user-preferences.md` and prunes its events from `user-preferences-evidence.jsonl`. Returns `200` with `data.deleted`, `404` if `:id` is missing, or `409` (`space-mismatch`) if the active space changed.                                                                 |

All four routes apply the same access checks as `/api/user-profile/item`: the standard web API token (the embedded local token or an unexpired API token), plus Basic Auth or a browser session cookie whenever `webServerAuthPassword` is enabled. The Preferences view sends the loaded `spaceId` with every mutation and reloads the newly active space if the server answers `409` (`space-mismatch`).

## Troubleshooting

| What you see                      | What to do                                                                                         |
| --------------------------------- | -------------------------------------------------------------------------------------------------- |
| A source or reader is unavailable | Fix its path or reader, or deselect that host. Refresh lists and preview again.                    |
| External API is not ready         | Complete External API in Settings. Ensure its key resolves in the web app process. Preview again.  |
| Session list is out of date       | Refresh the affected host's list. Review its selection and preview again.                          |
| An import is already running      | Reconnect to the current job or wait for that host's CLI or backfill run to finish.                |
| Group failed or was cancelled     | Keep completed results. Fix the named problem, refresh lists, preview and confirm unfinished work. |
| Memories not saved                | Fix the service in the reason, such as the embedding server, then select **Check again**.          |
| Resume is greyed out              | Read the sentence under it. Select **Use external API** or open the host.                          |
| Config changed before save        | Review refreshed values and save again.                                                            |
| Size cap is refused               | Enter a whole number inside the range shown for the unit, then save again.                         |

For the additive grouped API and legacy response fields, see [For developers: Web history-import API](../development/developers.md#web-history-import-api).
