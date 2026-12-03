import { Loader } from "lucide-react";
import { Button } from "$lib/components/ui/button";
import { useSettingsText } from "$lib/i18n/settings";
import { bulkReasonText, type BulkRefusal, type BulkRow } from "$lib/skills-bulk-archive";
import { fill } from "$lib/skills-model";
import { cn } from "$lib/utils";
import { Callout } from "./Callout";
import { DisabledHint } from "./DisabledHint";

/** A wait line that screen readers announce. */
export function BulkWait({ text }: { text: string }) {
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader className="size-4 animate-spin" aria-hidden="true" />
      {text}
    </p>
  );
}

/** Skills with the folder each one moves to. A long list scrolls and takes the keyboard. */
export function BulkSkillRows({
  rows,
  label,
  scroll = true,
}: {
  rows: BulkRow[];
  label: string;
  /** A list inside another scrolling area passes false. */
  scroll?: boolean;
}) {
  return (
    <ul
      aria-label={label}
      tabIndex={scroll ? 0 : undefined}
      className={cn(
        "space-y-1.5 rounded-md text-xs focus-visible:outline-2 focus-visible:outline-ring",
        scroll && "max-h-56 overflow-y-auto"
      )}
    >
      {rows.map((row) => (
        <li key={row.path} className="min-w-0">
          <bdi className="text-sm font-medium">{row.name}</bdi>
          <span className="block break-all font-mono text-muted-foreground" dir="ltr">
            <bdi>{row.target}</bdi>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Skills the preview cannot move, each with its reason in words, and the locked count. */
export function BulkSkipped({ locked, refused }: { locked: number; refused: BulkRefusal[] }) {
  const s = useSettingsText();
  if (locked === 0 && refused.length === 0) return null;
  return (
    <div className="space-y-2">
      {locked > 0 ? (
        <Callout tone="info">
          <p>
            {fill(
              s(
                locked === 1
                  ? "{count} locked skill is skipped."
                  : "{count} locked skills are skipped."
              ),
              {
                count: locked,
              }
            )}
          </p>
        </Callout>
      ) : null}
      {refused.length > 0 ? (
        <Callout tone="warning">
          <p>{s("These skills cannot be archived.")}</p>
          <ul className="list-disc space-y-1 ps-4 text-xs">
            {refused.map((item) => (
              <li key={item.path}>
                <bdi className="font-medium">{item.name}</bdi>
                {": "}
                {bulkReasonText(item.code, item.message, s)}
              </li>
            ))}
          </ul>
        </Callout>
      ) : null}
    </div>
  );
}

/**
 * The confirm button. A disabled one says why in a tooltip and in text for screen
 * readers, as the single skill dialogs do.
 */
export function BulkConfirmButton({
  label,
  hint,
  hintId,
  busy,
  onClick,
}: {
  label: string;
  hint: string;
  hintId: string;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <DisabledHint hint={hint} id={hintId}>
      <Button
        type="button"
        disabled={Boolean(hint) || busy}
        aria-describedby={hint ? hintId : undefined}
        onClick={onClick}
      >
        {label}
      </Button>
    </DisabledHint>
  );
}
