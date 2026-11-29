import { Button } from "$lib/components/ui/button";
import { Checkbox } from "$lib/components/ui/checkbox";
import { Select } from "$lib/components/ui/select";
import { externalApiOnly, hostLabel, type WebHost } from "$lib/host-label";
import { useSettingsText } from "$lib/i18n/settings";
import { formatDate } from "$lib/format";
import { ImportSourcePicker } from "../settings/ImportSourcePicker";
import {
  emptySelection,
  membership,
  selectableCount,
  selectedCount,
  toggleSession,
} from "./import-draft";
import { importField } from "./ImportOptions";
import type { HostDraft, ImportDraft, Readiness, SessionRow } from "./import-types";

export function HostSessionSelection({
  host,
  draft,
  readiness,
  modelState,
  advanced,
  listing,
  onChange,
  onList,
}: {
  host: WebHost;
  draft: ImportDraft;
  readiness: Readiness | null;
  modelState: string;
  advanced: boolean;
  listing: boolean;
  onChange: (patch: Partial<HostDraft>) => void;
  onList: (offset: number, refresh: boolean) => void;
}) {
  const s = useSettingsText();
  const child = draft.hosts[host];
  const page = child.page;
  const outdated = page && child.listedWith !== membership(draft, host);
  const total = selectableCount(draft, host);
  const selected = (row: SessionRow) =>
    child.selection.mode === "all"
      ? !child.selection.excluded.has(row.key)
      : child.selection.picked.has(row.key);
  const via = {
    recorded: s("recorded"),
    mapped: s("mapped"),
    worktree: s("project root"),
    unresolved: s("missing"),
  };
  const piBlocked = host === "pi" && readiness?.piReader.available === false;
  return (
    <section
      hidden={!child.enabled}
      aria-label={hostLabel(host)}
      className="space-y-3 rounded-lg border border-border p-3 min-w-0"
    >
      <h3 className="text-subsection-title font-semibold">{hostLabel(host)}</h3>
      <p className="text-xs text-muted-foreground">
        {s("Source")}:{" "}
        <bdi dir="ltr" className="break-all">
          {child.source?.displayPath ?? page?.source.displayPath ?? s("default location")}
        </bdi>
      </p>
      {piBlocked && (
        <p role="alert">
          {s(
            readiness?.piReader.reason ??
              "Pi session reader is unavailable. Fix the reader or deselect Pi."
          )}
        </p>
      )}
      {externalApiOnly(host) && (
        <p className="text-xs text-muted-foreground">
          {host === "claude-code" && readiness?.claudeCode && (
            <>
              {s("Claude Code transcripts")}:{" "}
              <bdi dir="ltr" className="font-mono break-all">
                {readiness.claudeCode.defaultRoot}
              </bdi>{" "}
              ({s(readiness.claudeCode.defaultRootFound ? "found" : "not found")}).{" "}
            </>
          )}
          {s("{host} imports always use the external API.").replace("{host}", hostLabel(host))}
        </p>
      )}
      <div hidden={!advanced}>
        <ImportSourcePicker host={host} onChoose={(source) => onChange({ source })} />
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={listing || piBlocked}
        onClick={() => onList(0, true)}
      >
        {s(page ? "Refresh list" : "List sessions")}
      </Button>
      {outdated && (
        <p role="status" className="text-sm">
          {s("Options changed. Refresh the session list first.")}
        </p>
      )}
      {page && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span role="status">
              {s("Selected")}: {selectedCount(draft, host)} / {total}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={total === 0}
              onClick={() => onChange({ selection: { mode: "all", excluded: new Set() } })}
            >
              {s("Select all matching")} ({total})
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onChange({ selection: emptySelection() })}
            >
              {s("Clear selection")}
            </Button>
          </div>
          <div className="max-w-full overflow-x-auto">
            <table className="w-full text-start text-sm">
              <thead>
                <tr className="text-muted-foreground">
                  {["Select", "Created", "Session", "Project directory", "Resolved by"].map(
                    (label) => (
                      <th key={label} className="p-1">
                        {s(label)}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {page.rows.map((row) => (
                  <tr key={row.key} className="border-t border-border">
                    <td className="p-1">
                      <Checkbox
                        aria-label={`${hostLabel(host)}: ${s("Select")} ${row.sessionId ?? row.key}`}
                        checked={row.selectable && selected(row)}
                        disabled={!row.selectable}
                        onCheckedChange={() =>
                          onChange({ selection: toggleSession(child.selection, row) })
                        }
                      />
                    </td>
                    <td className="p-1 whitespace-nowrap">
                      {row.createdAt ? formatDate(row.createdAt) : "—"}
                    </td>
                    <td className="p-1 font-mono text-xs">
                      <bdi dir="ltr">{row.sessionId ?? row.key}</bdi>
                      {row.title && (
                        <span className="ms-2 font-sans">
                          <bdi>{row.title}</bdi>
                        </span>
                      )}
                      {row.handled && (
                        <span className="ms-2 rounded border border-border px-1 font-sans text-muted-foreground">
                          {s("Handled")}
                        </span>
                      )}
                    </td>
                    <td className="p-1 font-mono text-xs break-all">
                      <bdi dir="ltr">{row.directory ?? row.recordedDirectory ?? "—"}</bdi>
                    </td>
                    <td className="p-1">{via[row.via]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {page.total === 0 && <p className="text-sm">{s("No sessions match.")}</p>}
            {(page.hiddenHandled ?? 0) > 0 && (
              <p role="status" className="text-sm text-muted-foreground">
                {s("Handled sessions hidden")}: {page.hiddenHandled}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={listing || page.offset === 0}
              onClick={() => onList(Math.max(0, page.offset - 50), false)}
            >
              {s("Previous")}
            </Button>
            <span>
              {page.total ? page.offset + 1 : 0}–{Math.min(page.offset + 50, page.total)} /{" "}
              {page.total}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={listing || page.offset + 50 >= page.total}
              onClick={() => onList(page.offset + 50, false)}
            >
              {s("Next")}
            </Button>
          </div>
        </div>
      )}
      <label className="block text-sm">
        {s("Import model")}
        <div dir="ltr">
          <Select
            id={`import-model-${host}`}
            aria-label={s("Import model")}
            className={importField}
            value={child.modelChoice}
            onChange={(event) => onChange({ modelChoice: event.target.value })}
          >
            {!externalApiOnly(host) &&
              readiness?.opencode.models.map((model) => (
                <option
                  key={`${model.provider}/${model.model}`}
                  value={`${model.provider}/${model.model}`}
                >
                  {model.name} ({model.provider}/{model.model})
                </option>
              ))}
            <option value="external">
              {s("Saved external API")}
              {readiness && readiness.external.state !== "ready" ? ` (${s("not ready")})` : ""}
            </option>
          </Select>
        </div>
      </label>
      {/* Only an OpenCode that is set up can run its signed-in model elsewhere. */}
      {host === "opencode" &&
        readiness &&
        !readiness.opencode.available &&
        readiness.defaultSourceFound?.opencode !== false && (
          <p className="text-xs text-muted-foreground">
            {s(
              "An import with an OpenCode signed-in model runs from the terminal or with /memory-import-opencode-history in OpenCode."
            )}
          </p>
        )}
      {modelState && <p className="text-xs text-muted-foreground">{modelState}</p>}
    </section>
  );
}
