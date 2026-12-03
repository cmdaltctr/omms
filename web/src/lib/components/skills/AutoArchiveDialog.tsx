import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "$lib/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "$lib/components/ui/dialog";
import { useSettingsText } from "$lib/i18n/settings";
import { skillsArchiveApi } from "$lib/skills-archive-api";
import {
  bulkReasonText,
  fallbackLine,
  groupNameProblem,
  retargetGroup,
  type AutoArchivePreview,
  type BulkResult,
  type BulkRow,
  type BulkScope,
  type GroupingMethod,
} from "$lib/skills-bulk-archive";
import { fill } from "$lib/skills-model";
import { cn } from "$lib/utils";
import { AutoArchiveGroupCard } from "./AutoArchiveGroupCard";
import { BulkConfirmButton, BulkSkillRows, BulkSkipped, BulkWait } from "./BulkArchiveParts";
import { BulkResultSummary } from "./BulkResultSummary";
import { Callout } from "./Callout";
import { DisabledHint } from "./DisabledHint";

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** A group as the reader edits it. `label` is the preview's name and never changes. */
type Group = { label: string; name: string; skills: BulkRow[] };
type Failure = { code: string; message: string };

const METHODS: { value: GroupingMethod; label: string }[] = [
  { value: "similarity", label: "By similarity" },
  { value: "name", label: "By name" },
];

/**
 * Auto archive: previews unused skills sorted into groups (by similarity or by
 * name), lets the reader rename or remove a group, and moves nothing until Confirm.
 * A removed group's skills archive without a group. A group name the server would
 * refuse turns Confirm off. `onDone` reloads the list; the dialog stays open on
 * the result until the reader closes it.
 */
export function AutoArchiveDialog({
  scope,
  onDone,
  onClose,
}: {
  scope: BulkScope;
  onDone: () => void;
  onClose: () => void;
}) {
  const s = useSettingsText();
  const hintId = useId();
  const switchHintId = useId();
  const cancelHintId = useId();
  const [method, setMethod] = useState<GroupingMethod>("similarity");
  const [preview, setPreview] = useState<AutoArchivePreview | null>(null);
  const [similarityOff, setSimilarityOff] = useState("");
  const [loading, setLoading] = useState(true);
  const [groups, setGroups] = useState<Group[]>([]);
  const [removed, setRemoved] = useState<Group[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const [results, setResults] = useState<BulkResult[] | null>(null);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    void skillsArchiveApi.autoArchivePreview(scope, method).then((reply) => {
      if (!live) return;
      setLoading(false);
      if (!reply.ok) {
        setPreview(null);
        setError({ code: reply.code, message: reply.error });
        return;
      }
      setPreview(reply.data);
      setGroups(reply.data.groups.map((g) => ({ label: g.name, name: g.name, skills: g.skills })));
      setRemoved([]);
      if (reply.data.fallbackReason) {
        setSimilarityOff(fallbackLine(reply.data.fallbackReason, s));
      }
    });
    return () => {
      live = false;
    };
    // The scope is fixed when the dialog opens; the method reloads the preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [method]);

  const active = loading ? method : (preview?.method ?? method);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  // After a fallback the checked radio comes from the preview while `method` still
  // holds the old choice, so a click on the checked radio must not reload and wipe edits.
  const choose = (value: GroupingMethod) => {
    if (value === active) return;
    buttons.current[METHODS.findIndex((m) => m.value === value)]?.focus();
    setMethod(value);
  };
  const isOff = (value: GroupingMethod) => value === "similarity" && similarityOff !== "";
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = STEP[event.key];
    if (!step || running) return;
    event.preventDefault();
    // In Arabic the row runs right to left, so Left moves forward.
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
    const move = rtl && horizontal ? -step : step;
    const at = METHODS.findIndex((m) => m.value === active);
    const next = METHODS[(at + move + METHODS.length) % METHODS.length]!.value;
    // A disabled option cannot be chosen.
    if (!isOff(next)) choose(next);
  };
  const everySkill = preview ? [...preview.groups.flatMap((g) => g.skills), ...preview.flat] : [];
  const flat = preview
    ? [
        ...preview.flat,
        ...removed.flatMap((g) =>
          g.skills.map((r) => ({ ...r, target: retargetGroup(r.target, null) }))
        ),
      ]
    : [];
  const badName = groups.some((g) => groupNameProblem(g.name) !== null);
  const errorText = error ? bulkReasonText(error.code, error.message, s) : "";
  // While the request runs the blocked controls still say why.
  const busyText = s("Archiving…");
  const hint = loading
    ? s("Loading preview…")
    : !preview
      ? errorText || s("Preview unavailable.")
      : everySkill.length === 0
        ? s("No unlocked unused skill to archive.")
        : badName
          ? s("Fix the group names first.")
          : "";

  async function confirm() {
    if (!preview) return;
    setRunning(true);
    setError(null);
    const reply = await skillsArchiveApi.autoArchiveConfirm(
      scope,
      preview.method,
      groups.map((g) => ({ name: g.name, skills: g.skills })),
      everySkill
    );
    setRunning(false);
    if (!reply.ok) {
      setError({ code: reply.code, message: reply.error });
      return;
    }
    setResults(reply.data.results);
    onDone();
  }

  const rename = (label: string, name: string) =>
    setGroups((current) => current.map((g) => (g.label === label ? { ...g, name } : g)));
  const remove = (label: string) => {
    const gone = groups.find((g) => g.label === label);
    if (!gone) return;
    setGroups((current) => current.filter((g) => g.label !== label));
    setRemoved((current) => [...current, gone]);
  };

  return (
    <Dialog open onOpenChange={(open) => (open || running ? undefined : onClose())}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{s("Auto archive unused skills?")}</DialogTitle>
          <DialogDescription>
            {s(
              "OMMS sorts the skills below into folders inside archived/. Nothing moves until you confirm. Locked skills stay. You can restore each skill later."
            )}
          </DialogDescription>
        </DialogHeader>

        {!results && !(error && !preview) ? (
          <div
            role="radiogroup"
            aria-label={s("Group skills")}
            className="inline-flex flex-wrap gap-1.5"
            onKeyDown={onKeyDown}
          >
            {METHODS.map(({ value, label }, index) => {
              const off = isOff(value);
              return (
                <DisabledHint
                  key={value}
                  hint={off ? similarityOff : running ? busyText : ""}
                  id={`${switchHintId}-${value}`}
                >
                  <button
                    ref={(node) => {
                      buttons.current[index] = node;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={active === value}
                    tabIndex={active === value ? 0 : -1}
                    aria-describedby={off || running ? `${switchHintId}-${value}` : undefined}
                    disabled={off || running}
                    className={cn(
                      "min-h-9 rounded-[10px] border px-3 text-ui transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50",
                      active === value
                        ? "border-primary/40 bg-selection text-foreground"
                        : "border-input bg-card text-muted-foreground hover:bg-interactive-hover"
                    )}
                    onClick={() => choose(value)}
                  >
                    {s(label)}
                  </button>
                </DisabledHint>
              );
            })}
          </div>
        ) : null}

        {similarityOff && !results ? (
          <Callout tone="info">
            <p>{similarityOff}</p>
          </Callout>
        ) : null}

        {loading ? (
          <BulkWait
            text={s(
              method === "similarity"
                ? "Grouping skills by similarity. This can take a minute…"
                : "Loading preview…"
            )}
          />
        ) : null}

        {preview && !loading && !results ? (
          <div className="space-y-3 text-sm">
            {groups.length > 0 ? (
              <ul aria-label={s("Groups")} className="max-h-[45vh] space-y-2 overflow-y-auto">
                {groups.map((g) => (
                  <AutoArchiveGroupCard
                    key={g.label}
                    label={g.label}
                    name={g.name}
                    skills={g.skills}
                    disabled={running}
                    busyHint={running ? busyText : ""}
                    onRename={(name) => rename(g.label, name)}
                    onRemove={() => remove(g.label)}
                  />
                ))}
              </ul>
            ) : null}
            {flat.length > 0 ? (
              <div className="space-y-1.5">
                <h4 className="text-sm font-semibold">{s("Without a group")}</h4>
                <BulkSkillRows rows={flat} label={s("Without a group")} />
              </div>
            ) : null}
            <BulkSkipped locked={preview.locked} refused={preview.refused} />
          </div>
        ) : null}

        {results ? <BulkResultSummary results={results} showGroups /> : null}

        {errorText ? (
          <Callout tone="danger">
            <p role="alert">{errorText}</p>
          </Callout>
        ) : null}

        {running ? <BulkWait text={busyText} /> : null}

        <DialogFooter>
          {results ? (
            <Button type="button" onClick={onClose}>
              {s("Close")}
            </Button>
          ) : (
            <>
              <DisabledHint hint={running ? busyText : ""} id={cancelHintId}>
                <Button
                  type="button"
                  variant="outline"
                  disabled={running}
                  aria-describedby={running ? cancelHintId : undefined}
                  onClick={onClose}
                >
                  {s("Cancel")}
                </Button>
              </DisabledHint>
              <BulkConfirmButton
                label={
                  preview
                    ? fill(
                        s(
                          everySkill.length === 1
                            ? "Archive {count} skill"
                            : "Archive {count} skills"
                        ),
                        {
                          count: everySkill.length,
                        }
                      )
                    : s("Auto archive")
                }
                hint={running ? busyText : hint}
                hintId={hintId}
                busy={running}
                onClick={() => void confirm()}
              />
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
