import type { SkillOperationArgs, SkillOperationResult } from "../core/skill-operations.js";
import type { RouteResult } from "./chat/chat-routes.js";

/**
 * Workflow-to-loop-skill HTTP routes under `/api/skills/workflows` (ADR-061, ADR-062).
 * Every route delegates to `runSkillOperation` so Web UI, CLI and agent tools
 * share one code path and identical refusal codes.
 */

type Body = Record<string, unknown>;

export interface WorkflowRouteHelpers {
  run: (mode: string, args: SkillOperationArgs) => Promise<SkillOperationResult>;
  fromOperation: (result: SkillOperationResult) => RouteResult;
  text: (value: unknown) => string | undefined;
}

function optionalNumber(value: unknown): number | string | undefined {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim()) return value.trim();
  return undefined;
}

function promoteArgs(body: Body, text: (value: unknown) => string | undefined, dryRun: boolean) {
  return {
    workflow: text(body.workflow),
    name: text(body.name),
    folder: text(body.folder),
    maxRetries: optionalNumber(body.maxRetries),
    minFrequency: optionalNumber(body.minFrequency),
    useModel: dryRun ? false : body.useModel === true,
    includeUnvalidated: body.includeUnvalidated === true,
    dryRun,
  } satisfies SkillOperationArgs;
}

export async function routeSkillWorkflows(
  path: string,
  method: string,
  url: URL,
  readBody: () => Promise<Body>,
  helpers: WorkflowRouteHelpers
): Promise<RouteResult | undefined> {
  const { run, fromOperation, text } = helpers;

  if (method === "GET" && path === "/api/skills/workflows") {
    const includeIneligible = url.searchParams.get("includeIneligible") === "true";
    const minFrequency = text(url.searchParams.get("minFrequency"));
    return fromOperation(
      await run("workflows", {
        includeIneligible,
        ...(minFrequency ? { minFrequency } : {}),
      })
    );
  }

  if (method !== "POST") return undefined;

  if (path === "/api/skills/workflows/preview") {
    return fromOperation(await run("promote-workflow", promoteArgs(await readBody(), text, true)));
  }

  if (path === "/api/skills/workflows/promote") {
    return fromOperation(await run("promote-workflow", promoteArgs(await readBody(), text, false)));
  }

  return undefined;
}
