export const ROUTES = {
  home: "/",
  project: "/project-memories",
  profile: "/user-profile",
  preferences: "/user-preferences",
  settings: "/settings",
  memory: "/memory",
  memorisation: "/memorisation",
  chat: "/chat",
  skills: "/skills",
  spaces: "/spaces",
  spacesArchive: "/spaces/archive",
} as const;

export type AppView =
  | "project"
  | "profile"
  | "preferences"
  | "settings"
  | "memory"
  | "memorisation"
  | "chat"
  | "skills"
  | "spaces"
  | "spaces-archive";

/**
 * The Memory page's views after the overview, in sidebar order: every host in `HOSTS`
 * order, then Shared. Root tests import this file, which cannot resolve `$shared`, so the
 * hosts are written out; `memoryPath(host)` fails to compile when a host is missing.
 */
export const MEMORY_VIEWS = ["pi", "opencode", "claude-code", "antigravity", "shared"] as const;
export type MemoryViewId = (typeof MEMORY_VIEWS)[number];

export function memoryPath(view: MemoryViewId): string {
  return `${ROUTES.memory}/${view}`;
}

const isMemoryPath = (path: string) =>
  path === ROUTES.memory || path.startsWith(`${ROUTES.memory}/`);

/** The Memory view named by a path, or null for the overview and for unknown names. */
export function memoryViewFromPath(pathname: string): MemoryViewId | null {
  const name = /^\/memory\/([^/]+)$/.exec(normalizePath(pathname))?.[1];
  return (MEMORY_VIEWS as readonly string[]).includes(name ?? "") ? (name as MemoryViewId) : null;
}

export function normalizePath(pathname: string): string {
  const path = pathname.replace(/\/+$/, "") || "/";
  return path.startsWith("/") ? path : `/${path}`;
}

export function viewFromPath(pathname: string): AppView {
  const path = normalizePath(pathname);
  if (isMemoryPath(path)) return "memory";
  if (path === ROUTES.preferences) return "preferences";
  if (path === ROUTES.settings) return "settings";
  if (path === ROUTES.memorisation) return "memorisation";
  if (path === ROUTES.chat) return "chat";
  if (path === ROUTES.skills) return "skills";
  if (path === ROUTES.spaces) return "spaces";
  if (path === ROUTES.spacesArchive) return "spaces-archive";
  return path === ROUTES.profile ? "profile" : "project";
}

export function pathForView(view: AppView): string {
  if (view === "memory") return ROUTES.memory;
  if (view === "preferences") return ROUTES.preferences;
  if (view === "settings") return ROUTES.settings;
  if (view === "memorisation") return ROUTES.memorisation;
  if (view === "chat") return ROUTES.chat;
  if (view === "skills") return ROUTES.skills;
  if (view === "spaces") return ROUTES.spaces;
  if (view === "spaces-archive") return ROUTES.spacesArchive;
  return view === "profile" ? ROUTES.profile : ROUTES.project;
}

export function isAppPath(pathname: string): boolean {
  const path = normalizePath(pathname);
  return (
    path === ROUTES.home ||
    path === ROUTES.project ||
    path === ROUTES.profile ||
    path === ROUTES.preferences ||
    path === ROUTES.settings ||
    path === ROUTES.memorisation ||
    isMemoryPath(path) ||
    path === ROUTES.chat ||
    path === ROUTES.skills ||
    path === ROUTES.spaces ||
    path === ROUTES.spacesArchive
  );
}

/** Canonical app path — `/` redirects to project memories. */
export function resolveAppPath(pathname: string): string {
  const path = normalizePath(pathname);
  if (path === ROUTES.home) return ROUTES.project;
  // An unknown Memory sub-path opens the overview.
  if (isMemoryPath(path)) return memoryViewFromPath(path) ? path : ROUTES.memory;
  if (isAppPath(path)) return path;
  return ROUTES.project;
}
