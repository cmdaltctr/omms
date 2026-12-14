import type { ReactNode } from "react";
import { Archive, Check, Loader, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { keywordHue } from "./KeywordBadge";
import { Badge } from "$lib/components/ui/badge";
import { Button } from "$lib/components/ui/button";
import { ScrollArea } from "$lib/components/ui/scroll-area";
import { Tooltip } from "$lib/components/ui/tooltip";
import { formatDate } from "$lib/format";
import { useI18n } from "$lib/i18n";
import * as up from "$lib/user-preferences-api";

const HUE_BADGE =
  "bg-transparent border-current text-[oklch(0.42_0.13_var(--category-hue))] dark:text-[oklch(0.8_0.13_var(--category-hue))]";

export type CardAction = "edit" | "delete" | "confirm" | "retire" | "restore" | "evidence";

export function HueBadge({ hueKey, children }: { hueKey: string; children: ReactNode }) {
  const style = { ["--category-hue" as string]: String(keywordHue(hueKey)) };
  return (
    <Badge variant="outline" className={HUE_BADGE} style={style}>
      {children}
    </Badge>
  );
}

export function SavingLine({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader className="size-4 animate-spin" aria-hidden="true" />
      {children}
    </p>
  );
}

export function AlertLine({ children, small = false }: { children: ReactNode; small?: boolean }) {
  return (
    <p role="alert" className={`${small ? "text-xs" : "text-sm"} text-destructive-label`}>
      {children}
    </p>
  );
}

export function RuleBox({ value }: { value: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted p-3">
      <p dir="auto" className="text-sm break-words">
        {value}
      </p>
    </div>
  );
}

/**
 * Wraps a disabled button in a focusable tooltip trigger and pairs it with a
 * screen-reader reason span matching the button's `aria-describedby`.
 */
export function DisabledButton({
  reason,
  reasonId,
  children,
}: {
  reason?: string;
  reasonId: string;
  children: ReactNode;
}) {
  if (!reason) return <>{children}</>;
  return (
    <Tooltip content={reason}>
      <span
        tabIndex={0}
        className="inline-flex rounded-[9px] focus-visible:outline-2 focus-visible:outline-ring"
      >
        {children}
        <span id={reasonId} className="sr-only">
          {reason}
        </span>
      </span>
    </Tooltip>
  );
}

export function EvidenceBody({ item }: { item: up.UserPreferenceItem }) {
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
          {up.formatPreferenceSupport(item.support, t, language)}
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

export type PrefCardProps = {
  item: up.UserPreferenceItem;
  busy: boolean;
  onAction: (action: CardAction, item: up.UserPreferenceItem) => void;
};

export function PrefCard({ item, busy, onAction }: PrefCardProps) {
  const { t, language } = useI18n();
  const isActive = item.state !== "retired";
  const busyReason = busy ? t("up-disabled-saving") : undefined;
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
          {iconActions.map(([act, label, Icon]) => {
            const reasonId = `up-busy-${act}-${item.id}`;
            return (
              <DisabledButton key={act} reason={busyReason} reasonId={reasonId}>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  data-action={`${act}-${item.id}`}
                  disabled={busy}
                  aria-label={label}
                  aria-describedby={busy ? reasonId : undefined}
                  title={busy ? undefined : label}
                  onClick={() => onAction(act, item)}
                >
                  <Icon className="size-3" aria-hidden="true" />
                </Button>
              </DisabledButton>
            );
          })}
        </div>
      </div>
      <RuleBox value={item.text} />
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="tabular-nums">
          {up.formatPreferenceSupport(item.support, t, language)}
        </span>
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
        {footerActions.map(([variant, act, labelKey, Icon]) => {
          const reasonId = `up-busy-${act}-${item.id}`;
          return (
            <DisabledButton key={act} reason={busyReason} reasonId={reasonId}>
              <Button
                type="button"
                variant={variant}
                size="xs"
                data-action={`${act}-${item.id}`}
                disabled={busy}
                aria-describedby={busy ? reasonId : undefined}
                onClick={() => onAction(act, item)}
              >
                <Icon className="size-3" aria-hidden="true" />
                {t(labelKey)}
              </Button>
            </DisabledButton>
          );
        })}
      </div>
    </div>
  );
}
