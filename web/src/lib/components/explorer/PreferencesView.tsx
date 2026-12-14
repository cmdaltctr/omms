import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  Archive,
  Check,
  Loader,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Trash2,
} from "lucide-react";
import { keywordHue } from "./KeywordBadge";
import { Badge } from "$lib/components/ui/badge";
import { Button } from "$lib/components/ui/button";
import * as D from "$lib/components/ui/dialog";
import { Label } from "$lib/components/ui/label";
import { ScrollArea } from "$lib/components/ui/scroll-area";
import { Textarea } from "$lib/components/ui/textarea";
import { formatDate } from "$lib/format";
import { useI18n } from "$lib/i18n";
import type { TranslationKey } from "$lib/i18n/translations";
import { navigate, ROUTES } from "$lib/router";
import * as up from "$lib/user-preferences-api";

const HUE_BADGE =
  "bg-transparent border-current [color:oklch(0.42_0.13_var(--category-hue))] dark:[color:oklch(0.8_0.13_var(--category-hue))]";

type CardAction = "edit" | "delete" | "confirm" | "retire" | "restore" | "evidence";
type ModalState =
  { kind: "add" } | { kind: "edit" | "delete" | "evidence"; item: up.UserPreferenceItem } | null;

function HueBadge({ hueKey, children }: { hueKey: string; children: ReactNode }) {
  const style = { ["--category-hue" as string]: String(keywordHue(hueKey)) };
  return (
    <Badge variant="outline" className={HUE_BADGE} style={style}>
      {children}
    </Badge>
  );
}

function RuleBox({ value }: { value: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted p-3">
      <p dir="auto" className="text-sm break-words">
        {value}
      </p>
    </div>
  );
}

const SWITCHER_TABS = [
  ["profile", ROUTES.profile, "tab-profile"],
  ["preferences", ROUTES.preferences, "tab-preferences"],
] as const;

export function ProfileAreaSwitcher({ active }: { active: "profile" | "preferences" }) {
  const { t } = useI18n();
  return (
    <div
      role="group"
      aria-label={t("up-switcher-label")}
      className="flex flex-wrap items-center gap-2"
    >
      {SWITCHER_TABS.map(([key, to, labelKey]) => (
        <Button
          key={key}
          type="button"
          variant="chip"
          size="sm"
          aria-pressed={active === key}
          onClick={() => navigate(to)}
        >
          {t(labelKey)}
        </Button>
      ))}
    </div>
  );
}

function EvidenceBody({ item }: { item: up.UserPreferenceItem }) {
  const { t, language } = useI18n();
  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <HueBadge hueKey={up.STATE_HUE_KEY[item.state]}>
          {t(up.STATE_LABEL_KEY[item.state])}
        </HueBadge>
        <code dir="ltr" className="font-mono text-xs text-muted-foreground">
          {item.id}
        </code>
        <span className="text-xs text-muted-foreground">
          {up.formatPreferenceSupport(item.support, t)}
        </span>
      </div>
      <RuleBox value={item.text} />
      {item.evidence.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("up-evidence-empty")}</p>
      ) : (
        <ScrollArea
          dir={language === "ar" ? "rtl" : "ltr"}
          className="max-h-[50vh] rounded-lg border border-border"
        >
          <ol className="flex flex-col divide-y divide-border">
            {item.evidence.map((entry, idx) => (
              <li key={`${entry.at}-${idx}`} className="space-y-1.5 px-3 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <HueBadge hueKey={entry.kind}>
                    {t(up.KIND_LABEL_KEY[entry.kind])}
                    {entry.action ? ` · ${entry.action}` : ""}
                  </HueBadge>
                  <span className="text-muted-foreground">
                    {t("up-evidence-date")}: {entry.at ? formatDate(entry.at) : "—"}
                  </span>
                </div>
                <p dir="auto" className="text-sm text-foreground break-words">
                  {entry.text}
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
                  <span>
                    {t("up-evidence-session")}:{" "}
                    {entry.sessionId ? (
                      <code dir="ltr" className="font-mono">
                        {entry.sessionId}
                      </code>
                    ) : (
                      t("up-evidence-manual-session")
                    )}
                  </span>
                  {entry.projectPath ? (
                    <span className="min-w-0 break-all">
                      {t("up-evidence-project")}:{" "}
                      <code dir="ltr" className="font-mono">
                        {entry.projectPath}
                      </code>
                    </span>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        </ScrollArea>
      )}
    </div>
  );
}

function PrefCard({
  item,
  busy,
  onAction,
}: {
  item: up.UserPreferenceItem;
  busy: boolean;
  onAction: (action: CardAction, item: up.UserPreferenceItem) => void;
}) {
  const { t } = useI18n();
  const isActive = item.state !== "retired";
  const ToggleIcon = isActive ? Archive : RotateCcw;
  const toggleAction: CardAction = isActive ? "retire" : "restore";
  const iconActions = [
    ["edit", t("btn-edit"), Pencil],
    ["delete", t("btn-delete"), Trash2],
  ] as const;

  return (
    <div className="min-w-0 rounded-xl border border-border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <HueBadge hueKey={up.STATE_HUE_KEY[item.state]}>
          {t(up.STATE_LABEL_KEY[item.state])}
        </HueBadge>
        <code dir="ltr" className="font-mono text-xs text-muted-foreground">
          {item.id}
        </code>
        <div className="ms-auto flex items-center gap-0.5">
          {iconActions.map(([act, label, Icon]) => (
            <Button
              key={act}
              type="button"
              variant="ghost"
              size="icon-xs"
              data-action={`${act}-${item.id}`}
              disabled={busy}
              aria-label={label}
              title={label}
              onClick={() => onAction(act, item)}
            >
              <Icon className="size-3" aria-hidden="true" />
            </Button>
          ))}
        </div>
      </div>
      <RuleBox value={item.text} />
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="tabular-nums">{up.formatPreferenceSupport(item.support, t)}</span>
        <span>·</span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          data-evidence-key={item.id}
          onClick={() => onAction("evidence", item)}
        >
          {t("up-btn-evidence", { count: item.evidence.length })}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {item.state === "candidate" ? (
          <Button
            type="button"
            size="xs"
            data-action={`confirm-${item.id}`}
            disabled={busy}
            onClick={() => onAction("confirm", item)}
          >
            <Check className="size-3" aria-hidden="true" />
            {t("up-btn-confirm")}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="xs"
          data-action={`${toggleAction}-${item.id}`}
          disabled={busy}
          onClick={() => onAction(toggleAction, item)}
        >
          <ToggleIcon className="size-3" aria-hidden="true" />
          {t(isActive ? "up-btn-retire" : "up-btn-restore")}
        </Button>
      </div>
    </div>
  );
}

const SECTIONS = [
  ["preferences-confirmed", "confirmed", "up-section-confirmed", "up-empty-confirmed"],
  ["preferences-candidates", "candidate", "up-section-candidates", "up-empty-candidates"],
  ["preferences-retired", "retired", "up-section-retired", "up-empty-retired"],
] as const;

export function PreferencesView() {
  const { t } = useI18n();
  const [payload, setPayload] = useState<up.UserPreferencesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok?: string; err?: string }>({});
  const [modal, setModal] = useState<ModalState>(null);
  const [draftText, setDraftText] = useState("");
  const [draftError, setDraftError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const res = await up.userPreferencesApi.get();
    setLoading(false);
    if (res.success && res.data) {
      setPayload(res.data);
      setNotice((prev) => ({ ok: prev.ok }));
    } else if (!res.success) setNotice({ err: res.error ?? "Request failed" });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function runAction(
    request: () => Promise<{ success: boolean; error?: string }>,
    doneKey: TranslationKey
  ): Promise<boolean> {
    setBusy(true);
    setNotice({});
    const res = await request();
    if (!res.success) {
      setBusy(false);
      setNotice({ err: res.error ?? "Request failed" });
      return false;
    }
    await load();
    setBusy(false);
    setNotice({ ok: t(doneKey) });
    return true;
  }

  function handleCardAction(action: CardAction, item: up.UserPreferenceItem) {
    if (action === "evidence" || action === "delete") setModal({ kind: action, item });
    else if (action === "edit") {
      setModal({ kind: "edit", item });
      setDraftText(item.text);
      setDraftError("");
    } else if (action === "confirm")
      void runAction(() => up.userPreferencesApi.confirm(item.id), "up-status-confirmed");
    else if (action === "retire")
      void runAction(() => up.userPreferencesApi.retire(item.id), "up-status-retired");
    else void runAction(() => up.userPreferencesApi.restore(item.id), "up-status-restored");
  }

  async function submitForm(event?: FormEvent) {
    event?.preventDefault();
    if (!modal || modal.kind === "delete" || modal.kind === "evidence") return;
    const validated = up.validatePreferenceDraft(draftText);
    if (!validated) {
      setDraftError(t("up-error-invalid-text"));
      return;
    }
    setDraftError("");
    const ok =
      modal.kind === "add"
        ? await runAction(() => up.userPreferencesApi.add(validated), "up-status-added")
        : await runAction(
            () => up.userPreferencesApi.edit(modal.item.id, validated),
            "up-status-updated"
          );
    if (ok) setModal(null);
  }

  const closeModal = () => setModal(null);
  const openAdd = () => {
    setModal({ kind: "add" });
    setDraftText("");
    setDraftError("");
  };
  const openSettings = () => navigate(`${ROUTES.settings}#settings-section-user-preferences`);
  const confirmDelete = () =>
    modal?.kind === "delete" &&
    void runAction(() => up.userPreferencesApi.remove(modal.item.id), "up-status-deleted").then(
      (ok) => ok && closeModal()
    );

  const headerActions = [
    ["default", "up-btn-add", Plus, busy, openAdd],
    ["outline", "up-open-settings", Settings, false, openSettings],
    ["secondary", "btn-refresh", RefreshCw, busy || loading, () => void load()],
  ] as const;

  const items = payload?.items ?? [];
  const dialogTitleKey: TranslationKey =
    modal?.kind === "evidence"
      ? "up-evidence-title"
      : modal?.kind === "delete"
        ? "up-dialog-delete-title"
        : modal?.kind === "add"
          ? "up-dialog-add-title"
          : "up-dialog-edit-title";

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ProfileAreaSwitcher active="preferences" />
          <div className="flex flex-wrap items-center gap-1.5">
            {headerActions.map(([variant, labelKey, Icon, disabled, onClick]) => (
              <Button
                key={labelKey}
                type="button"
                variant={variant}
                size="sm"
                disabled={disabled}
                onClick={onClick}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {t(labelKey)}
              </Button>
            ))}
          </div>
        </div>
        <p className="text-sm text-muted-foreground">{t("up-subtitle")}</p>
        {payload ? (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="inline-flex min-w-0 items-baseline gap-1.5 rounded-lg bg-muted px-2.5 py-1">
              <span className="shrink-0">{t("up-file-label")}:</span>
              <code dir="ltr" className="min-w-0 break-all font-mono">
                {payload.path}
              </code>
            </span>
            {!payload.settings.userPreferences ? (
              <HueBadge hueKey="Disabled">{t("up-status-off")}</HueBadge>
            ) : null}
          </div>
        ) : null}
        {busy ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader className="size-4 animate-spin" aria-hidden="true" />
            {t("up-saving")}
          </p>
        ) : notice.ok ? (
          <p role="status" className="text-sm">
            {notice.ok}
          </p>
        ) : null}
        {notice.err ? (
          <p role="alert" className="text-sm text-destructive-label">
            {notice.err}
          </p>
        ) : null}
      </div>

      {loading && !payload ? (
        <div className="py-8 text-center text-sm text-muted-foreground">{t("up-loading")}</div>
      ) : (
        <div className="grid gap-8">
          {SECTIONS.map(([id, state, titleKey, emptyKey]) => {
            const list = items.filter((entry) => entry.state === state);
            return (
              <section key={id} id={id} className="scroll-mt-4 space-y-3">
                <h2 className="flex flex-wrap items-center gap-2 text-section-title font-semibold">
                  {t(titleKey)}
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">
                    {list.length}
                  </span>
                </h2>
                {list.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t(emptyKey)}</p>
                ) : (
                  <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {list.map((item) => (
                      <PrefCard key={item.id} item={item} busy={busy} onAction={handleCardAction} />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <D.Dialog open={modal !== null} onOpenChange={(open) => !open && closeModal()}>
        <D.DialogContent className="sm:max-w-lg">
          <D.DialogHeader>
            <D.DialogTitle>{t(dialogTitleKey)}</D.DialogTitle>
            <D.DialogDescription className={modal?.kind === "evidence" ? "sr-only" : undefined}>
              {modal?.kind === "evidence"
                ? modal.item.text
                : t(modal?.kind === "delete" ? "up-dialog-delete-note" : "up-field-hint")}
            </D.DialogDescription>
          </D.DialogHeader>
          {modal?.kind === "evidence" ? (
            <EvidenceBody item={modal.item} />
          ) : (
            <form className="space-y-4" onSubmit={(e) => void submitForm(e)}>
              {modal?.kind === "delete" ? (
                <RuleBox value={modal.item.text} />
              ) : (
                <div className="space-y-2">
                  <Label htmlFor="preference-rule-text">{t("up-field-text")}</Label>
                  <Textarea
                    id="preference-rule-text"
                    rows={3}
                    value={draftText}
                    maxLength={up.MAX_PREFERENCE_TEXT_LENGTH + 20}
                    placeholder={t("up-field-placeholder")}
                    disabled={busy}
                    aria-invalid={Boolean(draftError)}
                    onChange={(e) => {
                      setDraftText(e.target.value);
                      if (draftError) setDraftError("");
                    }}
                  />
                  {draftError ? (
                    <p role="alert" className="text-xs text-destructive-label">
                      {draftError}
                    </p>
                  ) : null}
                </div>
              )}
              <D.DialogFooter>
                <Button type="button" variant="outline" onClick={closeModal}>
                  {t("btn-cancel")}
                </Button>
                <Button
                  type="button"
                  variant={modal?.kind === "delete" ? "destructive" : "default"}
                  data-action={modal?.kind === "delete" ? "confirm-delete" : undefined}
                  disabled={busy}
                  onClick={() => (modal?.kind === "delete" ? confirmDelete() : void submitForm())}
                >
                  {t(modal?.kind === "delete" ? "btn-delete" : "btn-save")}
                </Button>
              </D.DialogFooter>
            </form>
          )}
        </D.DialogContent>
      </D.Dialog>
    </div>
  );
}

export const PreferencesViewOwnComponents = [
  PreferencesView,
  ProfileAreaSwitcher,
  PrefCard,
  EvidenceBody,
  HueBadge,
  RuleBox,
];
