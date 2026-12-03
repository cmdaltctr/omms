import { useState } from "react";
import { Loader, Lock, LockOpen } from "lucide-react";
import { Button } from "$lib/components/ui/button";
import { useSettingsText } from "$lib/i18n/settings";
import { archiveReasonText } from "$lib/skills-api";
import { skillsArchiveApi } from "$lib/skills-archive-api";
import { fill } from "$lib/skills-model";

/**
 * Lock or unlock one unused skill. The button shows the new state as soon as
 * the server agrees, then `onChanged` reloads the list. A refusal keeps the old
 * state and says why.
 */
export function SkillLockToggle({
  name,
  path,
  locked,
  onChanged,
}: {
  name: string;
  path: string;
  locked: boolean;
  onChanged: () => void;
}) {
  const s = useSettingsText();
  // The server's value wins whenever it changes; until then, show the last answer.
  const [state, setState] = useState({ from: locked, value: locked });
  if (state.from !== locked) setState({ from: locked, value: locked });
  const shown = state.from === locked ? state.value : locked;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const toggle = async () => {
    const next = !shown;
    setBusy(true);
    setError("");
    const reply = await (next ? skillsArchiveApi.lock(path) : skillsArchiveApi.unlock(path));
    setBusy(false);
    if (!reply.ok) {
      setError(archiveReasonText(reply.code, reply.error, s));
      return;
    }
    setState({ from: locked, value: next });
    onChanged();
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-pressed={shown}
        aria-label={fill(s(shown ? "Unlock {name}" : "Lock {name}"), { name })}
        disabled={busy}
        onClick={toggle}
      >
        {shown ? <LockOpen aria-hidden="true" /> : <Lock aria-hidden="true" />}
        {s(shown ? "Unlock" : "Lock")}
      </Button>
      {busy ? (
        <span role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader className="size-3.5 animate-spin" aria-hidden="true" />
          {s(shown ? "Unlocking…" : "Locking…")}
        </span>
      ) : null}
      {error ? (
        <p role="alert" className="basis-full text-xs text-destructive-label">
          {error}
        </p>
      ) : null}
    </>
  );
}
