import type { ReactNode } from "react";
import { SettingRow } from "$lib/components/settings/SettingRow";
import { Button } from "$lib/components/ui/button";
import { Input } from "$lib/components/ui/input";
import { useSettingsText } from "$lib/i18n/settings";
import { useCatalogueText } from "$lib/i18n/settings-catalogue";
import { parseRerankerMinScore } from "$lib/reranker-controls";
import { rerankerMessage } from "$lib/reranker-messages";

export type SuggestState =
  | { kind: "suggesting" }
  | { kind: "result"; lowestMatch: number; highestNonMatch: number; suggested: number | null }
  | { kind: "error"; code?: string; message?: string };

type RerankerCutoffFieldProps = {
  value: string;
  busy: boolean;
  canSuggest: boolean;
  suggestState: SuggestState | undefined;
  onChange: (value: string) => void;
  onSuggest: () => void;
  onUseSuggested: (value: string) => void;
};

function formatScore(score: number): string {
  const value = score === 0 ? 0 : score;
  const fixed = value.toFixed(2);
  return Number(fixed) === value ? (fixed === "-0.00" ? "0.00" : fixed) : String(value);
}

function suggestErrorNode(
  state: Extract<SuggestState, { kind: "error" }>,
  s: (message: string) => string,
  t: (message: string) => string
): ReactNode {
  if (state.message) return s(state.message);
  const { message, code } = rerankerMessage(state.code);
  return (
    <>
      {t(message)}
      {code ? (
        <>
          {" "}
          <code dir="ltr" className="text-xs text-muted-foreground">
            {code}
          </code>
        </>
      ) : null}
    </>
  );
}

/** Minimum score cutoff input, calibration Suggest trigger, and sample score feedback. */
export function RerankerCutoffField({
  value,
  busy,
  canSuggest,
  suggestState,
  onChange,
  onSuggest,
  onUseSuggested,
}: RerankerCutoffFieldProps) {
  const s = useSettingsText();
  const t = useCatalogueText();
  const invalid = value.trim().length > 0 && parseRerankerMinScore(value) === undefined;
  const suggestedScore =
    suggestState?.kind === "result" && suggestState.suggested !== null
      ? formatScore(suggestState.suggested)
      : null;

  return (
    <SettingRow setting="rerankerMinScore" controlId="reranker-min-score">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="text"
            inputMode="decimal"
            id="reranker-min-score"
            dir="ltr"
            className="min-w-0 flex-1 tabular-nums"
            disabled={busy}
            value={value}
            aria-invalid={invalid || undefined}
            aria-describedby="reranker-min-score-help"
            onChange={(event) => onChange(event.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            disabled={busy || !canSuggest}
            onClick={onSuggest}
          >
            {s("Suggest")}
          </Button>
        </div>
        {invalid && (
          <span id="reranker-min-score-help" className="block text-xs text-destructive">
            {s("Enter a number, or leave empty for no cutoff.")}
          </span>
        )}
        <p
          id={!invalid ? "reranker-min-score-help" : undefined}
          className="text-xs text-muted-foreground"
        >
          {s("When set, recall may inject no memories for a prompt if none reaches this score.")}
        </p>
        {suggestState?.kind === "suggesting" && (
          <p role="status" className="text-xs text-muted-foreground">
            {s("Checking sample scores…")}
          </p>
        )}
        {suggestState?.kind === "result" && (
          <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{s("Lowest matching score")}</span>
              <code dir="ltr" className="font-mono tabular-nums">
                {formatScore(suggestState.lowestMatch)}
              </code>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{s("Highest non-matching score")}</span>
              <code dir="ltr" className="font-mono tabular-nums">
                {formatScore(suggestState.highestNonMatch)}
              </code>
            </div>
            {suggestedScore !== null ? (
              <>
                <div className="flex items-center justify-between gap-2 font-medium">
                  <span>{s("Suggested minimum score")}</span>
                  <code dir="ltr" className="font-mono tabular-nums">
                    {suggestedScore}
                  </code>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => onUseSuggested(suggestedScore)}
                >
                  {s("Use this value")}
                </Button>
              </>
            ) : (
              <p className="text-muted-foreground">
                {s(
                  "This reranker does not separate the samples. Leave the minimum score empty for this reranker."
                )}
              </p>
            )}
          </div>
        )}
        {suggestState?.kind === "error" && (
          <p role="status" className="text-xs text-destructive">
            {suggestErrorNode(suggestState, s, t)}
          </p>
        )}
      </div>
    </SettingRow>
  );
}
