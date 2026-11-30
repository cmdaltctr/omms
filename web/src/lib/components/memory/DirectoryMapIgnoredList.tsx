import { useMemo } from "react";
import { PagedList, usePagedList, type SortOption } from "$lib/components/paged-list";
import { Button } from "$lib/components/ui/button";
import { useSettingsText } from "$lib/i18n/settings";

type IgnoredSort = "path";

const IGNORED_SORTS: readonly SortOption<IgnoredSort, string>[] = [
  {
    value: "path",
    label: "Folder",
    first: "asc",
    compare: (a, b) => a.localeCompare(b),
  },
];

type Props = {
  ignored?: string[];
  restoreDisabled: boolean;
  onRestore: (directory: string) => void;
};

/** The Ignored directories disclosure, paged five folders to a page. */
export function DirectoryMapIgnoredList({ ignored, restoreDisabled, onRestore }: Props) {
  const s = useSettingsText();
  const items = useMemo(() => ignored ?? [], [ignored]);
  const { view, pageItems } = usePagedList({
    storageKey: "omms-list-ignored-dirs",
    items,
    sorts: IGNORED_SORTS,
  });

  return (
    <details className="min-w-0 rounded-lg border border-border p-3">
      <summary className="cursor-pointer rounded font-medium focus-visible:outline-2 focus-visible:outline-ring">
        <h3 className="inline text-subsection-title font-semibold">{s("Ignored directories")}</h3> ·{" "}
        {items.length}
        <span className="mt-1 block text-xs font-normal text-muted-foreground">
          {s("Ignored directories stay unimported and leave the unresolved counts.")}
        </span>
      </summary>
      <div className="mt-3">
        {!items.length ? (
          <p className="text-sm text-muted-foreground">{s("none")}</p>
        ) : (
          <PagedList view={view} totalLabel={`${view.total} ${s("Directories")}`}>
            <ul className="space-y-1 text-sm">
              {pageItems.map((directory) => (
                <li key={directory} className="flex min-w-0 items-start gap-2">
                  <code dir="ltr" className="min-w-0 flex-1 break-all">
                    {directory}
                  </code>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    className="shrink-0"
                    aria-label={`${s("Restore")} ${directory}`}
                    disabled={restoreDisabled}
                    onClick={() => onRestore(directory)}
                  >
                    {s("Restore")}
                  </Button>
                </li>
              ))}
            </ul>
          </PagedList>
        )}
      </div>
    </details>
  );
}
