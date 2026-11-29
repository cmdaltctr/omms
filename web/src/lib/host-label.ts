import { HOST_INFO, isMemoryHost, type MemoryHost } from "$shared/hosts";

export type WebHost = MemoryHost;

/** The host's display name on the Settings page. Product names are not translated. */
export function hostLabel(host: WebHost): string {
  return HOST_INFO[host].label;
}

/** The host has no backfill model of its own: its imports and backfill use the external API only. */
export function externalApiOnly(host: WebHost): boolean {
  return HOST_INFO[host].backfillModelKey === null;
}

/** A host id from the server as its display name; an unknown id is shown as sent. */
export function hostName(host: string): string {
  return isMemoryHost(host) ? HOST_INFO[host].label : host;
}
