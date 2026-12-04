export const MEMORY_MODES = [
  "search",
  "add",
  "memorise",
  "memorize",
  "recall",
  "list",
  "profile",
  "forget",
  "space",
  "help",
] as const;

const MEMORISE_MODES: readonly string[] = ["memorise", "memorize"];
const LAUNCHER_TIMEOUT_MS = 60_000;

const DESCRIPTION = [
  "Search and save OMMS project memory: earlier fixes, decisions and conventions. Use this tool instead of running `om-memory-system memory` through run_command; it runs the same command.",
  'mode "search" (query, limit, scope): search before you debug, when the user refers to earlier work, and before a decision about conventions.',
  'If a project search finds nothing, retry with other keywords, then scope "all-projects".',
  'mode "add" (content, type, tags): save one short memory after a decision, a bug fix or a stated preference. Never store secrets.',
  'mode "memorise" (content, or topic, done, doing, next; tags): save an exact memorisation with a short ms- ID, for example a session snapshot. It never reads session history. "memorize" is the same mode.',
  'mode "recall" (query, tags, limit): fetch memorisations only. Pass an ms- ID for the exact text, or text for ranked matches with a confidence score. Pass tags (the labels) to keep only memorisations that carry all of them; tags with no query lists the newest ones. When the user quotes an ms- ID or asks what was planned or memorised ("what were we going to do with X"), use recall, not search.',
  'mode "list" (limit, scope), "profile" (content saves a personal preference), "forget" (id; only when the user asks), "help".',
  'mode "space" (action, name, to, since, until, project, in): memory spaces keep separate stores. Actions: list, status, create, use (make a space active for every host), archive, unarchive, preview and copy (to a target space, optional since, until dates and project tag), link and unlink (in names the linking space). Moving, deleting, exporting and importing are not offered here; use the web app or the CLI.',
].join(" ");

export const MEMORY_TOOL_DEFINITION = {
  name: "memory",
  description: DESCRIPTION,
  inputSchema: {
    type: "object",
    properties: {
      mode: {
        type: "string",
        enum: [...MEMORY_MODES],
        description: 'Which operation to run. Default "search".',
      },
      query: {
        type: "string",
        description: "Keywords to search for (search), or an ms- ID or text (recall).",
      },
      content: {
        type: "string",
        description:
          "Memory text (add), exact memorisation text (memorise) or preference text (profile).",
      },
      type: {
        type: "string",
        description:
          "decision, bug-fix, feature, refactor, configuration, analysis, discussion or other (add).",
      },
      tags: { type: "string", description: "Comma-separated tags (add, memorise, recall)." },
      topic: { type: "string", description: "Snapshot topic (memorise)." },
      done: { type: "string", description: "Snapshot: what is done (memorise)." },
      doing: { type: "string", description: "Snapshot: what is in progress (memorise)." },
      next: { type: "string", description: "Snapshot: what comes next (memorise)." },
      id: { type: "string", description: "Memory id (forget)." },
      action: {
        type: "string",
        description:
          "list, status, create, use, archive, unarchive, preview, copy, link or unlink (space). Default list.",
      },
      name: {
        type: "string",
        description:
          "Space name or id: the space acted on, the transfer source or the link target (space).",
      },
      to: { type: "string", description: "Target space of the transfer (space: preview, copy)." },
      since: {
        type: "string",
        description: "ISO 8601 inclusive lower bound on the creation time (space: preview, copy).",
      },
      until: {
        type: "string",
        description: "ISO 8601 inclusive upper bound on the creation time (space: preview, copy).",
      },
      project: {
        type: "string",
        description:
          "Only memories with this project tag, as a preview's groups show it (space: preview, copy).",
      },
      in: {
        type: "string",
        description:
          "Space that owns the link; the active space when omitted (space: link, unlink).",
      },
      limit: { type: "number", description: "Most results to return (search, list)." },
      scope: {
        type: "string",
        enum: ["project", "all-projects"],
        description: "Where to search (search, list).",
      },
      directory: {
        type: "string",
        description: "Project workspace directory. Defaults to the active workspace root.",
      },
    },
  },
} as const;

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Build the `memory <mode> ...` CLI invocation, or return the refusal error string. */
export function buildMemoryCliInvocation(
  input: Record<string, unknown>,
  sessionId?: string
): { args: string[]; timeoutMs: number } | { error: string } {
  const safeInput = input && typeof input === "object" ? input : {};
  const mode = text(safeInput.mode) || "search";
  if (!(MEMORY_MODES as readonly string[]).includes(mode)) {
    return { error: `Unknown mode "${mode}". Use one of: ${MEMORY_MODES.join(", ")}.` };
  }

  const args = ["memory", mode];
  const flag = (name: string, value: string): void => {
    if (!value) return;
    // Literal values starting with "--" must use `--flag=value` for memory-command, while space-command requires two tokens.
    if (args[0] !== "space" && value.startsWith("--")) args.push(`--${name}=${value}`);
    else args.push(`--${name}`, value);
  };

  if (mode === "search" || mode === "recall") {
    const query = text(safeInput.query);
    const labels = mode === "recall" ? text(safeInput.tags) : "";
    if (!query && !labels) {
      return {
        error: mode === "recall" ? "recall needs a query or tags." : "search needs a query.",
      };
    }
    flag("query", query);
    flag("tags", labels);
  }

  if (MEMORISE_MODES.includes(mode)) {
    // Preserve exact indentation and newlines for verbatim memorisation text, rejecting blank input.
    if (typeof safeInput.content === "string" && safeInput.content.trim().length > 0) {
      flag("content", safeInput.content);
    }
    for (const name of ["topic", "done", "doing", "next", "tags"]) {
      flag(name, text(safeInput[name]));
    }
    flag("session-id", text(sessionId));
  }

  if (mode === "add" || mode === "profile") {
    const content = text(safeInput.content);
    if (!content && mode === "add") return { error: "add needs content." };
    flag("content", content);
  }

  if (mode === "add") {
    flag("type", text(safeInput.type));
    flag("tags", text(safeInput.tags));
  }

  if (mode === "forget") {
    const id = text(safeInput.id);
    if (!id) return { error: "forget needs an id." };
    flag("id", id);
  }

  if (mode === "space") {
    const to = text(safeInput.to);
    const since = text(safeInput.since);
    const until = text(safeInput.until);
    const project = text(safeInput.project);
    const owner = text(safeInput.in);
    if (to || since || until || project || owner) {
      // Transfer flags exist only on the top-level `space` command.
      args.length = 0;
      args.push("space");
      const action = text(safeInput.action) || "list";
      args.push(action);
      const name = text(safeInput.name);
      if (name) args.push(name);
      flag("to", to);
      flag("since", since);
      flag("until", until);
      flag("project", project);
      flag("in", owner);
    } else {
      flag("action", text(safeInput.action));
      flag("name", text(safeInput.name));
    }
  }

  if (mode === "search" || mode === "recall" || mode === "list") {
    const limit = Number(safeInput.limit);
    if (Number.isInteger(limit) && limit > 0) flag("limit", String(limit));
    const scope = text(safeInput.scope);
    if (scope === "project" || scope === "all-projects") flag("scope", scope);
  }

  return { args, timeoutMs: LAUNCHER_TIMEOUT_MS };
}
