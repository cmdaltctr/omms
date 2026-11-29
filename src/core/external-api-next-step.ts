import type { HostFacts } from "./host-setup.js";

// The `setup` next step for a host whose capture runs only through the external API
// (Claude Code and Antigravity). Each adapter passes its own new-session sentence.

/** The new-session sentence when this run changed the host, then the External API note. */
export function externalApiNextStep(facts: HostFacts, newSession: string): string {
  const capture = facts.captureReady
    ? ""
    : `Capture needs the external API: fill in the External API card at ${facts.settingsUrl}`;
  return [facts.changed ? newSession : "", capture].filter(Boolean).join(" ");
}
