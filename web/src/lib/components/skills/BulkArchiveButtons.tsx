import { useId } from "react";
import { Archive, FolderTree } from "lucide-react";
import { Button } from "$lib/components/ui/button";
import { InfoPopover } from "$lib/components/ui/info-popover";
import { useI18n } from "$lib/i18n";
import { useSettingsText } from "$lib/i18n/settings";
import { DisabledHint } from "./DisabledHint";

export type BulkKind = "archive-all" | "auto-archive";

/**
 * The Archive all and Auto archive buttons of the Unused list, each with an "i" panel
 * like the AI Cleanup button on the Memory page. Both are off, with the reason, when
 * every skill shown is locked.
 */
export function BulkArchiveButtons({
  skills,
  onBulk,
}: {
  skills: readonly { locked: boolean }[];
  onBulk: (kind: BulkKind) => void;
}) {
  const s = useSettingsText();
  const { t } = useI18n();
  const hintId = useId();
  const hint = skills.every((skill) => skill.locked)
    ? s("Every skill shown is locked. Unlock one to use this button.")
    : "";
  const buttons = [
    { kind: "archive-all", label: "Archive all", Icon: Archive, help: "help-archive-all" },
    { kind: "auto-archive", label: "Auto archive", Icon: FolderTree, help: "help-auto-archive" },
  ] as const;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {buttons.map(({ kind, label, Icon, help }) => (
        <span key={kind} className="inline-flex items-center gap-0.5">
          <DisabledHint hint={hint} id={`${hintId}-${kind}`}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={Boolean(hint)}
              aria-describedby={hint ? `${hintId}-${kind}` : undefined}
              onClick={() => onBulk(kind)}
            >
              <Icon aria-hidden="true" />
              {s(label)}
            </Button>
          </DisabledHint>
          <InfoPopover label={`${t("label-more-info")} (${s(label)})`}>{t(help)}</InfoPopover>
        </span>
      ))}
    </div>
  );
}
