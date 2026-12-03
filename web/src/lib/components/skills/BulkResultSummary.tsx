import { useSettingsText } from "$lib/i18n/settings";
import { bulkReasonText, summariseResults, type BulkResult } from "$lib/skills-bulk-archive";
import { fill } from "$lib/skills-model";
import { Callout } from "./Callout";

/**
 * What a confirmed bulk archive did: how many moved, which skills stayed and why,
 * and each moved skill with its group. Auto archive passes `showGroups`.
 */
export function BulkResultSummary({
  results,
  showGroups = false,
}: {
  results: BulkResult[];
  showGroups?: boolean;
}) {
  const s = useSettingsText();
  const { moved, refused } = summariseResults(results);
  return (
    <div className="space-y-3 text-sm">
      <p role="status" className="font-medium">
        {fill(
          s(
            results.length === 1
              ? "Archived {moved} of {total} skill."
              : "Archived {moved} of {total} skills."
          ),
          { moved: moved.length, total: results.length }
        )}
      </p>
      {refused.length > 0 ? (
        <Callout tone="warning">
          <p>{s("These skills stayed in place.")}</p>
          <ul className="list-disc space-y-1 ps-4 text-xs">
            {refused.map((item) => (
              <li key={item.path ?? item.name}>
                <bdi className="font-medium">{item.name}</bdi>
                {": "}
                {bulkReasonText(item.code, item.message ?? "", s)}
              </li>
            ))}
          </ul>
        </Callout>
      ) : null}
      {moved.length > 0 ? (
        <ul
          aria-label={s("Archived skills")}
          tabIndex={0}
          className="max-h-56 space-y-1 overflow-y-auto rounded-md text-xs focus-visible:outline-2 focus-visible:outline-ring"
        >
          {moved.map((item) => (
            <li key={item.path ?? item.name} className="flex flex-wrap items-baseline gap-x-2">
              <bdi className="text-sm font-medium">{item.name}</bdi>
              {showGroups ? (
                <span className="text-muted-foreground">
                  <bdi>
                    {item.group
                      ? fill(s("In group {name}"), { name: item.group })
                      : s("Without a group")}
                  </bdi>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
