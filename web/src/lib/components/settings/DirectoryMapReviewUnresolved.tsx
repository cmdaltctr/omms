import { useMemo, type ReactElement } from "react";
import {
  groupUnresolvedFamilies,
  type SuggestedDirectory,
  type UnresolvedAction,
  type UnresolvedGroup,
} from "$lib/directory-maps";
import { useSettingsText } from "$lib/i18n/settings";
import { Button } from "$lib/components/ui/button";
import { Input } from "$lib/components/ui/input";
import { Select } from "$lib/components/ui/select";
import { Tooltip } from "$lib/components/ui/tooltip";

function BusyTip({ busy, children }: { busy: boolean; children: ReactElement }) {
  const s = useSettingsText();
  if (!busy) return children;
  return (
    <Tooltip content={s("Wait for the current save to finish.")}>
      <span tabIndex={0} className="inline-flex">
        {children}
      </span>
    </Tooltip>
  );
}

type Props = {
  rows: readonly SuggestedDirectory[];
  knownProjects: readonly string[];
  actions: Readonly<Record<string, UnresolvedAction>>;
  busy: boolean;
  onSetDirectories: (directories: readonly string[], action: UnresolvedAction | null) => void;
  onIgnoreRemaining: (directories: readonly string[]) => void;
};

function groupSummary(
  group: UnresolvedGroup,
  actions: Readonly<Record<string, UnresolvedAction>>
): { target: string; allIgnored: boolean; mixed: boolean } {
  const states = group.rows.map((row) => actions[row.directory]);
  const allIgnored = states.every((item) => item?.kind === "ignore");
  const firstTarget = states[0]?.kind === "map" ? states[0].target : "";
  const allSameMap =
    Boolean(firstTarget) &&
    states.every((item) => item?.kind === "map" && item.target === firstTarget);
  const allEmpty = states.every((item) => !item || (item.kind === "map" && !item.target.trim()));
  return {
    target: allSameMap ? firstTarget : "",
    allIgnored,
    mixed: !allIgnored && !allSameMap && !allEmpty,
  };
}

function RowControls({
  label,
  knownProjects,
  target,
  ignored,
  busy,
  onTarget,
  onToggleIgnore,
}: {
  label: string;
  knownProjects: readonly string[];
  target: string;
  ignored: boolean;
  busy: boolean;
  onTarget: (value: string) => void;
  onToggleIgnore: () => void;
}) {
  const s = useSettingsText();
  const knownValue = knownProjects.includes(target) ? target : "";
  return (
    <div className="mt-2 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {knownProjects.length > 0 && (
          <Select
            className="h-8 min-w-0 flex-1"
            aria-label={`${s("Known project")} ${label}`}
            value={ignored ? "" : knownValue}
            disabled={busy}
            onChange={(event) => onTarget(event.target.value)}
          >
            <option value="">{s("Choose a known project")}</option>
            {knownProjects.map((project) => (
              <option key={project} value={project}>
                {project}
              </option>
            ))}
          </Select>
        )}
        <BusyTip busy={busy}>
          <Button
            type="button"
            variant={ignored ? "secondary" : "outline"}
            size="sm"
            aria-label={`${ignored ? s("Marked to ignore") : s("Ignore")} ${label}`}
            aria-pressed={ignored}
            disabled={busy}
            onClick={onToggleIgnore}
          >
            {ignored ? s("Marked to ignore") : s("Ignore")}
          </Button>
        </BusyTip>
      </div>
      <Input
        aria-label={`${label} ${s("Target directory")}`}
        dir="ltr"
        placeholder={s("Or type a target directory")}
        value={ignored ? "" : target}
        disabled={busy}
        onChange={(event) => onTarget(event.target.value)}
      />
    </div>
  );
}

/** Interactive No target section: grouped sibling worktrees, project picker, and Ignore controls. */
export function DirectoryMapReviewUnresolved({
  rows,
  knownProjects,
  actions,
  busy,
  onSetDirectories,
  onIgnoreRemaining,
}: Props) {
  const s = useSettingsText();
  const { groups, noDirectory } = useMemo(() => groupUnresolvedFamilies(rows), [rows]);
  const unassignedDirs = useMemo(() => {
    const out: string[] = [];
    for (const group of groups) {
      for (const row of group.rows) {
        const action = actions[row.directory];
        if (!action || (action.kind === "map" && !action.target.trim())) {
          out.push(row.directory);
        }
      }
    }
    return out;
  }, [groups, actions]);

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-subsection-title font-semibold">{s("No target")}</h3>
        {unassignedDirs.length > 0 && (
          <BusyTip busy={busy}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => onIgnoreRemaining(unassignedDirs)}
            >
              {s("Ignore remaining")} ({unassignedDirs.length})
            </Button>
          </BusyTip>
        )}
      </div>
      <ul className="space-y-3">
        {groups.map((group) => {
          const isFamily = group.prefix !== null && group.rows.length >= 2;
          const dirs = group.rows.map((row) => row.directory);
          if (!isFamily) {
            const row = group.rows[0]!;
            const action = actions[row.directory];
            const ignored = action?.kind === "ignore";
            const target = action?.kind === "map" ? action.target : "";
            return (
              <li key={group.id} className="min-w-0 border-t border-border pt-2 text-sm">
                <code dir="ltr" className="block break-all">
                  {row.directory}
                </code>
                <div className="text-xs text-muted-foreground">
                  {s("Sessions")}: {row.sessions}
                </div>
                <RowControls
                  label={row.directory}
                  knownProjects={knownProjects}
                  target={target}
                  ignored={ignored}
                  busy={busy}
                  onTarget={(value) =>
                    onSetDirectories(dirs, value.trim() ? { kind: "map", target: value } : null)
                  }
                  onToggleIgnore={() => onSetDirectories(dirs, ignored ? null : { kind: "ignore" })}
                />
              </li>
            );
          }

          const state = groupSummary(group, actions);
          const familyLabel = `${group.parent}/${group.prefix}-*`;
          return (
            <li key={group.id} className="min-w-0 border-t border-border pt-2 text-sm">
              <code dir="ltr" className="block break-all font-medium">
                {familyLabel}
              </code>
              <div className="text-xs text-muted-foreground">
                {s("Directories")}: {group.rows.length} · {s("Sessions")}: {group.sessions}
                {state.mixed ? ` · ${s("Mixed choices inside group")}` : ""}
              </div>
              <RowControls
                label={familyLabel}
                knownProjects={knownProjects}
                target={state.target}
                ignored={state.allIgnored}
                busy={busy}
                onTarget={(value) =>
                  onSetDirectories(dirs, value.trim() ? { kind: "map", target: value } : null)
                }
                onToggleIgnore={() =>
                  onSetDirectories(dirs, state.allIgnored ? null : { kind: "ignore" })
                }
              />
              <details className="mt-2">
                <summary className="cursor-pointer text-xs text-muted-foreground">
                  {s("Show individual directories")} ({group.rows.length})
                </summary>
                <ul className="mt-2 space-y-2 border-s border-border ps-3">
                  {group.rows.map((row) => {
                    const action = actions[row.directory];
                    const ignored = action?.kind === "ignore";
                    const target = action?.kind === "map" ? action.target : "";
                    return (
                      <li key={row.directory} className="min-w-0 pt-1 text-xs">
                        <code dir="ltr" className="block break-all">
                          {row.directory}
                        </code>
                        <div className="text-muted-foreground">
                          {s("Sessions")}: {row.sessions}
                        </div>
                        <RowControls
                          label={row.directory}
                          knownProjects={knownProjects}
                          target={target}
                          ignored={ignored}
                          busy={busy}
                          onTarget={(value) =>
                            onSetDirectories(
                              [row.directory],
                              value.trim() ? { kind: "map", target: value } : null
                            )
                          }
                          onToggleIgnore={() =>
                            onSetDirectories([row.directory], ignored ? null : { kind: "ignore" })
                          }
                        />
                      </li>
                    );
                  })}
                </ul>
              </details>
            </li>
          );
        })}
        {noDirectory && (
          <li key="no-directory" className="min-w-0 border-t border-border pt-2 text-sm">
            <div>{s("No directory recorded")}</div>
            <div className="text-xs text-muted-foreground">
              {s("These sessions cannot be mapped.")}
            </div>
            <div className="text-xs text-muted-foreground">
              {s("Sessions")}: {noDirectory.sessions}
            </div>
          </li>
        )}
      </ul>
    </section>
  );
}
