import { Archive, Lock, Trash2 } from "lucide-react";
import { Button } from "$lib/components/ui/button";
import { Tooltip } from "$lib/components/ui/tooltip";
import { formatDateOnly } from "$lib/format";
import { useSettingsText } from "$lib/i18n/settings";
import { folderDisplay, type FolderRow, type SkillRow } from "$lib/skills-api";
import { fill, subfolderOf } from "$lib/skills-model";
import { SkillInfo } from "./SkillInfo";
import { folderOf } from "./SkillList";
import { SkillLockToggle } from "./SkillLockToggle";

/** An unused skill row: the ranked row plus whether Archive all and Auto archive skip it. */
export type UnusedSkillRowData = SkillRow & { locked: boolean };

/**
 * One row of the Unused list: name with its "i" button and lock mark, folder,
 * the subfolder that holds the skill when there is one, and last use, then
 * Lock, Archive and Delete. A locked skill keeps its own Archive and Delete,
 * which ask first as before.
 */
export function UnusedSkillRow({
  skill,
  folders,
  onOpen,
  onArchive,
  onDelete,
  onLockChanged,
}: {
  skill: UnusedSkillRowData;
  folders: FolderRow[];
  onOpen: (skill: SkillRow) => void;
  onArchive: (skill: SkillRow) => void;
  onDelete: (skill: SkillRow) => void;
  onLockChanged: () => void;
}) {
  const s = useSettingsText();
  const folderPath = folderOf(skill, folders);
  const matchedFolder = folders.find((f) => f.path === folderPath);
  const display = matchedFolder ? folderDisplay(matchedFolder) : folderPath;
  const subfolder = folderPath && skill.path ? subfolderOf(skill.path, folderPath) : null;
  const lockedText = s("Locked: Archive all and Auto archive skip this skill.");
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="link"
            className="h-auto max-w-full justify-start whitespace-normal break-words p-0 text-start text-sm font-semibold text-foreground"
            onClick={() => onOpen(skill)}
          >
            <bdi>{skill.name}</bdi>
          </Button>
          <SkillInfo skill={skill} folders={folders} />
          {skill.locked ? (
            <Tooltip content={lockedText}>
              <span
                tabIndex={0}
                className="inline-flex rounded-full text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                <Lock className="size-3.5" aria-hidden="true" />
                <span className="sr-only">{lockedText}</span>
              </span>
            </Tooltip>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">
          {display ? (
            <>
              <bdi dir="ltr" className="font-mono">
                {display}
              </bdi>
              {" · "}
              {subfolder ? (
                <>
                  <bdi dir="ltr" className="font-mono">
                    {subfolder}
                  </bdi>
                  {" · "}
                </>
              ) : null}
            </>
          ) : null}
          {skill.lastUsedAt
            ? fill(s("Last use {date}"), { date: formatDateOnly(skill.lastUsedAt) })
            : s("Never used")}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {skill.path ? (
          <SkillLockToggle
            name={skill.name}
            path={skill.path}
            locked={skill.locked}
            onChanged={onLockChanged}
          />
        ) : null}
        <Button type="button" variant="outline" size="sm" onClick={() => onArchive(skill)}>
          <Archive aria-hidden="true" />
          {s("Archive")}
        </Button>
        <Tooltip content={s("Delete")}>
          <Button
            type="button"
            variant="destructive"
            size="icon-sm"
            aria-label={fill(s("Delete {name}"), { name: skill.name })}
            onClick={() => onDelete(skill)}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </Tooltip>
      </div>
    </li>
  );
}
