import { useState } from "react";
import { ExternalLink, Loader } from "lucide-react";
import { useSettingsConfirm } from "@/hooks/useSettingsConfirm";
import { useSettingsChanges } from "@/hooks/useSettingsChanges";
import { useSettingsSnapshot } from "@/hooks/useSettingsSnapshot";
import { Callout } from "$lib/components/skills/Callout";
import { Button } from "$lib/components/ui/button";
import { Input } from "$lib/components/ui/input";
import { Select } from "$lib/components/ui/select";
import { Switch } from "$lib/components/ui/switch";
import { Tooltip } from "$lib/components/ui/tooltip";
import { SettingsChangeList } from "$lib/components/settings/SettingsChangeList";
import { getLanguage, useI18n } from "$lib/i18n";
import { cardText, useCardText } from "$lib/i18n/settings-cards";
import type { Lang } from "$lib/i18n/translations";
import { navigate, ROUTES } from "$lib/router";
import { saveSettingEdits } from "$lib/settings-save";
import { SettingRow } from "./SettingRow";

type Setting = { value?: unknown; source?: string; globalValue?: unknown };
type Snapshot = {
  revision: string;
  readOnly?: boolean;
  settings: Record<string, Setting | undefined>;
};

const KEY_ENABLED = "userPreferences";
const KEY_CONFIRM = "userPreferencesConfirmSessions";
const KEY_BUDGET = "userPreferencesTokenBudget";
const KEY_GUARD = "userPreferencesGuard";

const CONFIRM_MIN = 2;
const CONFIRM_MAX = 10;
const DEFAULT_CONFIRM = 2;

const BUDGET_MIN = 100;
const BUDGET_MAX = 2000;
const DEFAULT_BUDGET = 400;

const SAVE_FAILED_FALLBACK =
  "The user preferences settings could not be saved. Reload the page to try again.";
const LOAD_FAILED_FALLBACK =
  "The user preferences settings could not be loaded. Reload the page to try again.";

function formatSettingsError(raw: string | undefined, fallback: string, lang: Lang): string {
  if (raw?.includes("Config changed")) {
    return cardText("Config changed. Reload settings and save again.", lang);
  }
  if (raw) {
    if (lang === "en") return raw;
    const mapped = cardText(raw, lang);
    if (mapped !== raw) return mapped;
  }
  return cardText(fallback, lang);
}

function parseBoundedInt(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) && value >= min && value <= max ? value : null;
}

/**
 * Top-level Settings card for standing user preferences (`settings-section-user-preferences`).
 * Always visible regardless of profile count, and saves through the confirm-before-save flow.
 */
export function UserPreferencesSection() {
  const { language } = useI18n();
  const t = useCardText();
  const { snapshot, error: loadError } = useSettingsSnapshot<Snapshot>();
  const { ask, dialog } = useSettingsConfirm();
  const { changes, name } = useSettingsChanges();

  const [enabledDraft, setEnabledDraft] = useState<boolean>();
  const [confirmDraft, setConfirmDraft] = useState<string>();
  const [budgetDraft, setBudgetDraft] = useState<string>();
  const [guardDraft, setGuardDraft] = useState<"full" | "strip">();
  const [notice, setNotice] = useState<{ kind: "saved" } | { kind: "failed"; error?: string }>();
  const [busy, setBusy] = useState(false);

  const savedEnabled = (snapshot?.settings[KEY_ENABLED]?.globalValue ?? true) === true;
  const savedConfirm = Number(snapshot?.settings[KEY_CONFIRM]?.globalValue ?? DEFAULT_CONFIRM);
  const savedBudget = Number(snapshot?.settings[KEY_BUDGET]?.globalValue ?? DEFAULT_BUDGET);
  const savedGuard =
    snapshot?.settings[KEY_GUARD]?.globalValue === "strip" ? "strip" : ("full" as const);

  const nextEnabled = enabledDraft ?? savedEnabled;
  const confirmText = confirmDraft ?? String(savedConfirm);
  const budgetText = budgetDraft ?? String(savedBudget);
  const nextGuard = guardDraft ?? savedGuard;

  const confirmValue = parseBoundedInt(confirmText, CONFIRM_MIN, CONFIRM_MAX);
  const budgetValue = parseBoundedInt(budgetText, BUDGET_MIN, BUDGET_MAX);
  const confirmInvalid = confirmValue === null;
  const budgetInvalid = budgetValue === null;
  const readOnly = snapshot?.readOnly === true;
  const projectDecidesSwitch = snapshot?.settings[KEY_ENABLED]?.source === "project";

  const edits: Record<string, unknown> = {};
  if (nextEnabled !== savedEnabled) edits[KEY_ENABLED] = nextEnabled;
  if (confirmValue !== null && confirmValue !== savedConfirm) edits[KEY_CONFIRM] = confirmValue;
  if (budgetValue !== null && budgetValue !== savedBudget) edits[KEY_BUDGET] = budgetValue;
  if (nextGuard !== savedGuard) edits[KEY_GUARD] = nextGuard;
  const changed = Object.keys(edits).length > 0;
  const saveReason = busy
    ? t("Wait until the current save finishes.")
    : !snapshot
      ? t("The settings have not loaded yet.")
      : readOnly
        ? t("Saving is turned off until the file is fixed.")
        : confirmInvalid
          ? t("Use a whole number from 2 to 10.")
          : budgetInvalid
            ? t("Use a whole number from 100 to 2,000.")
            : !changed
              ? t("Change a setting to turn on Save.")
              : undefined;
  const saveReasonId = "up-settings-save-reason";

  const printGuard = (code: unknown) =>
    t(code === "strip" ? "Strip quotes only" : "Full guard (recommended)");
  const printSessions = (val: unknown) => t("{count} sessions", { count: String(val) });
  const printBudget = (val: unknown) => t("{count} word pieces", { count: String(val) });

  const fields = [
    { key: KEY_ENABLED, label: name(KEY_ENABLED) },
    { key: KEY_CONFIRM, label: name(KEY_CONFIRM), print: printSessions },
    { key: KEY_BUDGET, label: name(KEY_BUDGET), print: printBudget },
    { key: KEY_GUARD, label: name(KEY_GUARD), print: printGuard },
  ];
  const inForce = {
    [KEY_ENABLED]: savedEnabled,
    [KEY_CONFIRM]: savedConfirm,
    [KEY_BUDGET]: savedBudget,
    [KEY_GUARD]: savedGuard,
  };

  function save() {
    if (!snapshot || !changed || confirmInvalid || budgetInvalid) return;
    setNotice(undefined);
    ask({
      title: t("Save user preferences?"),
      body: <SettingsChangeList changes={changes(inForce, edits, fields)} />,
      confirmLabel: t("Save"),
      busyLabel: t("Saving…"),
      run: async () => {
        setBusy(true);
        const result = await saveSettingEdits(snapshot.revision, edits);
        setBusy(false);
        if (result.success) {
          setEnabledDraft(undefined);
          setConfirmDraft(undefined);
          setBudgetDraft(undefined);
          setGuardDraft(undefined);
          setNotice({ kind: "saved" });
          return result;
        }
        setNotice({ kind: "failed", error: result.error });
        return {
          ...result,
          error: formatSettingsError(result.error, SAVE_FAILED_FALLBACK, getLanguage()),
        };
      },
    });
  }

  return (
    <section
      className="space-y-4 rounded-xl border border-border bg-card p-4"
      aria-label={t("User preferences")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("User preferences")}</h2>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => navigate(ROUTES.preferences)}
        >
          <ExternalLink className="size-3.5" aria-hidden="true" />
          {t("Open Preferences view")}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {t(
          "Standing rules OMMS learns across sessions and injects once confirmed. OpenCode, Pi, Claude Code and Antigravity all follow these settings."
        )}
      </p>
      <Callout tone="info">
        <p>
          {t(
            "A project config can turn user preferences off for that project, but can never turn them on or change the other settings here."
          )}
        </p>
      </Callout>
      {loadError ? (
        <p role="alert">{formatSettingsError(loadError, LOAD_FAILED_FALLBACK, language)}</p>
      ) : null}

      <div className="space-y-4">
        <SettingRow
          setting={KEY_ENABLED}
          controlId={`up-setting-${KEY_ENABLED}`}
          projectNote={projectDecidesSwitch}
        >
          <Switch
            id={`up-setting-${KEY_ENABLED}`}
            checked={nextEnabled}
            disabled={busy || !snapshot}
            onCheckedChange={(checked) => {
              setEnabledDraft(checked);
              setNotice(undefined);
            }}
          />
        </SettingRow>

        <SettingRow setting={KEY_CONFIRM} controlId={`up-setting-${KEY_CONFIRM}`}>
          <Input
            id={`up-setting-${KEY_CONFIRM}`}
            type="number"
            min={CONFIRM_MIN}
            max={CONFIRM_MAX}
            inputMode="numeric"
            value={confirmText}
            disabled={busy || !snapshot}
            aria-invalid={confirmInvalid}
            aria-describedby={confirmInvalid ? `up-setting-${KEY_CONFIRM}-problem` : undefined}
            onChange={(event) => {
              setConfirmDraft(event.target.value);
              setNotice(undefined);
            }}
          />
          {confirmInvalid ? (
            <p
              id={`up-setting-${KEY_CONFIRM}-problem`}
              role="alert"
              className="mt-1 text-xs text-destructive-label"
            >
              {t("Use a whole number from 2 to 10.")}
            </p>
          ) : null}
        </SettingRow>

        <SettingRow setting={KEY_BUDGET} controlId={`up-setting-${KEY_BUDGET}`}>
          <Input
            id={`up-setting-${KEY_BUDGET}`}
            type="number"
            min={BUDGET_MIN}
            max={BUDGET_MAX}
            inputMode="numeric"
            value={budgetText}
            disabled={busy || !snapshot}
            aria-invalid={budgetInvalid}
            aria-describedby={budgetInvalid ? `up-setting-${KEY_BUDGET}-problem` : undefined}
            onChange={(event) => {
              setBudgetDraft(event.target.value);
              setNotice(undefined);
            }}
          />
          {budgetInvalid ? (
            <p
              id={`up-setting-${KEY_BUDGET}-problem`}
              role="alert"
              className="mt-1 text-xs text-destructive-label"
            >
              {t("Use a whole number from 100 to 2,000.")}
            </p>
          ) : null}
        </SettingRow>

        <SettingRow setting={KEY_GUARD} controlId={`up-setting-${KEY_GUARD}`}>
          <Select
            id={`up-setting-${KEY_GUARD}`}
            aria-label={t("Preference retirement guard")}
            value={nextGuard}
            disabled={busy || !snapshot}
            onChange={(event) => {
              setGuardDraft(event.target.value === "strip" ? "strip" : "full");
              setNotice(undefined);
            }}
          >
            <option value="full">{t("Full guard (recommended)")}</option>
            <option value="strip">{t("Strip quotes only")}</option>
          </Select>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {t(
              "Known guard limits: reversal cues are English only, a cue sentence that names no known rule lets contradictions through, and the guard was measured offline with one model."
            )}
          </p>
        </SettingRow>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {(() => {
          const saveBtn = (
            <Button
              type="button"
              disabled={saveReason !== undefined}
              aria-describedby={saveReason ? saveReasonId : undefined}
              onClick={save}
            >
              {t("Save")}
            </Button>
          );
          if (!saveReason) return saveBtn;
          return (
            <Tooltip content={saveReason}>
              <span
                tabIndex={0}
                className="inline-flex rounded-[9px] focus-visible:outline-2 focus-visible:outline-ring"
              >
                {saveBtn}
                {!readOnly ? (
                  <span id={saveReasonId} className="sr-only">
                    {saveReason}
                  </span>
                ) : null}
              </span>
            </Tooltip>
          );
        })()}
        {readOnly ? (
          <p id={saveReasonId} className="text-xs text-muted-foreground">
            {t("Saving is turned off until the file is fixed.")}
          </p>
        ) : null}
        {busy ? (
          <p role="status" className="flex items-center gap-2 text-muted-foreground">
            <Loader className="size-4 animate-spin" aria-hidden="true" />
            {t("Saving…")}
          </p>
        ) : null}
        {notice ? (
          <p role={notice.kind === "failed" ? "alert" : "status"} className="text-sm">
            {notice.kind === "saved"
              ? t("Saved.")
              : formatSettingsError(notice.error, SAVE_FAILED_FALLBACK, language)}
          </p>
        ) : null}
      </div>
      {dialog}
    </section>
  );
}
