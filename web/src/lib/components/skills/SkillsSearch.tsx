import { useState } from "react";
import { Search } from "lucide-react";
import { Button } from "$lib/components/ui/button";
import { Input } from "$lib/components/ui/input";
import { useSettingsText } from "$lib/i18n/settings";
import {
  searchSkillsPage,
  type SkillsSearchData,
  type SkillsSearchKind,
  type SkillsSearchResult,
} from "$lib/skills-search";
import { HuePill } from "./HuePill";

const KIND_LABELS: Record<SkillsSearchKind, string> = {
  skill: "Skill",
  pending: "Pending proposal",
  recent: "Recent proposal",
  folder: "Watched folder",
  archived: "Archived skill",
};

const PROPOSAL_STATE_LABELS: Record<string, string> = {
  pending: "Pending",
  applied: "Applied",
  rejected: "Rejected",
  undone: "Undone",
  stale: "Stale",
};

function detailText(result: SkillsSearchResult, s: (text: string) => string): string {
  if (result.kind === "skill" && result.detail === "Not in a watched folder") {
    return s(result.detail);
  }
  if ((result.kind === "pending" || result.kind === "recent") && !result.detail) {
    const label = PROPOSAL_STATE_LABELS[result.proposal.state];
    return label ? s(label) : result.proposal.state;
  }
  return result.detail;
}

/**
 * Page-wide search above the Skills section chips, matching the Settings search
 * visual grammar. Searches skills, pending proposals, recent proposals, watched
 * folders and archived skills in one box.
 */
export function SkillsSearch({
  data,
  onChoose,
}: {
  data: SkillsSearchData;
  onChoose: (result: SkillsSearchResult) => void;
}) {
  const s = useSettingsText();
  const [query, setQuery] = useState("");
  const results = searchSkillsPage(query, data);

  return (
    <div className="min-w-0 space-y-2">
      <div className="relative">
        <Search
          className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          className="ps-8"
          aria-label={s("Search this page")}
          placeholder={s("Search skills, proposals, folders or archived")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {results.length > 0 ? (
        <ul aria-label={s("Matching items")} className="space-y-1.5">
          {results.map((result) => (
            <li key={result.key} className="min-w-0">
              <Button
                type="button"
                variant="outline"
                className="h-auto w-full min-w-0 flex-col items-start gap-1 whitespace-normal px-3 py-2 text-start"
                onClick={() => onChoose(result)}
              >
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="break-words font-medium">
                    <bdi>{result.title}</bdi>
                  </span>
                  <HuePill
                    label={s(KIND_LABELS[result.kind])}
                    colourKey={result.kind}
                    className="min-h-5"
                  />
                </span>
                <span className="break-all text-xs font-normal text-muted-foreground" dir="auto">
                  {detailText(result, s)}
                </span>
              </Button>
            </li>
          ))}
        </ul>
      ) : query.trim() ? (
        <p role="status" className="text-sm text-muted-foreground">
          {s("Nothing on this page matches.")}
        </p>
      ) : null}
    </div>
  );
}
