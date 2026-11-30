import { useMemo } from "react";
import { groupSavedMaps } from "$lib/directory-maps";
import type { PathMap } from "$lib/external-api-settings";
import { useSettingsText } from "$lib/i18n/settings";
import { PagedList, usePagedList, type SortOption } from "$lib/components/paged-list";
import { Button } from "$lib/components/ui/button";

type SavedGroup = { target: string; maps: PathMap[] };
type SavedSort = "maps" | "target";

const SAVED_SORTS: readonly SortOption<SavedSort, SavedGroup>[] = [
  {
    value: "maps",
    label: "Maps",
    first: "desc",
    compare: (a, b) => a.maps.length - b.maps.length || a.target.localeCompare(b.target),
  },
  {
    value: "target",
    label: "Target directory",
    first: "asc",
    compare: (a, b) => a.target.localeCompare(b.target),
  },
];

type Props = {
  saved?: PathMap[];
  removed: ReadonlySet<string>;
  busy: boolean;
  saveDisabled: boolean;
  onToggleRemove: (from: string) => void;
  onSaveRemovals: () => void;
};

export function DirectoryMapAiFallbackToggle({
  enabled,
  disabled,
  onChange,
}: {
  enabled: boolean;
  disabled: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const s = useSettingsText();
  return (
    <label className="flex items-start gap-2 rounded-lg border border-border p-3 text-sm">
      <input
        type="checkbox"
        className="mt-0.5 shrink-0"
        checked={enabled}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        <span className="font-medium">{s("AI fallback for unmatched folders")}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {s(
            "When enabled, Smart resolve asks your external memory model about folders that local rules cannot match, sending folder paths and git remotes only."
          )}
        </span>
      </span>
    </label>
  );
}

/** Saved directory maps grouped by target folder, paged five groups to a page. */
export function DirectoryMapSavedList({
  saved,
  removed,
  busy,
  saveDisabled,
  onToggleRemove,
  onSaveRemovals,
}: Props) {
  const s = useSettingsText();
  const groups = useMemo(() => groupSavedMaps(saved ?? []), [saved]);
  const { view, pageItems } = usePagedList({
    storageKey: "omms-list-saved-maps",
    items: groups,
    sorts: SAVED_SORTS,
  });

  return (
    <details className="min-w-0 rounded-lg border border-border p-3">
      <summary className="cursor-pointer rounded font-medium focus-visible:outline-2 focus-visible:outline-ring">
        <h3 className="inline text-subsection-title font-semibold">{s("Saved maps")}</h3> ·{" "}
        {saved?.length ?? 0}
        <span className="mt-1 block text-xs font-normal text-muted-foreground">
          {s("Saved maps apply to every host.")}
        </span>
      </summary>
      <div className="mt-3 space-y-2">
        <p className="text-xs text-muted-foreground">
          {s(
            "Keep a map after its sessions import. Every import checks the map before it skips a session, so removing a map makes its sessions unresolved again on the next run."
          )}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={saveDisabled}
          onClick={onSaveRemovals}
        >
          {s("Save removals")}
        </Button>
        {!groups.length ? (
          <p className="text-sm text-muted-foreground">{s("none")}</p>
        ) : (
          <PagedList view={view} totalLabel={`${view.total} ${s("Target groups")}`}>
            <div className="space-y-2">
              {pageItems.map((group) => (
                <details key={group.target} className="min-w-0 border-t border-border pt-2">
                  <summary className="cursor-pointer rounded text-sm focus-visible:outline-2 focus-visible:outline-ring">
                    <code dir="ltr" className="break-all">
                      {group.target}
                    </code>{" "}
                    · {group.maps.length}
                  </summary>
                  <ul className="mt-2 space-y-1 text-sm">
                    {group.maps.map((map) => (
                      <li key={map.from} className="flex min-w-0 items-start gap-2">
                        <code
                          dir="ltr"
                          className={`min-w-0 flex-1 break-all ${removed.has(map.from) ? "line-through" : ""}`}
                        >
                          {map.from}
                        </code>
                        <button
                          type="button"
                          className="shrink-0 rounded border border-border px-2 py-0.5 text-xs"
                          aria-label={`${removed.has(map.from) ? s("Keep") : s("Remove")} ${map.from}`}
                          disabled={busy}
                          onClick={() => onToggleRemove(map.from)}
                        >
                          {removed.has(map.from) ? s("Keep") : s("Remove")}
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </div>
          </PagedList>
        )}
      </div>
    </details>
  );
}
