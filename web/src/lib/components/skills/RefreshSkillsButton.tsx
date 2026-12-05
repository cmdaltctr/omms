import { useState } from "react";
import { Loader, RotateCw } from "lucide-react";
import { Button } from "$lib/components/ui/button";
import { InfoPopover } from "$lib/components/ui/info-popover";
import { useI18n } from "$lib/i18n";
import { useSettingsText } from "$lib/i18n/settings";
import { skillsApi } from "$lib/skills-api";

/**
 * Reads the watched folders again and reloads the page's lists. The page does
 * not poll, so this shows a skill folder added, moved or renamed while it is open.
 * The server also drops its cached index, which the chat's skill ranking reads.
 */
export function RefreshSkillsButton({ onRefreshed }: { onRefreshed: () => void }) {
  const s = useSettingsText();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const refresh = async () => {
    setBusy(true);
    setError("");
    try {
      // On a failed call the cached list is all a reload would show, so keep it and say why.
      const reply = await skillsApi.refresh();
      if (reply.ok) onRefreshed();
      else setError(reply.error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-0.5">
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={refresh}>
        <RotateCw aria-hidden="true" className={busy ? "animate-spin" : undefined} />
        {s("Refresh")}
      </Button>
      <InfoPopover label={`${t("label-more-info")} (${s("Refresh")})`}>
        {t("help-refresh-skills")}
      </InfoPopover>
      {busy ? (
        <span
          role="status"
          className="ms-2 inline-flex items-center gap-1 text-xs text-muted-foreground"
        >
          <Loader className="size-3 animate-spin" aria-hidden="true" />
          {s("Refreshing…")}
        </span>
      ) : null}
      {error ? (
        <span role="alert" className="ms-2 text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </span>
  );
}
