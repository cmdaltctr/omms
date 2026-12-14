import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Loader, Plus, RefreshCw, Settings } from "lucide-react";
import {
  AlertLine,
  DisabledButton,
  EvidenceBody,
  HueBadge,
  PrefCard,
  RuleBox,
  SavingLine,
  type CardAction,
} from "./PreferenceParts";
import { Button } from "$lib/components/ui/button";
import * as D from "$lib/components/ui/dialog";
import { Label } from "$lib/components/ui/label";
import { Textarea } from "$lib/components/ui/textarea";
import { useI18n } from "$lib/i18n";
import type { TranslationKey } from "$lib/i18n/translations";
import { navigate, ROUTES } from "$lib/router";
import * as up from "$lib/user-preferences-api";

type ModalTarget =
  { kind: "add" } | { kind: "edit" | "delete" | "evidence"; item: up.UserPreferenceItem };
type ModalState = ModalTarget & { open: boolean };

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

const INLINE_ACTIONS = {
  confirm: [up.userPreferencesApi.confirm, "up-status-confirmed"],
  retire: [up.userPreferencesApi.retire, "up-status-retired"],
  restore: [up.userPreferencesApi.restore, "up-status-restored"],
} as const;

export function PreferencesView() {
  const { t, language } = useI18n();
  const [payload, setPayload] = useState<up.UserPreferencesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    okKey?: TranslationKey;
    err?: up.PreferenceFailure;
  }>({});
  const [modal, setModal] = useState<ModalState>({ kind: "add", open: false });
  const [modalErr, setModalErr] = useState<up.PreferenceFailure | null>(null);
  const [draft, setDraft] = useState({ text: "", err: "" });

  const load = useCallback(async (announceRefresh = false): Promise<boolean> => {
    setLoading(true);
    if (announceRefresh) setNotice({});
    const res = await up.userPreferencesApi.get();
    setLoading(false);
    if (res.success && res.data) {
      setPayload(res.data);
      setNotice((prev) => ({
        okKey: announceRefresh ? "up-status-refreshed" : prev.okKey,
      }));
      return true;
    }
    setNotice({ err: { code: res.code, error: res.error } });
    return false;
  }, []);

  useEffect(() => void load(), [load]);

  const closeModal = () => setModal((prev) => ({ ...prev, open: false }));

  async function runAction(
    request: () => Promise<up.UserPreferencesApiResult>,
    doneKey: TranslationKey,
    inModal = false
  ): Promise<boolean> {
    setBusy(true);
    if (inModal) setModalErr(null);
    else setNotice({});
    const res = await request();
    if (!res.success) {
      const failure: up.PreferenceFailure = { code: res.code, error: res.error };
      if (res.code === "space-mismatch") {
        closeModal();
        const reloaded = await load();
        setBusy(false);
        if (reloaded) setNotice({ err: failure });
        else setPayload(null);
        return false;
      }
      setBusy(false);
      if (inModal) setModalErr(failure);
      else setNotice({ err: failure });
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
  const openAdd = () => openModal({ kind: "add" });

  function handleCardAction(action: CardAction, item: up.UserPreferenceItem) {
    if (action === "evidence" || action === "delete") openModal({ kind: action, item });
    else if (action === "edit") openModal({ kind: "edit", item }, item.text);
    else {
      void runAction(
        () => INLINE_ACTIONS[action][0](item.id, payload?.spaceId),
        INLINE_ACTIONS[action][1]
      );
    }
  }

  async function submitForm(event?: FormEvent) {
    event?.preventDefault();
    if (!modal.open || modal.kind === "delete" || modal.kind === "evidence") return;
    const validated = up.validatePreferenceDraft(draft.text);
    if (!validated) return setDraft((prev) => ({ ...prev, err: t("up-error-invalid-text") }));
    setDraft((prev) => ({ ...prev, err: "" }));
    const spaceId = payload?.spaceId;
    const req =
      modal.kind === "add"
        ? () => up.userPreferencesApi.add(validated, spaceId)
        : () => up.userPreferencesApi.edit(modal.item.id, validated, spaceId);
    const done = modal.kind === "add" ? "up-status-added" : "up-status-updated";
    if (await runAction(req, done, true)) closeModal();
  }

  const openSettings = () => navigate(`${ROUTES.settings}#settings-section-user-preferences`);
  const confirmDelete = () =>
    modal.open &&
    modal.kind === "delete" &&
    void runAction(
      () => up.userPreferencesApi.remove(modal.item.id, payload?.spaceId),
      "up-status-deleted",
      true
    ).then((ok) => ok && closeModal());

  const busyReason = busy ? t("up-disabled-saving") : undefined;
  const refreshReason = busyReason ?? (loading ? t("up-loading") : undefined);
  const headerActions = [
    ["default", "up-btn-add", Plus, busyReason, false, openAdd],
    ["outline", "up-open-settings", Settings, undefined, false, openSettings],
    ["secondary", "btn-refresh", RefreshCw, refreshReason, loading && !busy, () => void load(true)],
  ] as const;

  const items = payload?.items ?? [];

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ProfileAreaSwitcher active="preferences" />
          <div className="flex flex-wrap items-center gap-1.5">
            {headerActions.map(([variant, labelKey, Icon, reason, spin, onClick]) => {
              const reasonId = `up-header-reason-${labelKey}`;
              return (
                <DisabledButton key={labelKey} reason={reason} reasonId={reasonId}>
                  <Button
                    type="button"
                    variant={variant}
                    size="sm"
                    disabled={reason !== undefined}
                    aria-describedby={reason ? reasonId : undefined}
                    onClick={onClick}
                  >
                    <Icon
                      className={spin ? "size-3.5 animate-spin" : "size-3.5"}
                      aria-hidden="true"
                    />
                    {t(labelKey)}
                  </Button>
                </DisabledButton>
              );
            })}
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
        ) : loading && payload ? (
          <SavingLine>{t("up-loading")}</SavingLine>
        ) : notice.okKey ? (
          <p role="status" className="text-sm">
            {t(notice.okKey)}
          </p>
        ) : null}
        {notice.err !== undefined ? (
          <AlertLine>{up.formatPreferenceError(notice.err, t, language)}</AlertLine>
        ) : null}
      </div>

      {loading && !payload ? (
        <div
          role="status"
          className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground"
        >
          <Loader className="size-4 animate-spin" aria-hidden="true" />
          {t("up-loading")}
        </div>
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
                <AlertLine>{up.formatPreferenceError(modalErr, t, language)}</AlertLine>
              ) : null}
              {busy ? <SavingLine>{t("up-saving")}</SavingLine> : null}
              <D.DialogFooter>
                <DisabledButton reason={busyReason} reasonId="up-dialog-cancel-reason">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    aria-describedby={busyReason ? "up-dialog-cancel-reason" : undefined}
                    onClick={closeModal}
                  >
                    {t("btn-cancel")}
                  </Button>
                </DisabledButton>
                <DisabledButton reason={busyReason} reasonId="up-dialog-submit-reason">
                  <Button
                    type="button"
                    variant={modal.kind === "delete" ? "destructive" : "default"}
                    data-action={modal.kind === "delete" ? "confirm-delete" : undefined}
                    disabled={busy}
                    aria-describedby={busyReason ? "up-dialog-submit-reason" : undefined}
                    onClick={() => (modal.kind === "delete" ? confirmDelete() : void submitForm())}
                  >
                    {t(modal.kind === "delete" ? "btn-delete" : "btn-save")}
                  </Button>
                </DisabledButton>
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
  DisabledButton,
];
