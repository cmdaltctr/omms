import { InfoPopover } from "$lib/components/ui/info-popover";
import { useSettingsText } from "$lib/i18n/settings";
import { folderDisplay, type FolderRow, type SkillRow } from "$lib/skills-api";
import { fill } from "$lib/skills-model";
import { folderOf } from "./SkillList";

type Skill = Pick<SkillRow, "name" | "path" | "description">;

/** The skill's own folder, shown from its watched folder as `~/...` when the server gave one. */
export function skillFolderDisplay(skill: Skill, folders: readonly FolderRow[]): string {
  if (!skill.path) return "";
  const own = skill.path.replace(/[\\/][^\\/]*$/, "");
  const home = folders.find((folder) => folder.path === folderOf(skill, folders));
  return home ? folderDisplay(home) + own.slice(home.path.length) : own;
}

/** Name, folder and front matter description. The server already removed `<private>` text. */
export function SkillInfoPanel({
  skill,
  folders,
}: {
  skill: Skill;
  folders: readonly FolderRow[];
}) {
  const s = useSettingsText();
  const folder = skillFolderDisplay(skill, folders);
  const description = skill.description.trim();
  return (
    <div className="space-y-1.5">
      <p className="break-words text-sm font-semibold text-foreground">
        <bdi>{skill.name}</bdi>
      </p>
      {folder ? (
        <p className="break-all font-mono text-muted-foreground">
          <bdi dir="ltr">{folder}</bdi>
        </p>
      ) : null}
      {description ? (
        <p dir="auto" className="max-h-60 overflow-y-auto whitespace-pre-line break-words">
          {description}
        </p>
      ) : (
        <p className="text-muted-foreground">{s("This skill has no description.")}</p>
      )}
    </div>
  );
}

/** The "i" button beside a skill name. The panel opens in place; no request per click. */
export function SkillInfo({
  skill,
  folders,
  className,
}: {
  skill: Skill;
  folders: readonly FolderRow[];
  className?: string;
}) {
  const s = useSettingsText();
  return (
    <InfoPopover label={fill(s("About {name}"), { name: skill.name })} className={className}>
      <SkillInfoPanel skill={skill} folders={folders} />
    </InfoPopover>
  );
}
