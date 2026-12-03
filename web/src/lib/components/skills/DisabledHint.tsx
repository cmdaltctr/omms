import type { ReactNode } from "react";
import { Tooltip } from "$lib/components/ui/tooltip";

/**
 * Explains why a control is disabled: a tooltip on a focusable wrapper, and the same text in a
 * screen-reader span with `id`. The control sets `aria-describedby={hint ? id : undefined}`.
 * With no hint the control renders as is.
 */
export function DisabledHint({
  hint,
  id,
  children,
}: {
  hint: string;
  id: string;
  children: ReactNode;
}) {
  if (!hint) return <>{children}</>;
  return (
    <>
      <Tooltip content={hint}>
        <span tabIndex={0} className="inline-flex">
          {children}
        </span>
      </Tooltip>
      <span id={id} className="sr-only">
        {hint}
      </span>
    </>
  );
}
