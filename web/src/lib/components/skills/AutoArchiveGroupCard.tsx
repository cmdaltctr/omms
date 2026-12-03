import { useId } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "$lib/components/ui/button";
import { Input } from "$lib/components/ui/input";
import { useSettingsText } from "$lib/i18n/settings";
import {
  bulkReasonText,
  groupNameProblem,
  retargetGroup,
  type BulkRow,
} from "$lib/skills-bulk-archive";
import { fill } from "$lib/skills-model";
import { cn } from "$lib/utils";
import { BulkSkillRows } from "./BulkArchiveParts";
import { DisabledHint } from "./DisabledHint";

/** One group of the Auto archive preview: its name field, its skills and a Remove button. */
export function AutoArchiveGroupCard({
  label,
  name,
  skills,
  disabled,
  busyHint,
  onRename,
  onRemove,
}: {
  /** The name the preview gave the group; it names the controls and stays fixed while typing. */
  label: string;
  name: string;
  skills: BulkRow[];
  disabled: boolean;
  /** Why the controls are off while a request runs; empty when they are on. */
  busyHint: string;
  onRename: (name: string) => void;
  onRemove: () => void;
}) {
  const s = useSettingsText();
  const problemId = useId();
  const inputHintId = useId();
  const removeHintId = useId();
  const problem = groupNameProblem(name);
  // A name the server would refuse keeps the old targets; the reason shows instead.
  const rows = skills.map((row) =>
    problem ? row : { ...row, target: retargetGroup(row.target, name) }
  );
  return (
    <li className="space-y-2 rounded-lg border border-border bg-muted p-3">
      <div className="flex flex-wrap items-center gap-2">
        <DisabledHint hint={busyHint} id={inputHintId} className="flex w-full min-w-0 sm:w-60">
          <Input
            value={name}
            dir="ltr"
            disabled={disabled}
            aria-label={fill(s("Name of group {name}"), { name: label })}
            aria-invalid={problem ? true : undefined}
            aria-describedby={
              [busyHint ? inputHintId : "", problem ? problemId : ""].filter(Boolean).join(" ") ||
              undefined
            }
            className={cn("w-full min-w-0 font-mono", !busyHint && "sm:w-60")}
            onChange={(event) => onRename(event.target.value)}
          />
        </DisabledHint>
        <span className="text-xs text-muted-foreground">
          {fill(s(skills.length === 1 ? "{count} skill" : "{count} skills"), {
            count: skills.length,
          })}
        </span>
        <DisabledHint hint={busyHint} id={removeHintId} className="ms-auto inline-flex">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={busyHint ? undefined : "ms-auto"}
            disabled={disabled}
            aria-label={fill(s("Remove group {name}"), { name: label })}
            aria-describedby={busyHint ? removeHintId : undefined}
            onClick={onRemove}
          >
            <Trash2 aria-hidden="true" />
            {s("Remove")}
          </Button>
        </DisabledHint>
      </div>
      {problem ? (
        <p id={problemId} className="text-xs text-destructive-label">
          {bulkReasonText(problem, "", s)}
        </p>
      ) : null}
      <BulkSkillRows
        rows={rows}
        scroll={false}
        label={fill(s("Skills in group {name}"), { name: label })}
      />
    </li>
  );
}
