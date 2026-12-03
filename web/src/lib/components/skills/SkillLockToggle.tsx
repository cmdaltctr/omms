import { useId, useState } from "react";
import { Loader, Lock, LockOpen } from "lucide-react";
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
import { archiveReasonText } from "$lib/skills-api";
import { skillsArchiveApi } from "$lib/skills-archive-api";
import { fill } from "$lib/skills-model";
import { Callout } from "./Callout";
import { DisabledHint } from "./DisabledHint";

/**
 * Asks before it locks or unlocks one skill: what the change does, then Cancel or confirm.
 * Cancel sends nothing. A refusal shows here and the dialog stays open; a success closes it.
 */
export function LockDialog({
  name,
  next,
  onConfirm,
  onClose,
}: {
  name: string;
  /** The state the skill moves to. */
  next: boolean;
  onConfirm: () => Promise<string>;
  onClose: () => void;
}) {
  const s = useSettingsText();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const cancelHintId = useId();
  const confirmHintId = useId();
  const busyText = s(next ? "Locking…" : "Unlocking…");

  async function confirm() {
    setRunning(true);
    setError("");
    const failure = await onConfirm();
    setRunning(false);
    if (failure) setError(failure);
    else onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => (open || running ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <bdi>{fill(s(next ? "Lock {name}?" : "Unlock {name}?"), { name })}</bdi>
          </DialogTitle>
          <DialogDescription>
            {s(
              next
                ? "Archive all and Auto archive will skip this skill until you unlock it."
                : "Archive all and Auto archive can move this skill again."
            )}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <Callout tone="danger">
            <p role="alert">{error}</p>
          </Callout>
        ) : null}
        {running ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader className="size-4 animate-spin" aria-hidden="true" />
            {busyText}
          </p>
        ) : null}
        <DialogFooter>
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
          <DisabledHint hint={running ? busyText : ""} id={confirmHintId}>
            <Button
              type="button"
              disabled={running}
              aria-describedby={running ? confirmHintId : undefined}
              onClick={() => void confirm()}
            >
              {s(next ? "Lock" : "Unlock")}
            </Button>
          </DisabledHint>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Lock or unlock one unused skill. The button opens a confirm dialog first. After the server
 * agrees, the button shows the new state and `onChanged` reloads the list. A refusal keeps the
 * old state and says why.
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
  const [asking, setAsking] = useState(false);

  // Returns the refusal text, or "" when the server agreed.
  const apply = async (): Promise<string> => {
    const next = !shown;
    const reply = await (next ? skillsArchiveApi.lock(path) : skillsArchiveApi.unlock(path));
    if (!reply.ok) return archiveReasonText(reply.code, reply.error, s);
    setState({ from: locked, value: next });
    onChanged();
    return "";
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-pressed={shown}
        aria-label={fill(s(shown ? "Unlock {name}" : "Lock {name}"), { name })}
        onClick={() => setAsking(true)}
      >
        {shown ? <LockOpen aria-hidden="true" /> : <Lock aria-hidden="true" />}
        {s(shown ? "Unlock" : "Lock")}
      </Button>
      {asking ? (
        <LockDialog name={name} next={!shown} onConfirm={apply} onClose={() => setAsking(false)} />
      ) : null}
    </>
  );
}
