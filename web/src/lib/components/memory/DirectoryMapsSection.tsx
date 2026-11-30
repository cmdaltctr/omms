import { useEffect, useRef, useState } from "react";
import { useDirectoryMapConfirm } from "@/hooks/useDirectoryMapConfirm";
import {
  beginSettingsRead,
  createLatestGate,
  loadSettingsSnapshot,
  onSettingsSnapshot,
  publishSettingsSnapshot,
  reloadSettingsSnapshot,
  settingsRequest,
  SettingsRequestError,
} from "$lib/settings-api";
import { mapsToSave, type MapDecision } from "$lib/external-api-settings";
import { useSettingsText } from "$lib/i18n/settings";
import type { WebHost } from "$lib/host-label";
import { HOSTS } from "$shared/hosts";
import {
  confirmedEdits,
  countConfirmedActions,
  ignorableRows,
  ignoreAllList,
  recoveryNotice,
  type DirectoryMapReview,
  type DirectoryMapsSnapshot as Snapshot,
  type DirectoryMapsView as View,
  type SuggestedDirectory as Suggested,
  type UnresolvedAction,
} from "$lib/directory-maps";
import { localSmartResolve, resolveWithAiFallback } from "$lib/directory-maps-api";
import { DirectoryMapIgnoredList } from "./DirectoryMapIgnoredList";
import { DirectoryMapAiFallbackToggle, DirectoryMapSavedList } from "./DirectoryMapSavedList";
import { DirectoryMapHost } from "../settings/DirectoryMapHost";
import { DirectoryMapReviewDialog } from "../settings/DirectoryMapReviewDialog";
import { IgnoreAllDialog } from "../settings/IgnoreAllDialog";
import { ReadOnlyNote } from "../settings/ReadOnlyNote";

const ALL_HOSTS = HOSTS;
const LOADING = "The list is still loading. Try again in a moment.";

/**
 * The Directory maps card. The Shared view shows the saved maps and ignored
 * directories (`hosts` empty); a host view shows only that host's unresolved
 * directories (`saved` off) and opens them.
 */
export function DirectoryMapsSection({
  hosts = ALL_HOSTS,
  saved = true,
  title,
  anchorId,
}: {
  hosts?: readonly WebHost[];
  saved?: boolean;
  title?: string;
  anchorId?: string;
} = {}) {
  const s = useSettingsText();
  const confirms = useDirectoryMapConfirm();
  const [ignoringAll, setIgnoringAll] = useState<{ host: WebHost; rows: Suggested[] }>();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [view, setView] = useState<View>();
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [decisions, setDecisions] = useState<Record<string, MapDecision>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [resolvingHost, setResolvingHost] = useState<WebHost>();
  const [pending, setPending] = useState<{
    host: WebHost;
    review: DirectoryMapReview;
    aiNotice: string;
  }>();
  const [reviewError, setReviewError] = useState("");
  const [refreshNeeded, setRefreshNeeded] = useState<"saved" | "conflict">();
  const saving = useRef(false);
  const mounted = useRef(true);
  const loadGate = useRef(createLatestGate());
  // A save elsewhere publishes a newer revision; refresh before building on it.
  const viewRevision = useRef<string | undefined>(undefined);
  const load = () => {
    const isLatest = loadGate.current.begin();
    return settingsRequest<View>("/api/settings/import-maps")
      .then((value) => {
        if (!mounted.current || !isLatest()) return;
        setView(value);
        setRemoved(new Set());
        setDecisions({});
      })
      .catch((error: Error) => {
        if (mounted.current && isLatest()) setMessage(error.message);
      });
  };
  useEffect(() => {
    const currentLoadGate = loadGate.current;
    mounted.current = true;
    let active = true;
    const read = beginSettingsRead();
    void loadSettingsSnapshot<Snapshot>()
      .then((value) => {
        if (!active || !read.isCurrent()) return;
        viewRevision.current = value.revision;
        setSnapshot(value);
      })
      .catch((error: Error) => {
        if (active) setMessage(error.message);
      });
    void load();
    const unsubscribe = onSettingsSnapshot((value) => {
      if (!active) return;
      const next = value as Snapshot;
      setSnapshot(next);
      if (next.revision === viewRevision.current) return;
      viewRevision.current = next.revision;
      // Keep drafts and pending removals; only the server's lists change.
      void settingsRequest<View>("/api/settings/import-maps")
        .then((nextView) => {
          if (active && viewRevision.current === next.revision) setView(nextView);
        })
        .catch(() => {});
    });
    return () => {
      active = false;
      mounted.current = false;
      currentLoadGate.begin();
      unsubscribe();
    };
  }, []);
  const readOnly = snapshot?.readOnly === true;
  const aiFallback =
    snapshot?.settings?.smartResolveAiFallback?.globalValue === true ||
    snapshot?.settings?.smartResolveAiFallback?.value === true;

  function toggleAiFallback(enabled: boolean) {
    if (!ready() || readOnly) return;
    void saveNow(
      { smartResolveAiFallback: enabled },
      enabled
        ? "AI fallback enabled for unmatched folders in Smart resolve."
        : "AI fallback disabled for Smart resolve.",
      "AI fallback setting could not be saved. Try again."
    );
  }

  function smartResolve(host: WebHost, rows: Suggested[]) {
    if (saving.current || refreshNeeded || resolvingHost) return;
    setReviewError("");
    const local = localSmartResolve(rows, decisions);
    if (!aiFallback || !local.unmatched.length) {
      setPending({ host, review: local.review, aiNotice: "" });
      return;
    }
    setResolvingHost(host);
    void resolveWithAiFallback(host, rows, decisions, local).then((res) => {
      if (!mounted.current) return;
      setResolvingHost(undefined);
      setPending({ host, review: res.review, aiNotice: res.aiNotice ? s(res.aiNotice) : "" });
    });
  }
  function decide(row: Suggested, target: string) {
    setDecisions((previous) => ({
      ...previous,
      [row.directory]: { directory: row.directory, target },
    }));
  }
  const savedMaps = () => snapshot?.settings?.importPathMaps?.globalValue ?? view?.saved ?? [];
  const ignoredList = () => view?.ignored ?? [];

  function ready(): boolean {
    if (snapshot && view && !saving.current && !refreshNeeded) return true;
    if (!saving.current && !refreshNeeded) setMessage(LOADING);
    return false;
  }
  async function saveNow(
    edits: Record<string, unknown>,
    done: string,
    failed: string
  ): Promise<string | undefined> {
    if (!snapshot || !ready()) return LOADING;
    saving.current = true;
    setBusy(true);
    try {
      await settingsRequest("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ edits, revision: snapshot.revision }),
      });
    } catch (error) {
      const conflict = error instanceof SettingsRequestError && error.status === 409;
      try {
        if (!conflict) {
          const reason = error instanceof Error ? error.message : "";
          const translated = s(failed);
          const text = reason ? `${translated} ${reason}` : translated;
          setMessage(text);
          await reloadSettingsSnapshot<Snapshot>();
          return text;
        }
        let failure = "Settings changed elsewhere. Check the list and try again.";
        setMessage(failure);
        try {
          await refreshReview();
        } catch {
          setRefreshNeeded("conflict");
          failure =
            "Settings changed elsewhere and could not be refreshed. Refresh the list, then try again.";
          setMessage(failure);
        }
        return failure;
      } finally {
        saving.current = false;
        setBusy(false);
      }
    }
    setMessage(done);
    try {
      await refreshReview();
    } catch {
      setRefreshNeeded("saved");
      setMessage(
        "Saved, but the list could not be refreshed. Refresh the list without saving again."
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
    return undefined;
  }
  function saveRemovals() {
    if (!ready()) return;
    const maps = view?.saved ?? [];
    const edits = mapsToSave(maps, removed);
    confirms.askRemovals(maps, edits, async () => {
      const failure = await saveNow(
        { importPathMaps: edits },
        "Saved. Removed maps stop applying at the next import or backfill run.",
        "Removals could not be saved. Try again."
      );
      if (failure === undefined) setRemoved(new Set());
      return failure;
    });
  }
  function ignore(row: Suggested) {
    if (!ready()) return;
    confirms.askIgnore(row.directory, () =>
      saveNow(
        { importIgnoredDirectories: [...new Set([...ignoredList(), row.directory])] },
        "Ignored. The directory stays unimported.",
        "The directory could not be ignored. Try again."
      )
    );
  }
  function ignoreAll() {
    if (!ignoringAll) return;
    const { rows } = ignoringAll;
    void saveNow(
      { importIgnoredDirectories: ignoreAllList(ignoredList(), rows) },
      "Ignored. The directories stay unimported.",
      "The directories could not be ignored. Try again."
    ).then((failure) => {
      // A failed or refused save keeps the dialog open, with the reason on the page.
      if (failure === undefined) setIgnoringAll(undefined);
    });
  }
  function restore(directory: string) {
    if (!ready()) return;
    confirms.askRestore(directory, () =>
      saveNow(
        { importIgnoredDirectories: ignoredList().filter((item) => item !== directory) },
        "Restored. The directory shows again in each host list that reported it.",
        "The directory could not be restored. Try again."
      )
    );
  }
  async function refreshReview() {
    const [nextSnapshot, nextView] = await Promise.all([
      settingsRequest<Snapshot>("/api/settings"),
      settingsRequest<View>("/api/settings/import-maps"),
    ]);
    viewRevision.current = nextSnapshot.revision;
    publishSettingsSnapshot(nextSnapshot);
    setView(nextView);
    setRefreshNeeded(undefined);
  }
  async function recoverRefresh() {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    const wasSaved = refreshNeeded === "saved";
    let ok: boolean;
    try {
      await refreshReview();
      ok = true;
    } catch {
      ok = false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
    const notice = recoveryNotice(wasSaved, Boolean(pending), ok);
    if (notice.target === "review") setReviewError(notice.text);
    else setMessage(notice.text);
  }
  async function confirm(
    ticked: Set<string>,
    unresolvedActions: Record<string, UnresolvedAction> = {}
  ) {
    if (!snapshot || !view || !pending || saving.current || refreshNeeded) return;
    const edits = confirmedEdits(
      savedMaps(),
      ignoredList(),
      pending.review,
      ticked,
      unresolvedActions
    );
    if (!edits.importPathMaps && !edits.importIgnoredDirectories) return;
    saving.current = true;
    setBusy(true);
    setReviewError("");
    try {
      await settingsRequest("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ edits, revision: snapshot.revision }),
      });
    } catch (error) {
      const conflict = error instanceof SettingsRequestError && error.status === 409;
      setReviewError(
        conflict
          ? "Settings changed elsewhere. Review these maps and confirm again."
          : "Maps could not be saved. Review the targets and confirm again."
      );
      if (conflict) {
        try {
          await refreshReview();
        } catch {
          setRefreshNeeded("conflict");
          setReviewError(
            "Settings changed elsewhere and could not be refreshed. Refresh the list before confirming again."
          );
        }
      }
      saving.current = false;
      setBusy(false);
      return;
    }
    // Retire global source decisions only after persistence succeeds.
    const sources = new Set([
      ...ticked,
      ...Object.entries(unresolvedActions)
        .filter(([, action]) => action.kind === "ignore" || action.target.trim().length > 0)
        .map(([source]) => source),
    ]);
    setDecisions((previous) =>
      Object.fromEntries(Object.entries(previous).filter(([source]) => !sources.has(source)))
    );
    setRemoved((previous) => new Set([...previous].filter((source) => !sources.has(source))));
    setView((previous) =>
      previous
        ? {
            ...previous,
            saved: edits.importPathMaps ?? previous.saved,
            ignored: edits.importIgnoredDirectories ?? previous.ignored,
          }
        : previous
    );
    setPending(undefined);
    const { mapCount, ignoreCount } = countConfirmedActions(
      pending.review,
      ticked,
      unresolvedActions
    );
    setMessage(
      `${s("Saved maps")}: ${mapCount} · ${s("Ignored directories")}: ${ignoreCount}. ${s("They apply to the next import or backfill run. No sessions were imported.")}`
    );
    try {
      await refreshReview();
    } catch {
      setRefreshNeeded("saved");
      setMessage(
        "Maps were saved, but the list could not be refreshed. Refresh the list without saving again."
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <section
      id={anchorId ?? "directory-maps"}
      className="space-y-3 rounded-xl border border-border bg-card p-4"
      aria-label={s(title ?? "Resolve missing project folders")}
    >
      <h2 className="text-section-title font-semibold">
        {s(title ?? "Resolve missing project folders")}
      </h2>
      <p className="text-sm text-muted-foreground">
        {s(
          "A directory map links a recorded project folder to its current folder. Saved maps apply globally to every host at the next import or backfill run. Review changes before saving."
        )}
      </p>
      <p className="text-sm text-muted-foreground">
        {s(
          "Map a directory that was moved or deleted to the project it belongs to. A change applies to the next import or backfill run."
        )}
      </p>
      <ReadOnlyNote show={readOnly} />
      {saved && (
        <>
          <DirectoryMapAiFallbackToggle
            enabled={aiFallback}
            disabled={busy || readOnly || !!refreshNeeded || !snapshot}
            onChange={toggleAiFallback}
          />
          <DirectoryMapSavedList
            saved={view?.saved}
            removed={removed}
            busy={busy}
            saveDisabled={
              busy || readOnly || !!refreshNeeded || !snapshot || !view || removed.size === 0
            }
            onToggleRemove={(from) =>
              setRemoved((previous) => {
                const next = new Set(previous);
                if (next.has(from)) next.delete(from);
                else next.add(from);
                return next;
              })
            }
            onSaveRemovals={saveRemovals}
          />
          <DirectoryMapIgnoredList
            ignored={view?.ignored}
            restoreDisabled={busy || readOnly || !!refreshNeeded || !snapshot}
            onRestore={restore}
          />
        </>
      )}
      {hosts.map((host) => {
        const rows = view?.[host] ?? [];
        return (
          <DirectoryMapHost
            key={host}
            host={host}
            rows={rows}
            decisions={decisions}
            busy={busy || !!resolvingHost || !!refreshNeeded || !snapshot || !view}
            aiFallback={aiFallback}
            aiFallbackDisabled={readOnly}
            resolving={resolvingHost === host}
            onToggleAiFallback={toggleAiFallback}
            onDecide={decide}
            onResolve={() => void smartResolve(host, rows)}
            onIgnore={ignore}
            onIgnoreAll={() => setIgnoringAll({ host, rows: ignorableRows(rows) })}
            open={hosts.length === 1}
          />
        );
      })}
      {ignoringAll && (
        <IgnoreAllDialog
          host={ignoringAll.host}
          rows={ignoringAll.rows}
          busy={busy}
          onConfirm={ignoreAll}
          onCancel={() => setIgnoringAll(undefined)}
        />
      )}
      {pending && (
        <DirectoryMapReviewDialog
          host={pending.host}
          review={pending.review}
          knownProjects={view?.knownProjects ?? []}
          aiNotice={pending.aiNotice}
          busy={busy}
          canConfirm={!refreshNeeded}
          error={s(reviewError)}
          onRefresh={() => void recoverRefresh()}
          onClose={() => {
            if (!saving.current) setPending(undefined);
          }}
          onConfirm={(ticked, unresolvedActions) => void confirm(ticked, unresolvedActions)}
        />
      )}
      {refreshNeeded && !pending && (
        <button
          type="button"
          className="rounded border border-border px-3 py-1.5 text-sm"
          disabled={busy}
          onClick={() => void recoverRefresh()}
        >
          {s("Refresh list")}
        </button>
      )}
      {message && (
        <p role="status" className="text-sm">
          {s(message)}
        </p>
      )}
      {confirms.dialog}
    </section>
  );
}
