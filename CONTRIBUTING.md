# Contributing to OMMS

Thank you for helping. OMMS is a memory plugin for OpenCode, the Pi coding
agent, Claude Code and Antigravity. Bug reports, fixes, documentation, and new features are all welcome.

## Before you start

- **Bugs:** search the [issues](https://github.com/cmdaltctr/omms/issues)
  first. If none matches, open one with your OS, agent and version, OMMS
  version, what you did, and what happened. Logs help; remove anything private
  first.
- **Features and larger changes:** open an issue to describe the problem
  before you write code. The maintainer plans behaviour changes as an OpenSpec
  change (a proposal, a design, and a task list), so agreeing on the plan
  first saves rework.
- **Security problems:** do not open a public issue. Report them through
  [GitHub private vulnerability reporting](https://github.com/cmdaltctr/omms/security/advisories/new).

## Set up

You need [Bun](https://bun.sh) and Node.js 24. The published package supports
Node.js 22.14 or later.

```bash
git clone https://github.com/cmdaltctr/omms.git
cd omms
bun install --frozen-lockfile
(cd web && bun install --frozen-lockfile)
bun run build
```

The first test run downloads a small embedding model from Hugging Face, so it
needs internet access once.

## Make a change

1. Create a branch from `main`. Never commit to `main` directly.
2. Keep the change focused on one thing.
3. If you change a feature for one host (OpenCode, Pi, Claude Code or Antigravity),
   change it for the other hosts too. All hosts must offer the same
   capabilities. A difference that must stay needs a row with its reason in
   [Host differences](docs/start/using-memory.md#host-differences).
4. Add or update tests. Every bug fix needs a test that fails without the fix.
5. Update the matching guide in `docs/` when user-visible behaviour changes.
   Keep `README.md` short; detail belongs in `docs/`.

Read [docs/development/shared-core.md](docs/development/shared-core.md) before you move code between
`src/core/`, `src/services/`, and the host adapters. Tests enforce those
boundaries. Shared code reads host facts from the host registry
(`src/shared/hosts.ts`) and never compares host names. Ratchet tests stop new
`CONFIG` imports, storage-engine imports and SQL outside the storage folder.

## Check your work

| Command                                                        | When                                                                                                                       |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `bun run check`                                                | Often. Format check, lint, and typecheck; about 11 seconds.                                                                |
| `bash scripts/run-tests-isolated.sh tests/<name>.test.ts`      | While you work on one area. Run `bun run build` first if it needs `dist/`. Plain `bun test` refuses to run.                |
| `bash scripts/run-tests-isolated.sh web/tests/<name>.spec.tsx` | While you work on a web page spec.                                                                                         |
| `bash scripts/test-claude-mod.sh`                              | After you change a `hooks/*.jsx` or `hooks/*.js` module file. Needs the `claude` command. `ci:local` does not run it.      |
| `node scripts/validate-antigravity-plugin.mjs`                 | After you change `.antigravity-plugin/` or `hooks.json`. Needs the `agy` command and skips without it. `ci:local` runs it. |
| `bun run ci:local`                                             | Before you open or update a pull request. This is the required gate.                                                       |
| `bun run check:package`                                        | After `bun run build`, when you change `package.json` or entry points.                                                     |

Plain `bun test` refuses to run and points to the runner. The runner gives each
run an empty home folder, so tests never touch your real `~/.omms` store, and it
runs each file in its own process.

Git hooks run automatically: the pre-commit hook typechecks and formats staged
files, and the pre-push hook runs `bun run check`. Run `bun run format` to fix
formatting by hand.

## Code style

- TypeScript in strict mode, ES modules, `.js` extensions in relative imports.
- Prettier formats code and Markdown; ESLint allows no warnings.
- Match the naming and comment style of the code around your change.
- Never write raw model replies, prompts, or secrets to the log. Log sizes,
  identifiers, and codes. Prompts and replies may go only to the opt-in capture
  trace (`captureTrace`), after `<private>` and secret redaction. The first
  exception is the capture retry queue: it holds cleaned failed turns until they
  are retried or `captureRetryRetentionHours` passes (see ADR-012). The second
  is `skills.db`: it holds full turns only while the user turns on
  `skillLearning`, and never inside a project folder (see ADR-036). The memory
  chat reads skill counts and scrubbed summaries from it, never turn text, and
  only while `skillLearning` is on (see ADR-038).

## Commit messages and pull requests

Use [Conventional Commits](https://www.conventionalcommits.org). Releases and
the changelog are generated from them:

| Prefix                                         | Effect on the next release |
| ---------------------------------------------- | -------------------------- |
| `feat:`                                        | Minor version              |
| `fix:`, `deps:`                                | Patch version              |
| `feat!:` or `BREAKING CHANGE:`                 | Major version              |
| `docs:`, `refactor:`, `test:`, `ci:`, `chore:` | No release                 |

Open the pull request against `main`. Describe what changed and why, and how
you tested it. GitHub runs the Quality workflow on every pull request, and a
Windows PR check that gates nothing (read its result before you merge);
CodeRabbit also reviews it. Reply to each review comment, fix it or explain
why not, and resolve the thread. [docs/development/ci.md](docs/development/ci.md) explains every
check and the release process.

## Using an AI coding agent

[AGENTS.md](AGENTS.md) holds the rules that coding agents follow in this
repository: architecture, commands, tests, host parity, and the OpenSpec
workflow. If you use an agent, point it at that file.

## Licence

OMMS is released under the [MIT License](LICENSE.md). By contributing, you
agree that your contribution is released under the same licence.
