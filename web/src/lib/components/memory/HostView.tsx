import { useSettingsText } from "$lib/i18n/settings";
import { hostLabel, type WebHost } from "$lib/host-label";
import { AntigravityNotice } from "./AntigravityNotice";
import { DirectoryMapsSection } from "./DirectoryMapsSection";
import { HostSettings } from "./HostSettings";
import { HostStatusHeader } from "./HostStatusHeader";
import { ImportSection } from "./ImportSection";
import { MemorySwitcher } from "./MemorySwitcher";
import { WriteHealthStrip } from "./WriteHealthStrip";
import type { HostStatuses } from "./use-host-statuses";

/** `/memory/<host>`: only that host's state, sessions and settings, under a switcher. */
export function HostView({ host, statuses }: { host: WebHost; statuses: HostStatuses }) {
  const s = useSettingsText();
  const notSetUp = !statuses.input(host).setUp;
  return (
    <div className="space-y-6">
      <MemorySwitcher current={host} statuses={statuses} />
      <WriteHealthStrip />
      {/* Antigravity hooks cannot show the first-run notice in a chat, so it shows here. */}
      {host === "antigravity" && <AntigravityNotice />}
      <HostStatusHeader host={host} statuses={statuses} />
      {notSetUp ? (
        <p className="text-sm text-muted-foreground">
          {`${hostLabel(host)}: ${s("OMMS did not find this host's chat history on this computer. Install the host and use it once, then reload this page.")}`}
        </p>
      ) : (
        <>
          {/* Keyed by host: Customise options and the draft belong to one host. */}
          <ImportSection key={host} host={host} statuses={statuses} />
          <DirectoryMapsSection
            hosts={[host]}
            saved={false}
            title="Sessions that need a folder"
            anchorId="host-unresolved"
          />
          <HostSettings host={host} backfill={statuses.backfill} />
        </>
      )}
    </div>
  );
}
