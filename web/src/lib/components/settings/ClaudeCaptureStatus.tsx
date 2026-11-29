import { hostLabel, type WebHost } from "$lib/host-label";
import { useSettingsText } from "$lib/i18n/settings";

/** `effective["claude-code"]` from `/api/settings`. */
export type ClaudeCaptureState = { ready: boolean; mode?: string; issues?: string[] };

/**
 * Capture status of a host with no host model setting (Claude Code, Antigravity):
 * capture and profile learning use the external API, and are off until it is complete.
 */
export function ClaudeCaptureStatus({
  status,
  host = "claude-code",
}: {
  status?: ClaudeCaptureState;
  host?: WebHost;
}) {
  const s = useSettingsText();
  const name = hostLabel(host);
  return (
    <div className="space-y-1 rounded-lg border border-border p-3">
      <h3 className="text-subsection-title font-semibold">{name}</h3>
      {status?.ready === true && (
        <p className="text-xs text-muted-foreground">
          {s("{host} capture uses the external API.").replace("{host}", name)}
        </p>
      )}
      {status?.ready === false && (
        <div role="alert" className="space-y-1 text-xs">
          <p className="text-amber-600">
            {s("{host} capture is off. Complete the external API settings.").replace(
              "{host}",
              name
            )}
          </p>
          {(status.issues ?? []).length > 0 && (
            <p>
              {s("Missing settings")}: {(status.issues ?? []).map((issue) => s(issue)).join("; ")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
