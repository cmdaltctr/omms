import { useEffect, useState } from "react";
import { Loader } from "lucide-react";
import { Button } from "$lib/components/ui/button";
import { useSettingsText } from "$lib/i18n/settings";
import { settingsRequest } from "$lib/settings-api";
import { Callout } from "../skills/Callout";

type Notices = { firstRun: string[] | null };

/**
 * Antigravity's first-run notice. Its hooks can only add text to the model's
 * context, so the notice shows here until the user dismisses it. The server
 * sends the lines while the notice is not dismissed, and null after. A failed
 * read shows nothing.
 */
export function AntigravityNotice() {
  const s = useSettingsText();
  const [lines, setLines] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    settingsRequest<Notices>("/api/antigravity/notices")
      .then((reply) => {
        if (active && Array.isArray(reply.firstRun) && reply.firstRun.length > 0)
          setLines(reply.firstRun);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  if (!lines) return null;

  async function dismiss() {
    setBusy(true);
    setError("");
    try {
      await settingsRequest<{ ok: true }>("/api/antigravity/notices/dismiss", { method: "POST" });
      setLines(null);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Callout tone="info">
      <p className="font-medium">{s("First-run notice")}</p>
      {lines.map((line, index) => (
        <p key={index} className="break-words">
          {line}
        </p>
      ))}
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void dismiss()}
        >
          {busy && <Loader className="animate-spin" aria-hidden="true" />}
          {s("Dismiss")}
        </Button>
        {busy && (
          <span role="status" className="text-xs text-muted-foreground">
            {s("Dismissing…")}
          </span>
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive-label">
            {error}
          </p>
        )}
      </div>
    </Callout>
  );
}
