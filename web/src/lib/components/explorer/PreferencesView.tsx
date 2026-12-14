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
  "bg-transparent border-current text-[oklch(0.42_0.13_var(--category-hue))] dark:text-[oklch(0.8_0.13_var(--category-hue))]";

type CardAction = "edit" | "delete" | "confirm" | "retire" | "restore" | "evidence";
type ModalTarget =
  { kind: "add" } | { kind: "edit" | "delete" | "evidence"; item: up.UserPreferenceItem };
type ModalState = ModalTarget & { open: boolean };

function HueBadge({ hueKey, children }: { hueKey: string; children: ReactNode }) {
  const style = { ["--category-hue" as string]: String(keywordHue(hueKey)) };
  return (
    <Badge variant="outline" className={HUE_BADGE} style={style}>
      {children}
    </Badge>
  );
}

function SavingLine({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader className="size-4 animate-spin" aria-hidden="true" />
      {children}
    </p>
  );
}

function AlertLine({ children, small = false }: { children: ReactNode; small?: boolean }) {
  return (
    <p role="alert" className={`${small ? "text-xs" : "text-sm"} text-destructive-label`}>
      {children}
    </p>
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
                    {entry.action ? ` · ${up.formatEvidenceAction(entry.action, t)}` : ""}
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

type PrefCardProps = {
  item: up.UserPreferenceItem;
  busy: boolean;
  onAction: (action: CardAction, item: up.UserPreferenceItem) => void;
};
function PrefCard({ item, busy, onAction }: PrefCardProps) {
  const { t } = useI18n();
  const isActive = item.state !== "retired";
  const iconActions = [
    ["edit", t("btn-edit"), Pencil],
    ["delete", t("btn-delete"), Trash2],
  ] as const;
  const footerActions = [
    ...(item.state === "candidate"
      ? ([["default", "confirm", "up-btn-confirm", Check]] as const)
      : []),
    [
      "outline",
      isActive ? "retire" : "restore",
      isActive ? "up-btn-retire" : "up-btn-restore",
      isActive ? Archive : RotateCcw,
    ] as const,
  ];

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
        {footerActions.map(([variant, act, labelKey, Icon]) => (
          <Button
            key={act}
            type="button"
            variant={variant}
            size="xs"
            data-action={`${act}-${item.id}`}
            disabled={busy}
            onClick={() => onAction(act, item)}
          >
            <Icon className="size-3" aria-hidden="true" />
            {t(labelKey)}
          </Button>
        ))}
      </div>
    </div>
  );
}

const INLINE_ACTIONS = {
  confirm: [up.userPreferencesApi.confirm, "up-status-confirmed"],
  retire: [up.userPreferencesApi.retire, "up-status-retired"],
  restore: [up.userPreferencesApi.restore, "up-status-restored"],
} as const;

export function PreferencesView() {
  const { t } = useI18n();
  const [payload, setPayload] = useState<up.UserPreferencesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ okKey?: TranslationKey; err?: string }>({});
  const [modal, setModal] = useState<ModalState>({ kind: "add", open: false });
  const [modalErr, setModalErr] = useState<string | null>(null);
  const [draft, setDraft] = useState({ text: "", err: "" });

  const load = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    const res = await up.userPreferencesApi.get();
    setLoading(false);
    if (res.success && res.data) {
      setPayload(res.data);
      setNotice((prev) => ({ okKey: prev.okKey }));
      return true;
    }
    setNotice({ err: res.error ?? "" });
    return false;
  }, []);

  useEffect(() => void load(), [load]);

  async function runAction(
    request: () => Promise<{ success: boolean; error?: string }>,
    doneKey: TranslationKey,
    inModal = false
  ): Promise<boolean> {
    setBusy(true);
    if (inModal) setModalErr(null);
    else setNotice({});
    const res = await request();
    if (!res.success) {
      setBusy(false);
      if (inModal) setModalErr(res.error ?? "");
      else setNotice({ err: res.error ?? "" });
      return false;
    }
    const reloaded = await load();
    setBusy(false);
    if (reloaded) setNotice({ okKey: doneKey });
    return true;
  }

  const openModal = (next: ModalTarget, text = "") => {
    setModal({ ...next, open: true });
    setModalErr(null);
    setDraft({ text, err: "" });
  };
  const closeModal = () => setModal((prev) => ({ ...prev, open: false }));
  const openAdd = () => openModal({ kind: "add" });

  function handleCardAction(action: CardAction, item: up.UserPreferenceItem) {
    if (action === "evidence" || action === "delete") openModal({ kind: action, item });
    else if (action === "edit") openModal({ kind: "edit", item }, item.text);
    else void runAction(() => INLINE_ACTIONS[action][0](item.id), INLINE_ACTIONS[action][1]);
  }

  async function submitForm(event?: FormEvent) {
    event?.preventDefault();
    if (!modal.open || modal.kind === "delete" || modal.kind === "evidence") return;
    const validated = up.validatePreferenceDraft(draft.text);
    if (!validated) return setDraft((prev) => ({ ...prev, err: t("up-error-invalid-text") }));
    setDraft((prev) => ({ ...prev, err: "" }));
    const req =
      modal.kind === "add"
        ? () => up.userPreferencesApi.add(validated)
        : () => up.userPreferencesApi.edit(modal.item.id, validated);
    const done = modal.kind === "add" ? "up-status-added" : "up-status-updated";
    if (await runAction(req, done, true)) closeModal();
  }

  const openSettings = () => navigate(`${ROUTES.settings}#settings-section-user-preferences`);
  const confirmDelete = () =>
    modal.open &&
    modal.kind === "delete" &&
    void runAction(
      () => up.userPreferencesApi.remove(modal.item.id),
      "up-status-deleted",
      true
    ).then((ok) => ok && closeModal());

  const headerActions = [
    ["default", "up-btn-add", Plus, busy, openAdd],
    ["outline", "up-open-settings", Settings, false, openSettings],
    ["secondary", "btn-refresh", RefreshCw, busy || loading, () => void load()],
  ] as const;

  const items = payload?.items ?? [];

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
        {busy && !modal.open ? (
          <SavingLine>{t("up-saving")}</SavingLine>
        ) : notice.okKey ? (
          <p role="status" className="text-sm">
            {t(notice.okKey)}
          </p>
        ) : null}
        {notice.err !== undefined ? (
          <AlertLine>{notice.err || t("up-error-request-failed")}</AlertLine>
        ) : null}
      </div>

      {loading && !payload ? (
        <div className="py-8 text-center text-sm text-muted-foreground">{t("up-loading")}</div>
      ) : payload ? (
        <div className="grid gap-8">
          {up.PREFERENCE_SECTIONS.map(([id, state, titleKey, emptyKey]) => {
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
      ) : null}

      <D.Dialog open={modal.open} onOpenChange={(open) => !open && !busy && closeModal()}>
        <D.DialogContent className="sm:max-w-lg">
          <D.DialogHeader>
            <D.DialogTitle>{t(up.PREFERENCE_DIALOG_TITLES[modal.kind])}</D.DialogTitle>
            <D.DialogDescription className={modal.kind === "evidence" ? "sr-only" : undefined}>
              {modal.kind === "evidence"
                ? modal.item.text
                : t(modal.kind === "delete" ? "up-dialog-delete-note" : "up-field-hint")}
            </D.DialogDescription>
          </D.DialogHeader>
          {modal.kind === "evidence" ? (
            <EvidenceBody item={modal.item} />
          ) : (
            <form className="space-y-4" onSubmit={(e) => void submitForm(e)}>
              {modal.kind === "delete" ? (
                <RuleBox value={modal.item.text} />
              ) : (
                <div className="space-y-2">
                  <Label htmlFor="preference-rule-text">{t("up-field-text")}</Label>
                  <Textarea
                    id="preference-rule-text"
                    rows={3}
                    value={draft.text}
                    maxLength={up.MAX_PREFERENCE_TEXT_LENGTH + 20}
                    placeholder={t("up-field-placeholder")}
                    disabled={busy}
                    aria-invalid={Boolean(draft.err)}
                    onChange={(e) => {
                      setDraft({ text: e.target.value, err: "" });
                      if (modalErr !== null) setModalErr(null);
                    }}
                  />
                  {draft.err ? <AlertLine small>{draft.err}</AlertLine> : null}
                </div>
              )}
              {modalErr !== null ? (
                <AlertLine>{modalErr || t("up-error-request-failed")}</AlertLine>
              ) : null}
              {busy ? <SavingLine>{t("up-saving")}</SavingLine> : null}
              <D.DialogFooter>
                <Button type="button" variant="outline" disabled={busy} onClick={closeModal}>
                  {t("btn-cancel")}
                </Button>
                <Button
                  type="button"
                  variant={modal.kind === "delete" ? "destructive" : "default"}
                  data-action={modal.kind === "delete" ? "confirm-delete" : undefined}
                  disabled={busy}
                  onClick={() => (modal.kind === "delete" ? confirmDelete() : void submitForm())}
                >
                  {t(modal.kind === "delete" ? "btn-delete" : "btn-save")}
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
  SavingLine,
  AlertLine,
];
