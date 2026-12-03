# Web UI

OMMS serves a web app at `http://127.0.0.1:4747`. Use it to browse and edit memories, manage your user profile, and change settings.

## Starting the web app

One shared web app serves the page for every host. It runs as its own process, apart from any host session. It uses one port, one set of settings, and one memory store.

These things start it:

- **OpenCode, Pi, Claude Code, and Antigravity** each check the port when a session starts (Claude Code and Antigravity: when a hook runs). If an OMMS web app answers, the host uses it. If none answers, the host starts one `om-memory-system web` in the background. The web app keeps running after the session ends.
- **The login item** starts it when you sign in to your computer. It is on by default for OpenCode and Pi: each of their starts installs it while `webServerAutoStart` is `true`. Claude Code and Antigravity never install it. To turn it off, set `"webServerAutoStart": false` in the global config, or run `om-memory-system web uninstall`, which sets that value and removes the item. Turn it on again with `om-memory-system web install`, or on the Settings page. See [CLI: Web app commands](../features/cli.md#web-app-commands). Each host start keeps the newest OMMS copy in the item: the host's own copy, the global install, or the copy the item already runs. An older cached copy never replaces a newer one.
- **`om-memory-system web`** starts it by hand in the terminal. Press Ctrl+C to stop it.

Two hosts that start at the same time start one web app. A start lock (`~/.omms/web-start.lock`) makes the other hosts wait. A lock is stale when its process is gone or it is older than 20 seconds, so a crash does not block a later start.

If another program (not OMMS) uses the configured port, no host starts a web app. The host writes a `port-busy` code to the log. Set `webServerPort` to a free port.

To keep the web app off, set `webServerEnabled` to `false` in the global config. No host then starts it.

OpenCode does not run a web server inside its session. The web app has no OpenCode session, so it cannot use OpenCode's signed-in models. See [Settings page](web-ui-settings.md) for what changes.

## Sidebar header

The sidebar header shows the name **OMMS** at the section-title size, in semibold and in the normal text colour. The version of the running web app follows in a smaller, muted font, for example `v4.9.0`. The page reads the version from `GET /api/web/status`. The power button uses the same call every 15 seconds. When a restart brings a new version, the page reloads onto the new copy (see [Update button](#update-button)), so the header shows it at the next call. Before the first call answers, the header shows only the name. On a narrow screen, the top bar shows the same name and version. When you collapse the sidebar on a desktop, the header shows only the icon.

## Spaces item and tree

The first sidebar item is a **Boxes** icon labelled **Spaces**. It sits above **Chat**, which comes before **Project memories**, and uses the same row style. Select it to open the Spaces page. When you collapse the sidebar on a desktop, the item shows only the icon. Point at the icon to see the name of the active space. The narrow-screen menu shows the same item.

An arrow beside the item opens or closes a tree, like the tree of **Memory**. The tree has one row for each space that is not archived, and a last row, **Archive**, that always shows. Each row shows the avatar of the space as a small rounded chip, the name of the space, and a small green dot on the active space. The avatar is the two letters of the name, an icon, or an image (see below). The colour of the two letters comes from the name. A long name ends with an ellipsis. Point at the row to see the full name. The **Archive** row has the layers mark that **Shared** has in the Memory tree. It is marked as the current page when the Archive page is open. The tree remembers whether you left it open. It starts open on the Spaces and Archive pages.

Select a space row to open the card of that space on the Spaces page. Select **Archive** to open the Archive page. The page scrolls to the card and outlines it for a moment. Selecting a row does not switch the active space. Use **Activate** on the card for that.

The item and the tree read the active space from the status call that the header and the power button already use. They add no poll. The tree loads the list from `GET /api/spaces` when the active space changes, and when you change a space on the Spaces page. When you switch space with the CLI or the `memory` tool, the dot moves at the next status call. You do not need to reload the page.

When a config file sets `storagePath` for the project, that folder overrides the active space. The item then shows the words **Custom storage folder** under the label, and the Spaces page shows a note.

## Spaces page

Select **Spaces** or open `http://127.0.0.1:4747/spaces`. The page has three sections:

| Section            | What it does                                                                                                          |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| **Create a space** | Type a name and select **Create space**. The page then offers to switch to the new space.                             |
| **All spaces**     | Shows a card for each space that is not archived. Default is first. The others follow in the order they were created. |
| **Backups**        | Lists the backups in `~/.omms/backups/` with the space name, the date and the size.                                   |

The cards use the look of the cards on the Memory page. They sit in two columns, and in one column on a narrow phone. Two icon buttons next to **All spaces** switch between **Grid view** and **List view**. List view shows one space on each row. The browser remembers your choice. Each card shows the avatar, the name, the state (**State: Active** or **State: Available**), the folder size and the creation date. The card of the active space has a green outline and a green state line. An archived space has no card. It is on the Archive page.

A pencil button sits at the top-end corner of each card, like the pencil on the host cards of the Memory page. Select it to open **Edit space**. The dialog is the host **Change icon** dialog with a **Name** field added. You can upload an image, choose an icon, or select **Reset to default** for the two letters. PNG, JPEG, WebP and GIF files up to 20 MB are accepted, and the page crops an image to a square. **Save** renames the space first, if you changed the name, and then saves the avatar. Then the page loads the list again, and the sidebar tree shows the new name and avatar. If the server refuses a step, the dialog stays open and shows the reason. The name field of the Default space is editable like every other space's.

Each card has these actions: **Activate** (a play button, like the host cards), **Transfer**, **Export**, **Archive**, **Back up**, **Open folder** and **Delete**. Every action except **Activate** is an icon-only button. Point at a button to see its name in a tooltip. The **Open folder** tooltip also shows the folder path. Select it and the server opens the folder in the system file manager: Finder on macOS, File Explorer on Windows, or the Linux default. Only a request from this computer can open a folder. **Delete** is red. Every enabled button shows a pointer cursor. A disabled button does not. The server blocks some actions. A blocked button stays visible and is disabled. Point at it, or tab to it, and the tooltip gives the reason. Screen readers read the same reason. The Default space cannot be archived or deleted. The active space cannot be archived or deleted. The active space has no **Activate** button, because it is already active. In list view, the buttons sit at the end of the row.

**Activate**, **Archive**, **Restore** (on the Archive page) and **Back up** each open a confirmation dialog first. The dialog names the space and says what the action does. Nothing is sent until you select the confirm button. **Cancel** changes nothing. While the request runs, the dialog shows progress. If the server refuses, the dialog stays open and shows the reason. When the request succeeds, the dialog closes and the page shows the result. The **Activate** button that follows **Create space** opens the same confirmation.

- **Activate** tells you that every host and the web app use the space from their next turn. Nothing is moved or deleted. After it succeeds, the page reloads the memories, the user profile and the chats from the new space. If the server refuses, the previous space stays active.
- **Archive** tells you that the space leaves the sidebar tree and cannot be activated, and that its memories stay on disk. When it succeeds, the page says "Archived <name>. It is now in the Archive." and links to the Archive page.
- **Restore** tells you that the space returns to the tree and can be activated again, and that its memories are unchanged.
- **Back up** tells you that OMMS copies the space to a backup folder and checks the copy. The space does not change. When it ends, the page shows the backup location.

**Delete** asks for more than the other four. It opens a dialog that asks for the name. The dialog says that OMMS makes a backup first and then removes the space. Type the exact display name of the space to confirm. The **Delete space** button stays disabled until the text matches. While the delete runs, the dialog shows progress. When it ends, the dialog shows the backup location. If OMMS cannot remove the whole folder, the dialog shows a warning with the path of the folder that remains.

### Transfer, Export and Import

**Transfer** opens the Transfer dialog with the card's space as the source. Pick a target space, a mode of **Copy** or **Move**, an optional date range and an optional project, then select **Preview**. The preview shows the count, the source projects with a count each, up to five examples, and how many exact duplicates the target already holds. **Apply** turns on only after a preview. Any change to the filter clears the preview, and you must run it again. When no memory matches, the dialog says so and **Apply** stays off.

**Apply** with **Move** opens a confirm dialog. It names the source space, the target space and the count, and says that the memories leave the source only after the copy is checked. **Copy** uses the same dialog without that sentence. Nothing is sent until you confirm. The result says how many memories were copied or moved and how many duplicates were skipped and stay in the source.

The web app runs one transfer at a time. When a second apply arrives while one runs, the dialog says that another transfer is running, keeps the preview and lets you try again.

**Export** opens the Export dialog. It has an optional date range and an unticked box for the profile and personal memories, with a note that ticking it adds personal data. When the export ends, the dialog shows how many home paths and email addresses were replaced, says that names typed inside memory text are not detected, and offers the file as a download. When the range holds no memory, the dialog says so and offers no file.

Next to the space list, **Import** reads an export file into a new space. Pick a file, type a name for the new space and optionally a project folder. With the folder empty, the dialog says that the project labels of the file are kept. With a folder, it says that all projects of the file merge into that one project and shows how many projects the file holds. When the file's embedding model differs from the settings, the dialog shows the warning with both models. It asks for confirmation before it runs. A taken name or a missing folder is shown in the dialog, and nothing is imported.

See [Memory spaces](../features/memory-spaces.md) for the rules of each action.

### Linked spaces

Each card has a **Linked spaces** section. It lists the linked spaces by name. A linked space that is archived or deleted is marked **Unavailable**. **Link a space** adds a link after a confirmation that says searches in this space can then also read the memories of the linked one. Each row has an **Unlink** button with a confirmation that says no memory is deleted. Search results from a linked space carry its name, and results of the space in use rank first.

Each backup has **Restore as new space**. A restore never overwrites a space. It creates a new space named like `Experiments (restored 2026-11-06)`. If a backup file is damaged, the page shows the server message. The message names the damaged file.

The Backups list uses the shared paged list: 5 rows to a page, a sort menu and a custom page size. The page has English, Chinese and Arabic text. See [Memory spaces](../features/memory-spaces.md) for what a space is and for the CLI commands.

## Archive page

Select **Archive** in the Spaces tree or open `http://127.0.0.1:4747/spaces/archive`. The page lists the archived spaces. It uses the style of the Backups list on the Spaces page: the shared paged-list toolbar (**Show** _N_ **results**, **Custom**, **Sort by** with a direction button, and **Archived spaces:** _N_ at the end), then one bordered card for each space. The list pages at 5 rows by default.

Each card shows the avatar and the name, then one line: **Archived:** the date and time, **Created:** the date, and **Size:**. A space that was archived before OMMS recorded the date reads **Archived: not recorded**, and it always sorts last. The default sort is **Newest archived**. You can also sort by name, by creation date and by size.

Each card has **Restore**, a **Back up** icon button and a red **Delete** icon button. Every button has a pointer cursor and a tooltip for the icon buttons.

- **Restore** opens a confirmation. It says that the space returns to the sidebar tree and can be activated again, and that its memories are unchanged. When you confirm, the space leaves the list. It returns to the tree and to the Spaces page as a card. It does not become the active space. Use **Activate** on its card for that.
- **Back up** opens the same confirmation as on the Spaces page.
- **Delete** asks for the exact name, as on the Spaces page.

With no archived space, the page says "No space is archived."

## Power button

When you open the page from the same computer, the sidebar footer shows a power button. It is green while the web app answers, and grey when the last check failed. The page checks every 15 seconds. Select it to open a dialog with two actions:

- **Restart** (the main action) starts a fresh copy of the web app on the same port. The page waits up to 30 seconds for the copy to answer, then reloads. If the restart fails and the old web app still answers, the dialog opens again and says so.
- **Stop** turns the web app off and exits it with code `0`. The page shows a stopped screen with the command `om-memory-system web`. On macOS and Linux the login item restarts a web app that crashed, but never one that exited with code `0`, so Stop keeps it off. See [Login item restart](../features/cli.md#login-item-restart).

A stop lasts until the next OpenCode start, Pi start, Claude Code or Antigravity prompt, `om-memory-system web install`, or login. Then a host starts the web app again.

The routes are `GET /api/web/status` (version, `canControl`, and an `instance` value that changes with each web app process), `POST /api/web/restart`, and `POST /api/web/stop`. Stop and Restart need the local API token (`~/.omms/.auth-token`) and a loopback caller. Without the token they return `401`. From another address they return `403`. A web app that cannot restart itself returns `409`. On success they return `202` before the web app stops. A second request that arrives while a stop or restart is running also gets `202` and does nothing more. Each request writes one log record (`stopping`, `restarting`, `already_running`, `refused_auth`, `refused_not_loopback`, or `unsupported`) and the version. The log never holds the token. The page hides the button when it may not control the web app.

How Restart works:

- **Login item:** the service manager restarts it (`launchctl kickstart -k` on macOS, `systemctl --user restart` on Linux). If that command fails, the web app starts a detached copy instead.
- **Started by a host or by hand:** the web app starts a detached copy first. The copy waits while the old web app holds the port. The old web app then stops serving and exits when the copy answers. A web app you started by hand loses its terminal, so its output no longer shows there.

The copy takes the port through the 5-second check in "Port ownership and step-aside" below, so a restart takes up to about 7 seconds.

The old web app gives its copy an instance ID. It exits only when `GET /api/health` on the port reports that ID. Health needs no credentials, so this works with HTTP Basic Auth on. Another web app that waits for the port can take it first:

- If that web app is older, the old web app asks it to step aside. It asks each older web app once. The copy then gets a new 15 seconds to take the port.
- If that web app has the same or a newer version, or its version cannot be read, the old web app stops the copy and exits.

A restart does not leave the port empty when the copy fails:

- If the copy cannot start, or exits in its first second, the old web app keeps serving.
- If the copy exits after the old web app stopped serving, the old web app serves again.
- If the copy does not answer within 15 seconds, the old web app stops the copy and serves again.

Each failed restart writes one log record `Web app restart failed` with a code: `spawn-error`, `copy-exit`, `handoff`, or `other-owner`. The code `other-owner` means another web app of the same or a newer version took the port.

### Port ownership and step-aside

One OMMS process owns the port. A process that finds the port busy waits and checks every 5 seconds. It takes the port only when the owner stops answering.

A standalone web app that waits exits with code `0` when the owner runs a newer version. It writes one log record `Web server waiter retired` with its version. An old waiter cannot then take the port when a newer web app restarts.

`om-memory-system web install` can ask an older owner to step aside. The request is `POST /api/web/step-aside`. It needs the local API token (`~/.omms/.auth-token`) and a loopback caller. The owner refuses with `409` when the caller is not newer than itself.

- A standalone web app (`om-memory-system web` or the login item) stops serving and waits up to 60 seconds for the caller's copy to take the port. The wait covers an update restart that launchd holds for its 30-second restart throttle. Then it exits with code `0`. If no web app takes the port, it restarts onto the newest copy through the launcher and logs `Web app step-aside` with the code `no-new-owner`. If that restart fails, it serves again itself.
- A web app inside an OpenCode session stops serving. The session keeps running. The web app waits 60 seconds before it can take the port back, so the login item can bind first. Only an older OpenCode plugin runs a web app in its session.
- Each request writes one log record with the outcome (`stepped_aside`, `refused_not_newer`, or `refused_auth`) and both versions. The log never holds the token.

OMMS 3.5.0 and earlier have no step-aside route. Stop those web apps by hand.

A global install of the terminal command is optional. The login item and the hooks run the newest OMMS copy on the machine without it. To put the command on your `PATH`:

```bash
npm i -g om-memory-system      # or: bun add -g om-memory-system
om-memory-system --version
```

## Update button

When npm has a newer release, the sidebar footer shows an **Update** button. In the open sidebar it sits after the GitHub link. In the collapsed sidebar it shows as an up-arrow icon. On a phone it has its own row above the footer icons. It shows only on this computer, under the same rule as the power button. Select it to open a dialog:

- The running version and the newer release.
- The update command for each host, each with a **Copy** action. OpenCode and Pi need their own update command and a restart. The command for the global command and the web app is `npx -p om-memory-system@latest om-memory-system web update`. It takes the install lock and also repairs a broken global install.
- **Update web app** installs the release globally and restarts the web app on it. The page shows progress, then reloads on the new version. When a step fails, the web app keeps running and the dialog says what to do next. For `install-busy`, `incomplete-install`, `network`, `permission`, and `timeout` it shows its own line; for any other code it shows the code. When no npm sits beside the web app's Node.js, for example under Bun, the action is off and the dialog says so.

A standalone web app (`om-memory-system web` or the login item) checks npm `latest` when it starts and then every 10 minutes. While a page is open, it checks again when the last check is more than a minute old, so a newly approved release shows within about a minute. A release counts only when it is newer than the running version and is not a prerelease. Set `OMMS_DISABLE_UPDATE_CHECK=1` to turn the check off. A failed check keeps the last result and writes `Web app update check failed` with the code `unreachable`.

`GET /api/web/status` reports the result in its `update` field:

| Field        | Meaning                                                        |
| ------------ | -------------------------------------------------------------- |
| `available`  | The newer release, or `null`.                                  |
| `state`      | `idle`, `installing`, `restarting`, or `failed`.               |
| `code`       | The failure code while `state` is `failed`.                    |
| `canInstall` | `true` when npm sits beside the Node.js that runs the web app. |

`POST /api/web/update` installs the release and restarts the web app onto it. It has the same guards as Restart:

- Without the local API token it returns `401`. From another address it returns `403`.
- With no newer release, with no npm beside Node.js, with no launcher at `~/.omms/bin/omms-launch.mjs` (every restart onto the new copy runs it, the login item's included), or while a Stop or Restart runs, it returns `409`. Stop and Restart also return `409` while an update runs.
- Otherwise it returns `202`. A second request while an update runs also gets `202` and starts nothing.

How the update works:

1. The web app takes the install lock `~/.omms/global-install.lock`, so only one global install runs on the computer. It reads the global version again. When another web app or `web update` has already installed the release completely, it skips npm.
2. The web app runs `npm install -g om-memory-system@<version>` with the npm beside its Node.js, without a shell (Windows runs `npm.cmd` through one). Only a plain `x.y.z` version reaches npm.
3. The web app reads the version of the install beside its Node.js, then checks that the install is complete. When a dependency folder is missing or empty, it runs the same install once more. It restarts only when the install reports the new release and is complete. It removes the lock after every outcome.
   - The lock also names npm, so it stays live when the web app exits before npm ends.
   - A web app asked to step aside or retire during its install stops serving, then exits only after npm ends, at most 6 minutes later. Under the login item an earlier exit would stop npm mid-write.
4. The restart runs the OMMS launcher (`~/.omms/bin/omms-launch.mjs`), so the newest copy on the machine serves. A login item restarts through the service manager, and the login item runs the launcher too.

The web app keeps serving its current version when a step fails. The `code` names the step:

| Code                                  | Meaning                                                                                                                                                                                         |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `permission`                          | npm could not write to the global folder (`EACCES` or `EPERM`).                                                                                                                                 |
| `network`                             | npm could not reach the registry.                                                                                                                                                               |
| `npm-exit`                            | npm failed for another reason.                                                                                                                                                                  |
| `timeout`                             | npm ran longer than 5 minutes and was stopped.                                                                                                                                                  |
| `spawn-error`                         | npm or the restarted copy could not start.                                                                                                                                                      |
| `version-mismatch`                    | The install beside Node.js does not report the new release. A custom npm prefix (`prefix` in `.npmrc`) installs where the launcher does not look. Use the global command in the dialog instead. |
| `install-busy`                        | Another web app or `web update` is installing. Wait a few minutes, then select **Update web app** again.                                                                                        |
| `incomplete-install`                  | The install still had a missing or empty dependency folder after one repair. OMMS kept the current version. Run `npx -p om-memory-system@latest om-memory-system web update` in a terminal.     |
| `no-launcher`                         | The launcher is missing.                                                                                                                                                                        |
| `copy-exit`, `handoff`, `other-owner` | The restart failed. See [How Restart works](#power-button).                                                                                                                                     |

Each update writes `Web app update` log records with the outcome, the code, both versions, the npm exit code, and the duration. When the install check found a missing part, the record also names it in `missing`, for example `js-base64`, and `npm` says `repaired`. The log never holds npm output, a path, or the token. See [Install lock and install check](../features/cli.md#install-lock-and-install-check).

The install can also start by itself. The check compares npm `latest` with the older of the running copy and the global install, so a web app that runs from a current host copy still updates a global install that is behind. When the check finds a newer release, the standalone web app starts the same install the **Update web app** action starts, with no button pressed and no page open. An open page shows the same progress through the `state` field: `installing`, then `restarting`. When the restarted web app answers with a new `instance`, the page reloads itself on the new version, also when no dialog is open. The same reload follows a power-button restart. The page skips the reload before the first status answer and while the call fails, so a brief outage during the handover does not reload it.

The automatic install obeys the same gates as the button: it does not run when the check is off, when no npm sits beside the web app's Node.js, when the launcher at `~/.omms/bin/omms-launch.mjs` is missing, or while another install or restart runs. A web app that serves inside a Pi or OpenCode session never updates itself. When another install holds the lock, an automatic install logs `busy` with the code `install-busy`, stays idle, and tries again at the next check. After a failed automatic install, the web app waits 30 minutes before another automatic attempt; the **Update** button still starts a manual install during that wait. No new settings were added: `OMMS_DISABLE_UPDATE_CHECK=1`, which turns the check off, is the only off switch.

## Filters and memory cards

The Project memories page has two filters above the search box:

- **Project** lists each project. It filters the page to the memories of one project.
- **Label** lists each label with the number of memories that carry it, for example `npm (3)`. It filters to memories with that exact label, ignoring case. When you pick a project, the counts cover that project only. Choose **All labels** to clear it. `GET /api/keywords` returns the list, and takes an optional `tag` parameter for the project.

The search box finds memories by meaning. It ranks results and does not filter by label. A text search clears the Label filter.

A memory card with a prompt shows the prompt, then the memory, each in its own bordered card. Commands in backticks show as code. Fenced code and `<pasted_content>` blocks show in their own code cards inside the prompt. Every card has the same folded height, so the cards in a row line up: 24rem on a phone, 20rem on a tablet, and 22rem from 1024 px, where the list shows two columns. A longer card is cut short with a fade. Select **See more** to show the whole card and **See less** to fold it again.

## Memory badges

- **Memory type** identifies the stored category, such as `analysis` or `bug-fix`. Its pill uses coloured text and an outline with no coloured fill. Each type keeps its colour across cards and reloads. Unknown stored types keep their literal names.
- **Tags** identifies keyword pills. Their existing colours stay unchanged. Select a keyword to filter memories by it.
- Hover or focus a type or tag to show its role tooltip. Tooltip text follows the selected language. Type names and keyword values stay unchanged.
- **LINKED** uses green text and an outline beside the existing link icon. It marks an existing prompt-memory relationship. Unlinked items have no LINKED pill.

Types remain separate from keyword tags. Displaying a badge writes no labels, tags, or relationships to the memory store.

## Language

The sidebar footer shows the current language: EN, ZH, or AR. Select it to choose English, Chinese, or Arabic. The page remembers your choice for the next visit.

## Appearance preview

The approved appearance preview uses warm light and dark themes. The web UI follows the system light or dark setting until you click the theme toggle. Then it keeps your choice in that browser. Interface text uses the system sans-serif font. Technical values use JetBrains Mono. Shared fields and default buttons are 36px high; small and large buttons are 32px and 40px. The mobile navigation target is 44px high. Selected rows use a neutral colour.

Application page titles use H1 at 24px. Main sections use H2 at 18px, with nested H3 titles at 15px. Normal UI text is 14px. These sizes use relative units and follow browser font preferences and zoom. Dialog titles use the 18px section role. Headings inside stored memory Markdown, such as "Request" and "Outcome", render as bold, muted, uppercase 14px labels. Workflow cards in the profile use the same card layout as patterns, with numbered blue step pills, in two columns from 640px.

The preview keeps the existing routes, features, preference keys, legacy migration, right-to-left layout, and save timing. Dialog close labels are translated in English, Chinese, and Arabic. The separately approved dialog correction returns focus only to a connected opener and respects a consumer focus handler.

The preview used synthetic data on loopback port 5179. It did not use the normal web backend.

## Memory page

Select **Memory** or open `http://127.0.0.1:4747/memory`. It opens on five cards of the same size: **Pi**, **OpenCode**, **Claude Code**, **Antigravity** and **Shared**. A host card opens only that host: its status and main action (Pause, Resume or Retry), its sessions, the folders that need a map, and its own settings. **Shared** holds **Profile learning**, **Memory limits**, **Keyword matching**, **Reranker** and the saved directory maps. Each host card has an avatar that you can change, and the cards turn amber when memories cannot be saved.

**Import all hosts** on the overview previews every host with history on this computer, in all projects, with both outputs: Project memories and User profile. A dialog states the sessions, model calls and time before any model call. **Customise** holds the hosts, scope, session lists and model choice. The hosts and scope you tick stay after a refresh. The server runs the selected hosts sequentially and retains completed work after failure or cancellation.

Profile learning separates **Analyse waiting prompts** inside OMMS from **Re-analyse chat history**, a reviewed forced profile-only import. The [Memory page guide](web-ui-memory.md) covers operations, estimates, limits, maps and [old Settings redirects](web-ui-memory.md#old-settings-links).

Browse results on `/project-memories` and `/user-profile`. `/` resolves to Project memories. User profile, Skills, Memory and Settings each have an arrow that opens or closes their list in the sidebar, and each remembers its own choice; both remain reachable through desktop collapse and the mobile drawer.

## Chat page

Select **Chat** or open `http://127.0.0.1:4747/chat` to ask questions about your memories and profile. Answers cite their sources. The [Chat page guide](web-ui-chat.md) covers setup, citations, folders, deleting chats, and copying `chats.db` to another computer.

## Skills page

Select **Skills** (below **User profile**) or open `http://127.0.0.1:4747/skills`. The page keeps the **Activity** chart band at the top, followed by a page search box and a row of six section chips (**Skills**, **Pending proposals**, **Recent proposals**, **Ideas**, **Watched folders**, **Recording**). Selecting a chip shows one section at a time and updates the address (`/skills#skills-section-pending`, for example); browser Back returns to the previous chip. Unselected sections stay mounted in the page, so drafts, found ideas and page numbers survive a chip switch. Opening a skill switches to that skill's own view with a floating table of contents. See [Configuration: Skill learning](../start/configuration.md#skill-learning) for the settings.

- **Activity.** This band sits above the search box and chips. Choose the time range in the section header:
  - **Days** shows one bar per day. The menu next to it offers **Last 30 days** (the default) or one calendar month that has uses.
  - **Months** shows 12 bars, January to December, for one year. The menu offers each year with uses and the current year.
  - **Years** shows one bar per year, from the first recorded use to the current year.

  The range applies to the count strip, the use and breakdown charts, and the **Unused** filter. The browser remembers the range. If the remembered month or year has no uses any more, the section goes back to the last 30 days. While a new range loads, the old charts stay on screen and dim. All dates are UTC.

  Select **Hide charts** (or **Show charts**) in the header to fold the chart grid away while keeping the count strip visible; the browser remembers the choice.

  The count strip shows five numbers: uses in the range, failed turns, active skills, **Unused skills** (select it to jump straight to **Skills** with the **Unused** filter), and **Pending proposals**. For **Days** and **Months**, each use count shows a word and arrow comparing it with the equal window before (for example "up 20%", "down 10%", "no change" or "new"), with a line below naming the comparison window. **Years** shows no comparison.

  Eight chart cards follow (one column on narrow screens, two on wide screens; **Uses per day/month/year** spans the full row):
  - **Uses per day**, **Uses per month** or **Uses per year** shows successful uses in green and failed uses in red with diagonal stripes.
  - **Most used skills** shows the 8 most used skills in the range. **Show more** adds 8 skills at a time, and **Show less** goes back to 8. Long names end with an ellipsis; hover over or tab to a name to read it in full. Select a name or bar to open that skill.
  - **Most failed skills** ranks skills with at least 3 uses and at least 1 failed turn by failure share (failed turns divided by uses). Select a name to open that skill.
  - **Proposal pipeline** counts all proposals in each state (including `0` next to an empty track) and does not depend on the range. Below the bars it states the median time to decide across person and agent applies and rejects, or "No decisions yet."
  - **Uses by host** compares successful and failed uses across Pi, OpenCode, Claude Code and Antigravity.
  - **Uses by project** shows the top 8 projects in the range (with **No project** for unmapped turns and a note when more than 8 projects exist).
  - **How skills were invoked** splits uses into **File read**, **Slash command** and **Skill tool**.

  Each chart has a summary line, and screen readers receive the same numbers in a table. When recording is off and no uses exist, the empty state links to the **Recording** section.

- **Page search.** The search box directly above the chips searches skills, pending proposals, recent proposals, watched folders and archived skills at once (up to 20 results). Choosing a skill opens its view; choosing a proposal selects its chip, moves the paged list to the page that holds it, scrolls to it and outlines it; choosing a folder or archived skill selects **Watched folders** and reveals that row.

- **Skills section.** Lists skills from the watched folders and recorded turns. Each ranked row shows the skill name, uses, failed turns, attention, last use and mode, without repeating the folder path. A skill that meets the rule gets a **Suggested** badge. A green check beside the name marks a modified skill (at least one proposal in state `applied`, excluding undone proposals); point at or tab to the check to read "Modified on" and the date.

  Above the list:
  - Filter tabs: **All**, **Most used**, **Not modified**, **Modified**, **Suggested** and **Unused**, each with a live count. **Most used** is blue, **Modified** is green, **Unused** is red, and **All** and **Not modified** are neutral, so blue means only **Most used**.
  - **Folder** menu (shown when two or more folders are watched): filters by watched folder, showing paths under your home folder as `~/...` with each folder's skill count. The browser remembers the choice.
  - **Filter skills by name** box: keeps the skills whose name contains the text, ignoring case. It works in every tab, including **Most used** and **Unused**. The row wraps, so the box stays visible beside the tabs on a narrow window. **Archive all** and **Auto archive** act only on the skills it shows. Both also follow the Activity range, so with a month or a year chosen they act on the skills that are unused in that period.

  Every skill row in **All**, **Most used**, **Unused** and the other tabs has an "i" button beside its name. Select it to read the skill's name, its folder and the `description` from its `SKILL.md` front matter. A skill with no description says so. Text inside `<private>` tags does not show.

  Choosing **Most used** lists the skills used at least once in the last 30 days, most used first, then by name, whatever the sort menu says. Each row has a rank label such as **(1)** or **(2)** before the name, and a line such as "32 uses · 60% of calls". The percent is the skill's uses divided by the uses of all the skills in the list, as a whole percent, or "<1%" when it is above zero and below one. A rank keeps its number when the name filter hides other rows, so **(7)** always means the seventh most used skill. The **Folder** menu narrows the list before ranking, so with a folder chosen the ranks and percents count that folder only.

  Choosing **Unused** lists watched skills with no recorded use in the chosen Activity range, showing each skill's folder, last use, **Lock**, **Archive** and **Delete**. When every watched skill was used in that range, the list says so.
  - **Lock** keeps a skill out of **Archive all** and **Auto archive**. **Lock** and **Unlock** ask first in a dialog, and **Cancel** changes nothing. A locked skill shows a lock mark and the button reads **Unlock**. Locks survive a restart. A locked skill keeps its own **Archive** and **Delete**, which ask first as before.
  - **Archive all** shows a preview of every unlocked unused skill the list shows, with the folder each one moves to (`archived/<name>/`), the number of locked skills it skips and the reason for any skill it cannot archive. Nothing moves until you confirm. Then OMMS checks each skill again and reports how many moved and which were refused. A skill used or locked since the preview stays in place.
  - **Auto archive** shows a preview of groups for the same skills. A switch chooses **By similarity** (the embedding model, nothing stored) or **By name** (shared name words). You can rename a group or remove it, and a group name that is not lowercase letters, digits and dashes, or is `archived`, is refused with the reason. Confirming moves each skill to `archived/<group>/<name>/`, such as `archived/cloudflare/cloudflare-workers/`. A skill with no group, and every skill of a one-skill group, moves to `archived/<name>/`. When the embedding model is not available, the preview uses **By name** and says why.
  - Each of the two buttons has an "i" button beside it, like **AI Cleanup** on the Memory page. It says what the button does, that locked skills are skipped, that nothing moves until you confirm the preview, and that you can restore each skill from **Archived skills**.
  - The server refuses both buttons while **Record agent turns** is off.

- **Archive, restore and delete.**
  - **Archive** opens a confirmation dialog that names the real skill folder (as `~/...`), the destination `archived/` folder inside that watched folder, file count, symlinks pointing to it and any pending proposals. When links point to the folder, the dialog warns that other tools linking to it lose the skill too until you restore it. Confirming moves the folder into `<watched folder>/archived/<name>/` and renames `SKILL.md` to `SKILL.md.archived` so no host loads it. **Archive all** and **Auto archive** use the same move.
  - **Delete** (on unused skills) and **Delete permanently** (on archived skills) open a dialog with the same preview, an **Archive instead** button for active skills, and a text field that requires typing the exact skill name before **Delete for good** unlocks.
  - See [Skill learning: Unused skills and the archive](../features/skill-learning.md#unused-skills-and-the-archive) for the skip rule, symlinks, the grouped layout and recommended folder layout, and [ADR-064](../adr/064-grouped-skill-archive-and-bulk-archive.md) for the rules behind the bulk actions.

- **Paged lists.** Ranked skills, unused skills, archived skills, and the history and turns of one skill show 5 rows per page. Proposal lists (Pending, Recent and one skill's proposals) show 3 cards per page. The toolbar above each list offers **Show** (3, 5, 10, 25, 50 or 100), **Custom** (1 to 200) and **Sort by** with a direction arrow. Ranked skills sort by **Most used**, **Needs attention**, **Name (A–Z)**, **Last used**, **Failed turns** or **Last modified**. Proposals sort by **Newest**, **Oldest**, **State** or **Skill**. History and turns sort by **Newest** or **Oldest**. The browser remembers the size and sort of each list.

- **Recording section and off notice.** While **Record agent turns** is off, an info notice at the top of the page says nothing is recorded yet and links to the **Recording** section on this page. **Recording** renders the same Skill learning settings card as Settings, so you can turn recording on, adjust redaction or delete recorded turns without leaving the page.
- **Record past turns.** Offered in the **Skills** section while recording is on and no turns are recorded. A progress bar tracks the run and shows the count of turns recorded when it finishes.
- **Skill view.** Shows the path, counts, a **Uses in the last 30 days** chart, proposals, **History**, recent turns and **Failures** for one skill. A floating table of contents starts with **All skills** and lists the sections. **Draft improvement** sends the skill file and its recent turns to the external API model and saves a pending proposal. Choosing **Automatic** shows a warning and waits for confirmation.
- **Failed tool calls.** Selecting "N failed tool calls" on a recorded turn opens a dialog listing each failed call in order (position, tool name, error text, input excerpt with **Show full input** and **Copy**). Calls load on demand and log nothing.
- **Failures and Explain failures.** Groups failed calls that count against the skill (up to 50 groups, paged 5 to a page). **Explain failures** sends the top 10 groups and `SKILL.md` to the external API model after first-use confirmation and labels causes as **Skill fix**, **Host or harness bug**, **Environment problem** or **Unknown** with suggested actions. The reply is shown in place and never saved.
- **Pending and Recent proposals.** Each proposal shows one state (`pending`, `applied`, `applied automatically`, `rejected`, `stale` or `undone`), starts compact with a two-line summary and a `+added −removed lines` chip, and expands via **Show more** to load the full diff and evidence turns (3 by default, up to 6 expanded, paged 6 to a page beyond).
  - Selecting **Apply** or **Reject** on a card opens a confirmation dialog naming the proposal and its effect before any request runs.
  - **Pending proposals** includes a checkbox on each card and a selection toolbar with a tri-state **Select all**, **Apply selected** and **Reject selected**. Selection survives paging and chip switches. Confirming opens the same dialog listing every chosen proposal, runs them one at a time in list order with live progress ("Applying 2 of 3…"), shows each result, closes when all succeed and stays open on a failure with failed items still selected. **Apply selected** disables with a tooltip and screen-reader hint when two chosen proposals belong to the same skill; **Reject selected** has no such limit.
  - **Recent proposals** lists every decided proposal newest first. An applied proposal offers **Undo** while the file matches what OMMS wrote.
- **History.** The skill view lists each change of the skill on a timeline, newest first, with **Revert to before this change** on the latest applied change.
- **Ideas section.** Combines two subsections without adding another section chip:
  - **From profile workflows** lists validated recurring workflows from your user profile ranked by readiness score, with a paged list, sort menu (**Readiness**, **Most frequent**, **Confidence**, **Name (A–Z)**), matched watched skills, and a **Show ineligible workflows** toggle that displays blocked rows with their reason (`Pending validation`, `Too few steps`, or `Low frequency`). Offline promotion makes no model call and works even while turn recording is off. Select **Promote to loop skill** to open the preview-and-confirm dialog: check the 4-part loop contract checklist, choose a watched folder, retry budget (`1` to `10`, default `3`), and generation mode (deterministic offline by default, or opt-in External API refinement with cost disclosure), then confirm to save a pending proposal and jump directly to **Pending proposals**.
  - **From recorded turns** sends recent turns to the external API model and lists up to three skill ideas. Pick a watched folder and select **Draft skill** to create a pending proposal. When recording is off, this subsection explains that ideas come from recorded turns and links to **Recording**.
- **Watched folders section.** Shows each watched folder as `~/...` (full path on hover) with its skill count, add/remove controls, and **Reset default** when set in config. When two or more watched folders hold non-symlink skill folders, an info callout recommends keeping skills in one home folder such as `~/.agents/skills` linked into each tool. Below the folders, **Archived skills** lists every archived folder with **Restore** (confirm dialog) and **Delete permanently** (exact skill name required). A skill that **Auto archive** put in a group shows its group, and it restores and deletes like any other. Restore removes the group folder when it is then empty.

## User profile page

Open `/user-profile` to see learned preferences, patterns and workflows.

The footer of each card shows two numbers:

- **◎ 36** is how many times profile analysis matched this item. It has no upper limit.
- **ⓘ 10 evidence** is the number of evidence items. OMMS keeps up to 10 per item. A card with no evidence does not show it.

Select **10 evidence** to open a window that shows the item's section, its description, and its evidence as a numbered list. Press Escape to close the window. Focus goes back to the button.

Each workflow card also includes a **Promote to loop skill** button in its footer. For eligible validated workflows (at least 3 steps and 2 runs), it opens the shared workflow promotion dialog to preview the 4-part loop-ready `SKILL.md` and save a pending proposal. For ineligible workflows, the button stays visible and disabled with a tooltip and screen-reader reason explaining why promotion is blocked.

The profile model writes each evidence item from your prompts, so an item can be a summary, not an exact quote. **Added by a manual memory save** means that you or an agent saved the item with the `memory` tool.

**Clean up categories** shows the number of categories beside its label. It opens a review of category names that mean the same thing:

1. OMMS groups the names and the profile model proposes one name per group. This runs in the background with a progress line, one model call per 20 groups. On a large profile it can take many minutes. Closing the window does not stop it. **Build a new preview** starts over.
2. Each group lists its names with item counts. Clear a group's box to skip it, or edit its name. Groups that the AI checked start selected. Groups marked **Not checked by the AI** start cleared; select one to include it.
3. **Apply selected** renames the categories of the selected groups. No memory is changed, merged or removed.
4. **Undo last cleanup** restores the names the last cleanup changed.

A group marked **Not checked by the AI** used its most used name because the profile model did not answer. Check its names before you select it: the AI did not confirm that they mean the same thing.

While a preview exists, a banner under the profile details shows its state, so you do not need to keep the window open:

- **Running:** shows the progress, such as "batch 3 of 15", with an **Open review** button.
- **Ready:** says that a preview is ready and how many groups it holds, with the same button.
- **Failed:** shows the error. **Open review** opens the window, where **Build a new preview** starts over.

The banner only reads the state. It never starts a preview or calls the model. It hides while the window is open and shows the current state when you close it. It stays until you apply or undo a cleanup, or the web app restarts. If the web app cannot be reached, the banner is hidden until you open the page again.

An **i** button sits beside **AI Cleanup** and beside **Clean up categories**. Select it to read a short explanation. Press Escape or select elsewhere to close it.

**AI Cleanup** asks the profile model to merge memories that say the same thing and to remove memories that are too vague to help. It can change preferences, patterns and workflows.

1. Choose the memories to check. The window opens with no memory ticked. A shortcut replaces the selection. Each shortcut shows a tooltip when you point at it or move the keyboard focus to it:
   - **Clean All** selects the memories that **Low Freq** and **Same Category** select, together.
   - **Low Freq (≤3)** selects memories that OMMS has seen 3 times or fewer.
   - **Same Category (3+)** selects the memories of each category that holds 3 or more memories. Checked memories count toward the 3. The category names must match exactly, so run **Clean up categories** first to select more. Memories with no category are left out.
   - **Select All** selects every memory, also the checked ones. Use it to check the whole profile again.
   - **Deselect All** removes every tick.

   **Clean All**, **Low Freq** and **Same Category** select only memories that are not checked (see below). They show a note under the buttons. When they leave out checked memories, the note says how many, for example "Already checked and skipped: 1,250". **Select All** and **Deselect All** clear the note. When the window opens, these three buttons wait until OMMS has read the checked memories. Point at a waiting button to read why. **Select All** and **Deselect All** work at once.

2. The green box under the list shows how many memories are selected. A memory that AI Cleanup already checked shows a **Checked** label. Point at the label to read what it means.
3. **Analyze Selected** starts the cleanup. OMMS sends the selection to the model in batches of up to 100 memories, one batch at a time. A batch holds one kind of memory. Memories with the same category go in the same batch, if the category has 100 selected memories or fewer. OMMS splits a larger category across batches. The window shows the progress, such as "Batch 3 of 14", and a **Stop** button.
   - You can close the window. The cleanup keeps running. Open **AI Cleanup** again to see the progress, or the review when the cleanup is done.
   - **Minimise** (the **−** button next to **×**) hides the window and shows a small status button at the top right. It shows the batch progress, then **ready to review** or **failed** when the cleanup ends. Select it to open the window again. **×** closes the window without the status button.
   - **Stop** ends the cleanup and shows your selection again. OMMS saves nothing, and marks no memory as checked.
4. Review each merge and each removal. When a batch failed, a note says how many batches failed. Their memories stay unchanged.
5. **Apply Changes** saves only the changes you ticked. Every other memory stays exactly as stored, including a memory that the model reworded but did not merge. There is no undo, and the profile keeps only its last 5 versions. Copy `~/.omms/data/user-profiles.db` first.

A finished review stays for 30 minutes, or until the web app restarts or you switch the memory space. A space switch also stops a running cleanup. **Back** discards it and shows the selection again. Your memories do not change before **Apply Changes**.

### Checked memories

When a cleanup finishes, OMMS remembers each memory that the model looked at and did not merge or remove. These memories are "checked". **Clean All**, **Low Freq** and **Same Category** skip them, so the next run sends only new and changed memories to the model.

- A memory is marked when its batch succeeds. A batch that fails, times out or returns no valid answer marks nothing.
- **Stop** marks nothing. A switch of the memory space during a cleanup also marks nothing, in either space.
- **Back** keeps the marks. The memories of the proposed merges and removals stay unchecked.
- **Apply Changes** also marks the memories of the changes that you did not tick. The model looked at them, and you chose to keep them.
- A mark ends when the description, the steps or the category of the memory changes, or when a merge you applied rewrites it. A new observation that only raises the frequency keeps the mark.
- To check every memory again, use **Select All**.

OMMS stores each mark as a hash in `user-profiles.db` of the active memory space. A mark holds no memory text, and it does not change the profile version or the history. Each memory space keeps its own marks.

When every batch fails, the window shows the error with **Retry** and **Back**. **Retry** runs the same selection again. If the error says "Profile changed", the profile was saved after you opened the page. Reload the page, then try again.

A call to an external API must finish in 60 seconds. A call through an OpenCode session model has a limit of 300 seconds. A reasoning model can take longer: on one profile, a batch of 100 took 95 seconds with reasoning and 17 seconds without. If the error says "The model did not answer in time", do one of these:

1. Turn reasoning off, if your provider supports it: `"memoryExtraParams": { "thinking": { "type": "disabled" } }`. This setting applies to every external API call, including memory capture.
2. Choose a faster model in **Settings**.

See [TDR-051](../tdr/051-ai-cleanup-timeout-on-large-selections.md).

Profile learning can save while the cleanup runs. Apply then puts your ticked changes into the newer profile. It skips a change when learning changed or removed one of its memories, and says how many changes it skipped.

The model merges memories only inside one batch. Two duplicates in different batches both stay. Run AI Cleanup again after Apply to find them.

**Undo last automatic cleanup** shows beside **History** while OMMS has an automatic cleanup from the last 30 days that you have not undone. See [Using memory: Automatic cleanup](../start/using-memory.md#automatic-cleanup).

1. Select the button. A window shows when the cleanup ran, how many groups of memories it merged and how many it removed.
2. Select **Undo cleanup** to put the original memories back. Select **Cancel** to change nothing.
3. A message says how many changes were restored and how many were not found. A change is not found when learning changed or removed the merged memory after the run.

Undo keeps the other memories that OMMS learned or updated after the cleanup. It replaces each merged memory with its originals, so an update that learning made to a merged memory after the cleanup is lost. Undo does not undo **Apply Changes** in the AI Cleanup window.

## Settings page

Open `http://127.0.0.1:4747/settings`, select **Settings**, or select the sidebar cogwheel. Its arrow opens the section list. Below the search box is a row of section chips. Select a chip to show only that section. The address names the section, for example `/settings#settings-section-log`, so a reload or a bookmark opens it. Plain `/settings` opens **Memory basics**. The browser Back button returns to the section that you saw before. The sidebar Settings tree, the search results and the links on other pages open the matching chip.

- **External API.** Configure and test your endpoint and key.
- **Models.** Choose live capture and profile-learning models.
- **Embedding.** Change and test the embedder, then re-embed stored memories.
- **Keys and access.** Manage API tokens and the browser password.
- **Capture diagnostics.** Inspect outcomes, retries and debug traces.
- **Health.** Check OMMS components.
- **Claude Code folder.** Configure the host's data folder.
- **Profiles.** Choose or merge profile identities. The card, its chip and its sidebar entry appear with more than one active profile.
- **Skill learning.** Record agent turns, remove private text and secrets, and delete recorded turns.
- **Web app.** Control the login item and check versions.
- **Log.** Read metadata logs.

[Settings page](web-ui-settings.md) explains these controls. The moved memory operations appear only on Memory. Their existing API paths under `/api/settings` stay valid.

## Opening the page through a terminal proxy

Some terminals send local addresses through their own proxy. For example, Orca opens links as `*.orca.localhost` addresses, not the `http://127.0.0.1:4747` address OMMS prints. Both reach the same server. If the proxied address does not load or asks for a token, open the printed `127.0.0.1` address.

## Network access

Keep `webServerHost` on `127.0.0.1` unless you mean to open the web app to other computers. Loopback means your own computer only.

A web app on a non-loopback host, such as `0.0.0.0`, starts only when one of these exists:

- an API token that has not expired;
- a browser password (HTTP Basic Auth).

Otherwise it refuses to start. The error tells you to create an API token on the Settings page, set a browser password, or bind to `127.0.0.1`.

To use the page from another computer, set a browser password. The page reads the local token from the app shell. OMMS puts that token in the page only for a browser on this computer, or after the browser password check. With API tokens only, the page opens on another computer, but its API calls get `401`. Scripts with an API token still work.

### API tokens

Create API tokens on the Settings page, in the **Keys and access** card. See [Settings page: API tokens](web-ui-settings.md#api-tokens).

- Each token has a name and an expiry: 7, 30, or 90 days, or never.
- The page shows the value once. OMMS keeps only a SHA-256 hash in `~/.omms/api-tokens.json` (mode `0600`).
- A script sends the token as `Authorization: Bearer <token>` or in the `X-Omms-Token` header. The old `X-Opencode-Mem-Token` header still works.
- An expired or revoked token gets `401`.
- Only a caller on this computer with the local token file (`~/.omms/.auth-token`) can create, list, or revoke tokens.

API tokens replace `webServerApiToken`. At the first start after the upgrade, OMMS imports that config value once as the token `from config file`, with no expiry. From then on, OMMS does not read the key. See [Upgrading: API tokens](../start/upgrading.md#api-tokens-replace-webserverapitoken).

The hosts, the Claude Code and Antigravity hooks, the page, and the `om-memory-system web` commands use the local token file. They need no API token.

## HTTP Basic Auth

On a network address, anyone on the network can reach the web app. Add a password with HTTP Basic Auth.

To set it on the Settings page, open **Keys and access**, then **Browser password**. The page saves the password to a private key file and writes the config keys for you. See [Settings page: Browser password](web-ui-settings.md#browser-password). Restart the web app to use a new password.

You can also set it in the global config:

```jsonc
{
  "webServerHost": "0.0.0.0", // optional: reach the web app from your network
  "webServerAuthPassword": "pick-a-strong-one",
  "webServerAuthUsername": "admin", // optional, defaults to your user name
}
```

| Field                   | Default                    | Effect                                                                  |
| ----------------------- | -------------------------- | ----------------------------------------------------------------------- |
| `webServerAuthPassword` | empty                      | When set, every request needs the user name and password. Empty is off. |
| `webServerAuthUsername` | your operating system user | The user name the browser asks for.                                     |

`webServerAuthPassword` accepts the same formats as `memoryApiKey`:

- a literal value, which is fine on a personal computer;
- `env://SOME_VARIABLE`, read from the environment when OMMS starts;
- `file:///path/to/secret`, read from a file. Use `chmod 600`; OMMS warns when others can read the file.

The browser asks for the user name and password once, and forgets them when you close all its windows.

- OMMS compares the password in constant time.
- The "unauthorised" reply is never cached.
- With Basic Auth on, other tools on your network can use the API after they sign in.

Some Settings actions are refused on a network address without Basic Auth: turning on capture traces and saving a pasted API key.

## Re-embedding

Change the embedder on the Settings page, in the **Embedding** card. See [Settings page: Embedding](web-ui-settings.md#embedding). OMMS re-embeds a store file when its vector size or its stored model name differs from the configured embedder. A store file from an older version with no stored model name is re-embedded only when its size differs.

A re-embed migrates each memory store file safely:

1. OMMS makes every new embedding first.
2. It writes them into a temporary file and checks the row count.
3. Only then does it replace the original file.

A failed migration leaves the original file unchanged.

## Memory tagging

The **Memory Tagging Migration** dialog opens when at least half of your memories have no tags, as in a store that pre-dates tags. A few untagged memories among tagged ones do not open it. **Start Migration** sends each untagged memory to your memory model (Settings > **External API**) and asks it for tags. Each memory is one call to that API, so the run can use paid credit. The dialog says this before you start.

If the run tags every memory, the dialog says so and closes. If any memory fails, the dialog stays open and shows the reason in red:

- **No credit:** the model's account is empty (for example a `402 Insufficient Balance` reply). The run stops at the first such reply. Top up the account, or choose another model, then select **Try again**.
- **API key not accepted:** the model rejected the key (`401` or `403`). The run stops at once. Fix the key in Settings > **External API**, then select **Try again**.
- **Other failures:** the dialog shows how many memories failed and the model's reply. The rest of the run continues.

The dialog shows the model's reply with the API key removed. If you close the dialog, it stays closed until more untagged memories appear.
