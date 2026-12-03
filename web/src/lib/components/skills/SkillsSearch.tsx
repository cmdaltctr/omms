import { useState } from "react";
import { Search } from "lucide-react";
import { keywordHue } from "$lib/components/explorer/KeywordBadge";
import { Button } from "$lib/components/ui/button";
import { Input } from "$lib/components/ui/input";
import { useSettingsText } from "$lib/i18n/settings";
import {
  searchSkillsPage,
  type SkillsSearchData,
  type SkillsSearchKind,
  type SkillsSearchResult,
} from "$lib/skills-search";

const KIND_LABELS: Record<SkillsSearchKind, string> = {
  skill: "Skill",
  pending: "Pending proposal",
  recent: "Recent proposal",
  folder: "Watched folder",
  archived: "Archived skill",
};

function kindPill(label: string, colourKey: string) {
  const hue = keywordHue(colourKey);
  return (
    <span
      className="inline-flex min-h-5 items-center rounded-[7px] border px-2 text-xs [color:oklch(0.42_0.13_var(--keyword-hue))] dark:[color:oklch(0.8_0.13_var(--keyword-hue))]"
      style={{
        backgroundColor: `oklch(0.72 0.14 ${hue} / 0.18)`,
        borderColor: `oklch(0.72 0.14 ${hue} / 0.45)`,
        ["--keyword-hue" as string]: String(hue),
      }}
    >
      {label}
    </span>
  );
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
                  {kindPill(s(KIND_LABELS[result.kind]), result.kind)}
                </span>
                <span className="break-all text-xs font-normal text-muted-foreground" dir="auto">
                  {result.detail === "Not in a watched folder" ? s(result.detail) : result.detail}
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
