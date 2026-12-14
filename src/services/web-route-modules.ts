import { routeChat, type RouteResult } from "./chat/chat-routes.js";
import { linkedSettingsFrom } from "./linked-search.js";
import { routeMemorisations } from "./memorisation-routes.js";
import { routeMemoryHosts } from "./memory-host-routes.js";
import { routeModelReasoning } from "./model-reasoning-routes.js";
import { routeOpenRouter } from "./openrouter-routes.js";
import { routeProfileCleanup } from "./profile-cleanup-routes.js";
import { routeSettings, type SettingsRouteContext } from "./settings-routes.js";
import type { SkillRouteContext } from "./skill-routes.js";
import { routeSpaceTransfers } from "./space-transfer-routes.js";
import { routeSpaces } from "./space-routes.js";
import { routeUserPreferences } from "./user-preferences-routes.js";
import { DEFAULT_JSON_BODY_CAP_BYTES, readCappedJsonObject } from "./web-server/route-policy.js";

/** A route result; `response` overrides the JSON envelope (the export download). */
export type RouteModuleResult = RouteResult & { response?: Response };

/**
 * Route modules that live outside web-server.ts, which sits at its size
 * ceiling. Each returns undefined for paths it does not own. The request body
 * is read once, and only by a route that needs it.
 */
export async function routeModules(
  path: string,
  method: string,
  url: URL,
  req: Request,
  ctx: SkillRouteContext & {
    /** The live config module from the route host; this file never imports it. */
    configModule: typeof import("../config.js");
    remoteAddress?: string;
    hasActiveImportJob?: () => Promise<boolean> | boolean;
    settings?: Omit<SettingsRouteContext, "cwd" | "configModule">;
  }
): Promise<RouteModuleResult | undefined> {
  const { configModule } = ctx;
  const config = configModule.CONFIG;
  let body: Promise<any> | undefined;
  const readBody = () =>
    (body ??= readCappedJsonObject(req, DEFAULT_JSON_BODY_CAP_BYTES, { allowEmptyObject: true }));

  if (ctx.settings) {
    const settings = await routeSettings(path, method, url, req, readBody, {
      cwd: ctx.cwd,
      remoteAddress: ctx.remoteAddress,
      configModule,
      ...ctx.settings,
    });
    if (settings !== undefined) return settings;
  }

  const cleanup = await routeProfileCleanup(path, method, url, readBody, configModule);
  if (cleanup !== undefined) return { status: 200, body: cleanup };

  const hosts = await routeMemoryHosts(path, method, url, readBody, config);
  if (hosts !== undefined) return hosts;

  const openRouter = await routeOpenRouter(path, method, url, readBody, ctx);
  if (openRouter !== undefined) return openRouter;

  const reasoning = await routeModelReasoning(path, method, readBody, ctx);
  if (reasoning !== undefined) return reasoning;

  if (path === "/api/skills" || path.startsWith("/api/skills/")) {
    const { routeSkills } = await import("./skill-routes.js");
    return routeSkills(path, method, url, readBody, ctx);
  }

  const transfers = await routeSpaceTransfers(path, method, req, ctx.cwd, configModule);
  if (transfers !== undefined) return transfers;

  const spaces = await routeSpaces(path, method, readBody, ctx.cwd, configModule, {
    remoteAddress: ctx.remoteAddress,
    hasActiveImportJob: ctx.hasActiveImportJob,
  });
  if (spaces !== undefined) return spaces;

  const userPreferences = await routeUserPreferences(path, method, readBody, ctx.cwd, configModule);
  if (userPreferences !== undefined) return userPreferences;

  const memorisations = await routeMemorisations(
    path,
    method,
    url,
    {
      linked: linkedSettingsFrom(config),
      rerank: config.memorisationRerank === true,
      search: config,
    },
    readBody
  );
  if (memorisations !== undefined) return memorisations;

  return routeChat(path, method, readBody, config);
}
