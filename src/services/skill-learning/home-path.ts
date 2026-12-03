/**
 * Turns a path under `home` into `~` or `~/...`, leaving sibling folders
 * (such as `/Users/sam2`) and outside paths unchanged. Pure so tests never
 * depend on the real home folder.
 */
export function homeRelative(path: string, home: string): string {
  if (!home) return path;
  const normHome = home.replace(/[\\/]+$/, "");
  if (!normHome) return path;
  const normPath = path.replace(/[\\/]+$/, "");
  if (normPath === normHome) return "~";
  if (path.startsWith(normHome)) {
    const next = path[normHome.length];
    if (next === "/" || next === "\\") {
      return `~/${path.slice(normHome.length + 1).replaceAll("\\", "/")}`;
    }
  }
  return path;
}
