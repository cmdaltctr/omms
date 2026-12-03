import { Check, Circle, X } from "lucide-react";
import { useSettingsText } from "$lib/i18n/settings";
import type { WorkflowPreviewData } from "$lib/skills-api";

const CONTRACT_PARTS = [
  ["Frontmatter and triggers", "frontmatterAndTriggers"],
  ["Ordered workflow steps", "orderedSteps"],
  ["Verify-and-retry loop", "verifyAndRetryLoop"],
  ["Explicit stop gates", "stopGates"],
] as const;

/**
 * The four parts of the loop skill contract. With no current preview (`parts` is null) each
 * part shows as not checked yet, never as passed. Each state has its own icon and visible text.
 */
export function LoopContractChecklist({
  parts,
}: {
  parts: WorkflowPreviewData["contract"]["parts"] | null;
}) {
  const s = useSettingsText();
  return (
    <ul className="grid grid-cols-1 gap-1.5 text-xs sm:grid-cols-2">
      {CONTRACT_PARTS.map(([key, part]) => {
        const ok = parts ? parts[part] : null;
        const Icon = ok === null ? Circle : ok ? Check : X;
        const tone =
          ok === null
            ? "text-muted-foreground"
            : ok
              ? "text-status-success"
              : "text-destructive-label";
        return (
          <li key={key} className="flex items-center gap-1.5">
            <Icon className={`size-3.5 shrink-0 ${tone}`} aria-hidden="true" />
            <span>{s(key)}</span>
            <span className={`ms-auto shrink-0 ${tone}`}>
              {ok === null ? s("Not checked yet") : s(ok ? "Passed" : "Failed")}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
