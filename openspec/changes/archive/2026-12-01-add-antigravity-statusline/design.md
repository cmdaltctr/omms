# Design

## Context

See `proposal.md` for motivation and scope.

Current codebase constraints that shape this design:

- `src/services/status-glyphs.ts` is the single source of truth for footer labels (`ommsStatusLabel`, `STATUS_GLYPHS`), enforced by `tests/status-glyph-parity.test.ts`.
- `/api/health` (`src/services/health-body.ts`) is an unauthenticated route (except when Basic Auth wraps the whole server, returning `401`) and returns `{ success: true, status: "ok", authEnabled, instance, claudeCapture }`. Both Claude Code and Antigravity share external-API capture readiness (`claudeCapture === "needs-setup"`).
- `src/core/host-setup.ts` already defines `HostSetup.fileChecks?(deps): SetupFileCheck[]`, used by OpenCode's `cli.json` check (`src/adapters/opencode/setup.ts`). However, `src/cli/setup-command.ts` currently hardcodes the `"add"` plan line to `Will add "om-memory-system" to ${file.path}` and only prints post-install notes for `"missing"` and `"broken"` states.
- `agy` invokes `statusLine.command` via `sh -c` (Unix) or `cmd /c` (Windows) whenever agent state changes, throttled to once per 300 ms, with a 5-second timeout and automatic session disable after 30 consecutive failures. A leading `~` is expanded by `agy`, whereas `~` after `node ` is not expanded on Windows.
- Layer boundary tests (`tests/module-boundaries.test.ts`, `tests/modularity-ratchets.test.ts`, `tests/file-size-ceiling.test.ts`) prohibit importing `CONFIG` in `src/core/` or `src/services/`, cross-adapter imports, and files over 500 lines.

## Goals / Non-Goals

**Goals:**

- Provide a fast, crash-proof `om-memory-system antigravity-statusline` command that prints one ANSI-coloured OMMS status line matching the shared glyph table and always exits `0`.
- Keep per-invocation latency low enough for `agy`'s 300 ms throttle and 5-second timeout by bounding `/api/health` to 1,000 ms and caching npm update checks on disk.
- Wire `statusLine` (`stack_with_default: true`) safely into an existing `~/.gemini/antigravity-cli/settings.json` during `setup` without ever overwriting custom scripts, breaking symlinks, or creating/repairing the file.
- Surface status-line state in `doctor` with actionable fixes, including a one-line snippet for custom `statusLine` users.

**Non-Goals:**

- Adding live `recalling` / `capturing` spinner states (requires persistent polling or streaming state from hooks; health + capture readiness + update badge matches Claude Code's parity first).
- Modifying the Antigravity App or IDE UI (only `agy` CLI supports `statusLine`).
- Automatically patching a user's existing custom `statusLine` shell script.

## Decisions

### 1. Command invocation path: `~/.omms/bin/omms-launch.mjs` with quoted absolute path

- **Choice:** `setup` writes `"command": "node \"<home>/.omms/bin/omms-launch.mjs\" antigravity-statusline"` (using `join(home, ".omms", "bin", "omms-launch.mjs")`).
- **Why:**
  - Works even when `om-memory-system` is not installed globally on `PATH` (for example after `npx om-memory-system@latest setup`), because `handOffOrRegister` writes `~/.omms/runtime.json` and copies the launcher to `~/.omms/bin/omms-launch.mjs`.
  - Runs without `--at-least-own-version`, so it picks the newest local copy immediately without risking a slow `npx` download inside `agy`'s 5-second status-line timeout.
  - Quoting the resolved path works on macOS, Linux (`sh -c`), and Windows (`cmd /c`), including home directories with spaces.
- **Alternatives considered:**
  - `om-memory-system antigravity-statusline`: fails when OMMS is not on `PATH`.
  - `node ~/.gemini/config/plugins/omms/bin/omms-launch.mjs`: breaks if the plugin folder moves or is uninstalled, and unquoted `~` fails on Windows `cmd /c`.
  - Standalone zero-dependency script in `bin/`: duplicates config parsing and glyph tables; `omms-launch.mjs` + lazy-loaded CLI subcommand avoids duplication while staying well under 150 ms.

### 2. Dedicated module `src/adapters/antigravity/statusline.ts` with pure core + lazy config loader

- **Choice:** Put pure formatting, health probing, and cache evaluation in `src/adapters/antigravity/statusline.ts` with dependency injection (`fetch`, `now`, `readCache`, `writeCache`, `env`, `loadConfig`), and a thin CLI entry in `src/cli/index.ts` that redirects `console.log`/`process.stdout.write` to `stderr`, calls the runner, writes the single status line to the original `stdout`, and calls `process.exit(0)`.
- **Why:**
  - Mirrors `src/adapters/antigravity/hook-command.ts` and `src/adapters/claude-code/status.ts` so first-run `"Created config template"` notices never corrupt stdout and keep-alive sockets never delay exit.
  - Imports `ommsStatusLabel` directly from `src/services/status-glyphs.ts`, guaranteeing glyph parity without another twin file.
  - Keeps `src/adapters/antigravity/` self-contained with zero static imports of heavy modules or other adapters.

### 3. Disk-cached npm update check in `~/.omms/antigravity-statusline-update.json`

- **Choice:** Store `{ latest: string | null, checkedAt: number }` in `~/.omms/antigravity-statusline-update.json` using `writeMarkerFile` (`src/services/host-self-update.ts`, atomic `0600` write). Use a 6-hour TTL when `latest` is a version string, and a 10-minute TTL when `latest` is `null` (offline/error). Fetch npm (`1,500 ms` timeout) in parallel with `/api/health` (`1,000 ms` timeout) only on cache miss or expiry.
- **Why:** `agy` can invoke the status-line command every 300 ms during active turns. Caching prevents rate-limiting npm and avoids repeated 1.5-second stalls when offline, while recovering automatically within 10 minutes once connectivity returns.
- **Alternatives considered:**
  - Reading `~/.omms/antigravity-plugin-update.json`: that file only records _started_ reinstalls, not the latest npm version when up to date or offline.
  - Asking the web app for `latest`: fails when the web app is off and adds coupling to the web server.

### 4. Extending `SetupFileCheck` with `planLine` and `"custom"` state

- **Choice:** Add `"custom"` to `SetupFileCheck["state"]` and an optional `planLine?: string` field on `SetupFileCheck` (`src/core/host-setup.ts`). Update `src/cli/setup-command.ts` to use `file.planLine ?? ...` when `state === "add"` and print notes for any state other than `"present"` or `"add"`. In `src/cli/doctor-rows.ts`, `"custom"` renders as a `warn` row with the inclusion snippet (exit code stays `0`).
- **Why:** Avoids hardcoding OpenCode wording in `setup-command.ts` and cleanly distinguishes "user chose their own `statusLine`" from "file is broken or missing" while keeping `setup` idempotent (`pending()` only checks `state === "add"`).
- **Safe-write helper:** Reuse the exact `jsonc-parser` (`parse`, `modify`, `applyEdits`) + symlink-preserving atomic write pattern from `src/adapters/opencode/setup.ts` (either via a tiny shared helper in `src/services/` if both adapters call it, or cleanly in `src/adapters/antigravity/setup.ts`). Putting the small `writeAtomicPreservingSymlink` + JSONC indent helper in a shared service avoids duplicating subtle symlink/mode logic across two adapters.

### 5. Detection rule for existing `statusLine` in `settings.json`

- **Choice:**
  - `settings.json` missing -> `"missing"` (do not create; fix tells user to start `agy` once and re-run `setup`, or run `/statusline`).
  - Invalid JSONC or root not a plain object, or `statusLine` present and not a plain object -> `"broken"` (leave untouched).
  - `statusLine === undefined` -> `"add"` (merge `{ type: "command", command, stack_with_default: true }`).
  - `statusLine` is a plain object whose `command` string matches `/\bantigravity-statusline\b/` -> `"present"` (preserves user overrides like `enabled: false`, `padding`, or `stack_with_default: false`).
  - `statusLine` is a plain object with any other `command` (or empty/missing `command`) -> `"custom"` (leave untouched; print one-line snippet to call `node "<launcher>" antigravity-statusline`).

## Risks / Trade-offs

- **Launcher missing before first `setup`/CLI run:** If a user manually pastes the snippet before `~/.omms/bin/omms-launch.mjs` exists, `node` exits non-zero. → Mitigation: `setup` runs through `runCli` which always writes `~/.omms/bin/omms-launch.mjs` via `handOffOrRegister`; manual docs also mention `om-memory-system antigravity-statusline` when installed globally.
- **Process startup overhead (~80–150 ms) every 300 ms:** Node startup + local HTTP check runs on agent state changes. → Mitigation: `agy` already throttles to >= 300 ms, the command imports no heavy modules (no DB, no embeddings), `/api/health` is local loopback (~2 ms), and npm is cached on disk.
- **Non-loopback web app behind Basic Auth:** `/api/health` returns `401` without credentials, so `capture off` cannot be distinguished from `connected` in that setup. → Mitigation: Matches Claude Code's existing `hooks/omms.jsx` behaviour (`401` -> `connected`) and avoids reading or sending credentials from a status line.
- **Single global `statusLine` slot in `agy`:** Cannot compose automatically with a user's existing custom script. → Mitigation: Never overwrite an existing `statusLine`; surface the exact one-line snippet in `setup`, `doctor`, and `docs/hosts/antigravity-adapter.md`.
