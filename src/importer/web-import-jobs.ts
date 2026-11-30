import { randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";
import { CONFIG } from "../config.js";
import { HOST_INFO, HOSTS, hostChoiceMessage, hostLabel, isMemoryHost } from "../shared/hosts.js";
import {
  importNeedsModel,
  parseHistoryImportArgs,
  webImportTokens,
  type ImportHost,
  type WebImportOptions,
} from "./import-args.js";
import { importBlockedReason, importReadiness, type ImportReadiness } from "./import-readiness.js";
import {
  resolveImportSelection,
  validateImportSelection,
  type ImportSelection,
} from "./import-sessions.js";
import { importSourceKey } from "./import-sources.js";
import {
  formatHistoryImportReport,
  historyImportFailed,
  runHistoryImport,
  summarizeHistoryImportReport,
  type HistoryImportRun,
} from "./run-import.js";
import { importSkillTurnsOn, skillTurnsOnly } from "./import-turn-outputs.js";
import { safeHealthError } from "./settings-health.js";
import { startImportGroup, type GroupImportJob, type GroupImportDeps } from "./web-import-group.js";

type JobState = "running" | "cancelling" | "cancelled" | "done" | "failed";
type Job = {
  id: string;
  host: ImportHost;
  dryRun: boolean;
  state: JobState;
  /** Sessions in the resolved selection. */
  sessions: number;
  processed: number;
  total: number;
  report?: string;
  summary?: ReturnType<typeof summarizeHistoryImportReport>;
  error?: string;
};
export type WebImportRequest = {
  host: ImportHost;
  source: unknown;
  selection: ImportSelection;
  options: WebImportOptions;
  modelChoice?: string;
};
type Runner = typeof runHistoryImport;

export type GroupImportRequest = {
  hosts: Omit<WebImportRequest, "options">[];
  options: WebImportOptions;
};

/** A refused job; `status` is the HTTP status the page receives. */
export class ImportJobError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
    this.name = "ImportJobError";
  }
}

// Selection replaces --session and --max-sessions; the source comes as a token.
const fields = new Set([
  "dryRun",
  "force",
  "skipMemories",
  "skipProfile",
  "skipSkills",
  "scope",
  "project",
  "since",
  "until",
  "profileBatch",
  "pathMaps",
]);

export function validateWebImportRequest(value: unknown): WebImportRequest | GroupImportRequest {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid import request");
  const input = value as Record<string, unknown>;
  if ("hosts" in input) {
    if (Object.keys(input).some((key) => key !== "hosts" && key !== "options"))
      throw new Error("Grouped imports accept hosts and shared options only");
    if (
      !Array.isArray(input.hosts) ||
      input.hosts.length === 0 ||
      input.hosts.length > HOSTS.length
    )
      throw new Error("Choose one or more distinct hosts");
    const hosts = input.hosts.map((child: unknown) => {
      if (
        !child ||
        typeof child !== "object" ||
        Array.isArray(child) ||
        Object.keys(child).some(
          (key) => !["host", "source", "selection", "modelChoice"].includes(key)
        )
      )
        throw new Error("Invalid host import options; use shared options");
      return validateWebImportRequest({ ...child, options: input.options }) as WebImportRequest;
    });
    if (new Set(hosts.map((child) => child.host)).size !== hosts.length)
      throw new Error("Choose distinct hosts");
    hosts.sort((a, b) => HOSTS.indexOf(a.host) - HOSTS.indexOf(b.host));
    return {
      hosts: hosts.map(({ options: _options, ...child }) => child),
      options: hosts[0]!.options,
    };
  }
  if (!isMemoryHost(input.host)) throw new Error(hostChoiceMessage());
  if (!input.options || typeof input.options !== "object" || Array.isArray(input.options))
    throw new Error("Invalid import options");
  const options = input.options as Record<string, unknown>;
  for (const [key, option] of Object.entries(options)) {
    if (!fields.has(key)) throw new Error(`Unknown import option: ${key}`);
    if (["dryRun", "force", "skipMemories", "skipProfile", "skipSkills"].includes(key)) {
      if (typeof option !== "boolean") throw new Error(`Invalid ${key}`);
    } else if (key === "pathMaps") {
      if (
        !Array.isArray(option) ||
        !option.every(
          (map: unknown) =>
            map &&
            typeof map === "object" &&
            typeof (map as { from?: unknown }).from === "string" &&
            typeof (map as { to?: unknown }).to === "string"
        )
      )
        throw new Error("Invalid directory maps");
    } else if (key === "profileBatch") {
      if (!Number.isSafeInteger(option) || (option as number) < 1)
        throw new Error(`Invalid ${key}`);
    } else if (key === "since" || key === "until") {
      if (typeof option !== "string" && typeof option !== "number")
        throw new Error(`Invalid ${key}`);
    } else if (typeof option !== "string") {
      throw new Error(`Invalid ${key}`);
    } else if (key === "project" && !isAbsolute(option)) {
      throw new Error("The project must be an absolute path");
    }
  }
  // Skill turns count as a target only while skillLearning is on.
  if (
    options.skipMemories === true &&
    options.skipProfile === true &&
    (options.skipSkills === true || !CONFIG.skillLearning)
  )
    throw new Error("Choose Project memories or User profile");
  if (
    input.modelChoice !== undefined &&
    (typeof input.modelChoice !== "string" ||
      (input.modelChoice !== "external" && !/^[^/]+\/.+$/.test(input.modelChoice)))
  )
    throw new Error("Choose a signed-in provider/model or the external API");
  // A host with no session model (Claude Code): its imports always use the external API.
  const sessionModel = HOST_INFO[input.host].sessionModel;
  if (!sessionModel && input.modelChoice !== undefined && input.modelChoice !== "external")
    throw new Error(`${hostLabel(input.host)} imports use the external API`);
  const modelChoice = !sessionModel ? "external" : (input.modelChoice as string | undefined);
  return {
    host: input.host,
    source: input.source,
    selection: validateImportSelection(input.selection),
    options: options as WebImportOptions,
    modelChoice,
  };
}

export interface ImportJobDeps extends GroupImportDeps {
  runner?: Runner;
  resolveSelection?: typeof resolveImportSelection;
  readiness?: () => Promise<ImportReadiness>;
}

/** One in-memory slot per web server, shared by previews and imports. */
export class SettingsImportJobs {
  private job?: Job | GroupImportJob;
  private readonly deps: ImportJobDeps;
  private controller?: AbortController;
  private starting = false;
  private readonly runner: Runner;
  private readonly resolveSelection: typeof resolveImportSelection;
  private readonly readiness: () => Promise<ImportReadiness>;

  constructor(deps: ImportJobDeps = {}) {
    this.deps = deps;
    this.runner = deps.runner ?? runHistoryImport;
    this.resolveSelection = deps.resolveSelection ?? resolveImportSelection;
    this.readiness = deps.readiness ?? (() => importReadiness());
  }

  current(): Job | GroupImportJob | null {
    return this.job ? structuredClone(this.job) : null;
  }

  private busy(): boolean {
    return this.starting || this.job?.state === "running" || this.job?.state === "cancelling";
  }

  async start(request: unknown, directory: string): Promise<Job | GroupImportJob> {
    if (this.busy()) throw new ImportJobError("An import is already running", 409);
    this.starting = true;
    try {
      return await this.begin(request, directory);
    } finally {
      this.starting = false;
    }
  }

  private async begin(request: unknown, directory: string): Promise<Job | GroupImportJob> {
    let input: WebImportRequest | GroupImportRequest;
    try {
      input = validateWebImportRequest(request);
    } catch (error) {
      throw new ImportJobError((error as Error).message);
    }
    if ("hosts" in input) {
      const previous = this.job;
      try {
        return await startImportGroup(
          input,
          directory,
          {
            ...this.deps,
            runner: this.runner,
            resolveSelection: this.resolveSelection,
            readiness: this.readiness,
          },
          (job, controller) => {
            this.job = job;
            this.controller = controller;
          }
        );
      } catch (error) {
        this.job = previous;
        this.controller = undefined;
        throw error;
      }
    }
    const options = { ...input.options };
    if (input.modelChoice && input.modelChoice !== "external") options.model = input.modelChoice;
    const args = parseHistoryImportArgs(webImportTokens(options, input.host), {
      host: input.host,
      surface: "web",
    });
    if (args.errors.length) throw new ImportJobError(args.errors.join("; "));
    const needsModel = importNeedsModel(args);
    const blocked = importBlockedReason(await this.readiness(), {
      host: input.host,
      needsModel,
      ...(input.modelChoice ? { modelChoice: input.modelChoice } : {}),
    });
    if (blocked) throw new ImportJobError(blocked);

    const controller = new AbortController();
    let selection;
    try {
      selection = await this.resolveSelection(input.source, input.selection, {
        host: input.host,
        scope: args.scope,
        ...(args.project ? { project: args.project } : {}),
        pathMaps: args.pathMaps,
        cwd: directory,
        signal: controller.signal,
        outputs: importSkillTurnsOn(args)
          ? { memories: false, profile: false }
          : { memories: !args.skipMemories, profile: !args.skipProfile },
        ...(args.force ? { force: true } : {}),
        ...(skillTurnsOnly(args, !args.skipProfile) ? { skillTurnsOnly: true } : {}),
      });
    } catch (error) {
      const status = (error as { status?: number }).status ?? 400;
      throw new ImportJobError((error as Error).message, status);
    }
    args.source = selection.identity.realPath;

    const job: Job = {
      id: randomUUID(),
      host: input.host,
      dryRun: args.dryRun,
      state: "running",
      sessions: selection.keys.length,
      processed: 0,
      total: 0,
    };
    this.job = job;
    this.controller = controller;
    void Promise.resolve().then(async () => {
      try {
        let models: HistoryImportRun["models"] = {};
        if (needsModel) {
          if (input.modelChoice === "external") {
            const { selectImportModel } = await import("./model-selection.js");
            const selected = selectImportModel({});
            models = { capture: selected.capture, profile: selected.profile };
          } else {
            const [providerID = "", ...id] = input.modelChoice!.split("/");
            const { getOpencodeHostModels } = await import("./backfill-controls.js");
            const opencode = getOpencodeHostModels();
            if (!opencode || !(await opencode.confirmProviderConnected(providerID)))
              throw new Error("OpenCode provider is not connected");
            models = await opencode.createImportModels(
              { providerID, modelID: id.join("/") },
              directory
            );
          }
          const { memoryClient } = await import("../services/client.js");
          await memoryClient.warmup();
        }
        const report = await this.runner(input.host, args, {
          cwd: directory,
          models,
          signal: controller.signal,
          track: { surface: "web" },
          selection: {
            keys: selection.keys,
            cutoff: selection.cutoff,
            ...(selection.identity.kind === "opencode-db"
              ? { snapshotKey: importSourceKey(selection.identity) }
              : {}),
          },
          onProgress: (processed, total) => {
            job.processed = processed;
            job.total = total;
          },
        });
        job.summary = summarizeHistoryImportReport(report);
        job.report = safeHealthError(
          formatHistoryImportReport(input.host, report, input.modelChoice),
          [CONFIG.memoryApiKey]
        );
        if (controller.signal.aborted) {
          job.state = "cancelled";
        } else if (historyImportFailed(report) || report.profile?.error) {
          job.state = "failed";
          job.error = safeHealthError(
            report.profile?.error
              ? "Profile learning failed. Completed memory work is saved."
              : "Some memory units failed. Completed work is saved.",
            [CONFIG.memoryApiKey, CONFIG.embeddingApiKey]
          );
        } else {
          job.state = "done";
        }
      } catch (error) {
        job.error = safeHealthError(error, [CONFIG.memoryApiKey, CONFIG.embeddingApiKey]);
        job.state = controller.signal.aborted ? "cancelled" : "failed";
      } finally {
        // A preview keeps the OpenCode copy for the import that follows; an import is the end.
        if (!args.dryRun && selection.identity.kind === "opencode-db") {
          const { opencodeSnapshots } = await import("./opencode-snapshot.js");
          opencodeSnapshots.discard(importSourceKey(selection.identity));
        }
      }
    });
    return { ...job };
  }

  cancel(): Job | GroupImportJob {
    if (!this.job || !this.controller || this.job.state !== "running")
      throw new Error("No running import");
    this.controller.abort();
    this.job.state = "cancelling";
    return structuredClone(this.job);
  }
}
