import type { SkillOperationArgs, SkillOperationResult } from "../core/skill-operations.js";
import type { RouteResult } from "./chat/chat-routes.js";

/**
 * Archive, restore and delete HTTP routes under `/api/skills/` (ADR-057).
 * Every route delegates to `runSkillOperation` so the web page, CLI and agent
 * tool share one code path and identical refusal codes.
 */

type Body = Record<string, unknown>;

export interface ArchiveRouteHelpers {
  run: (mode: string, args: SkillOperationArgs) => Promise<SkillOperationResult>;
  fromOperation: (result: SkillOperationResult) => RouteResult;
  fail: (code: string, error: string, extra?: Body) => RouteResult;
  text: (value: unknown) => string | undefined;
}

export async function routeSkillArchive(
  path: string,
  method: string,
  url: URL,
  readBody: () => Promise<Body>,
  helpers: ArchiveRouteHelpers
): Promise<RouteResult | undefined> {
  const { run, fromOperation, fail, text } = helpers;

  if (method === "GET") {
    if (path === "/api/skills/archive") {
      return fromOperation(await run("archived", {}));
    }
    if (path === "/api/skills/archive/preview") {
      const skillPath = text(url.searchParams.get("path"));
      const id = text(url.searchParams.get("id"));
      const action = text(url.searchParams.get("action"));
      if (!skillPath && !id) {
        return fail("invalid-args", "Give path or id");
      }
      if (id || action === "delete") {
        return fromOperation(await run("delete", { skill: skillPath, id }));
      }
      return fromOperation(await run("archive", { skill: skillPath }));
    }
    return undefined;
  }

  if (method !== "POST") return undefined;

  if (path === "/api/skills/archive") {
    const body = await readBody();
    const skillPath = text(body.path);
    if (!skillPath) return fail("invalid-args", "Give path");
    return fromOperation(await run("archive", { skill: skillPath, confirm: true }));
  }

  if (path === "/api/skills/restore") {
    const body = await readBody();
    const id = text(body.id);
    if (!id) return fail("invalid-args", "Give id");
    return fromOperation(await run("restore", { id }));
  }

  if (path === "/api/skills/delete-skill") {
    const body = await readBody();
    const skillPath = text(body.path);
    const id = text(body.id);
    if (!skillPath && !id) return fail("invalid-args", "Give path or id");
    const confirm = typeof body.confirm === "string" ? body.confirm : "";
    if (!confirm) {
      return fail("confirm-mismatch", "Give confirm equal to the exact skill name.");
    }
    return fromOperation(await run("delete", { skill: skillPath, id, confirm }));
  }

  return undefined;
}
