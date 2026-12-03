/**
 * Hash-to-section lookup shared by the Settings and Skills pages (ADR-058).
 * Returns the section whose id matches the URL hash, or `fallback` when it is
 * in `sections`, otherwise the first visible section.
 */
export function selectedSection<T extends string>(
  path: string,
  sections: readonly { id: T }[],
  fallback?: T
): T {
  const hash = path.includes("#") ? path.slice(path.indexOf("#") + 1) : "";
  const matched = sections.find((section) => section.id === hash);
  if (matched) return matched.id;
  if (fallback !== undefined && sections.some((section) => section.id === fallback)) {
    return fallback;
  }
  return sections[0]!.id;
}
