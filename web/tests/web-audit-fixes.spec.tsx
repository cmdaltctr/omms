import { beforeEach, describe, expect, it } from "bun:test";
import { installFetch, installReact, resetRender, settle, byType, text } from "./space-kit.tsx";

installReact();

const { fetchAPI } = await import("../src/lib/api.ts");
const { t } = await import("../src/lib/i18n/index.ts");
const { publishSettingsSnapshot } = await import("../src/lib/settings-api.ts");
const { createMemoryActions } = await import("../src/hooks/useMemoryActions.ts");
const { useMemorisations } = await import("../src/hooks/useMemorisations.ts");
const { useQuickImport, modelTestFor, forgetModelTest } =
  await import("../src/lib/components/memory/use-quick-import.ts");
const { KeysAccessSection, PasswordFields } =
  await import("../src/lib/components/settings/KeysAccessSection.tsx");
const { ApiTokensTable } = await import("../src/lib/components/settings/ApiTokensTable.tsx");
const { SettingsConfirmDialog } =
  await import("../src/lib/components/settings/SettingsConfirmDialog.tsx");
const { Button } = await import("../src/lib/components/ui/button.tsx");
const { useSettingsSnapshot } = await import("../src/hooks/useSettingsSnapshot.ts");

describe("Task 4.5 Web UI fixes", () => {
  beforeEach(() => {
    resetRender();
    forgetModelTest();
    (globalThis as Record<string, unknown>).window = {
      __OMMS_TOKEN__: "tok",
      location: { hostname: "127.0.0.1" },
    };
  });

  it("fetchAPI returns { success: false } on HTTP error or invalid JSON and honours caller signal", async () => {
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        new Response("Bad Gateway", { status: 502 })) as unknown as typeof fetch;
      const badHttp = await fetchAPI("/api/test");
      expect(badHttp.success).toBe(false);
      expect(badHttp.error).toContain("502");

      globalThis.fetch = (async (_url, init) => {
        expect(init?.signal?.aborted).toBe(true);
        throw new Error("aborted");
      }) as unknown as typeof fetch;
      const ac = new AbortController();
      ac.abort("stop");
      const aborted = await fetchAPI("/api/test", { signal: ac.signal });
      expect(aborted.success).toBe(false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("t() treats $ sequences in params literally", () => {
    const out = t("chat-selected-count", { count: "$& $$ $1" });
    expect(out).toBe("$& $$ $1 selected");
  });

  it("loadSettingsSnapshot coalesces concurrent mounted card reads into one GET /api/settings", async () => {
    const requests = installFetch(() => ({
      body: { revision: "rev-1", settings: {}, secrets: {}, effective: {} },
    }));
    function Pair() {
      const a = useSettingsSnapshot();
      const b = useSettingsSnapshot();
      return (
        <span>
          {String(Boolean(a.snapshot))}:{String(Boolean(b.snapshot))}
        </span>
      );
    }
    const nodes = await settle(<Pair />, [Pair]);
    expect(requests.filter((r) => r.path === "/api/settings")).toHaveLength(1);
    expect(text(nodes)).toContain("true:true");
  });

  it("createMemoryActions.bulkDelete checks endpoint errors and keeps failed IDs selected", async () => {
    (globalThis as Record<string, unknown>).confirm = () => true;
    const origFetch = globalThis.fetch;
    const selectedHistory: Set<string>[] = [];
    try {
      globalThis.fetch = (async (url) => {
        if (String(url).includes("/api/prompts/bulk-delete")) {
          return new Response(JSON.stringify({ success: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ success: false, error: "locked" }), { status: 423 });
      }) as unknown as typeof fetch;
      const actions = createMemoryActions({
        addContent: "",
        addTag: "",
        addType: "",
        addTags: "",
        editId: "",
        selectedIds: new Set(["prompt_1", "mem_1"]),
        migrationConfirmed: false,
        setAddContent: () => {},
        setAddTags: () => {},
        setAddType: () => {},
        setEditOpen: () => {},
        setSelected: (next) => selectedHistory.push(next),
        setMigrationNeeded: () => {},
        setMigrationConfirmed: () => {},
        loadMemories: async () => {},
        loadStats: async () => {},
      });
      await actions.bulkDelete();
      expect(selectedHistory).toHaveLength(1);
      expect([...selectedHistory[0]!]).toEqual(["mem_1"]);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("useMemorisations.search ignores stale replies when a newer search starts", async () => {
    const resolvers: Array<(value: Response) => void> = [];
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = (() =>
        new Promise<Response>((resolve) => {
          resolvers.push(resolve);
        })) as unknown as typeof fetch;

      let state: ReturnType<typeof useMemorisations> | undefined;
      function Probe() {
        state = useMemorisations([]);
        return <span>{state.recall.kind === "done" ? state.recall.query : state.recall.kind}</span>;
      }
      await settle(<Probe />, [Probe]);
      const p1 = state!.search("first query");
      const p2 = state!.search("second query");

      resolvers[1]!(
        new Response(JSON.stringify({ success: true, data: { matches: [] } }), { status: 200 })
      );
      await p2;
      resolvers[0]!(
        new Response(JSON.stringify({ success: true, data: { matches: [{ id: "old" }] } }), {
          status: 200,
        })
      );
      await p1;
      const nodes = await settle(<Probe />, [Probe]);
      expect(text(nodes)).toBe("second query");
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("useQuickImport clears cached external API test results when settings snapshot updates", async () => {
    installFetch((req) => {
      if (req.path === "/api/settings/external-api/test") {
        return { body: { ok: false, error: "bad key" } };
      }
      return { body: { ok: true } };
    });
    let hook: ReturnType<typeof useQuickImport> | undefined;
    function Probe() {
      hook = useQuickImport({
        draft: {
          scope: "all",
          project: "",
          from: "",
          to: "",
          memories: true,
          profile: false,
          skills: false,
          force: false,
          hosts: {
            pi: {
              enabled: true,
              modelChoice: "external",
              selection: { mode: "all", excluded: new Set() },
            },
            opencode: {
              enabled: false,
              modelChoice: "external",
              selection: { mode: "all", excluded: new Set() },
            },
            "claude-code": {
              enabled: false,
              modelChoice: "external",
              selection: { mode: "all", excluded: new Set() },
            },
            antigravity: {
              enabled: false,
              modelChoice: "external",
              selection: { mode: "all", excluded: new Set() },
            },
          },
        } as never,
        keepLists: () => {},
        runs: {} as never,
        jobs: {
          job: null,
          submitting: { current: false },
          mounted: { current: true },
          setError: () => {},
          post: async () => ({ id: "j1", state: "done" }) as never,
        } as never,
        modelKey: "k1",
        button: "Import new chats",
      });
      return <span>{hook.modelTest.state}</span>;
    }
    await settle(<Probe />, [Probe]);
    await hook!.start(["pi"]);
    expect(modelTestFor("k1").state).toBe("failed");

    publishSettingsSnapshot({ revision: "r2", settings: {} });
    expect(modelTestFor("k1").state).toBe("untested");
  });

  it("KeysAccessSection reloads settings snapshot after revoking a token", async () => {
    const requests = installFetch((req) => {
      if (req.path === "/api/web/status") return { body: { isLocal: true } };
      if (req.path === "/api/settings/tokens") {
        return {
          body: {
            tokens: [{ id: "t1", name: "ci", createdAt: 0, expiresAt: null, lastUsedAt: null }],
          },
        };
      }
      if (req.path === "/api/settings") {
        return {
          body: {
            revision: "r1",
            secrets: {},
            effective: {},
            access: {
              host: "127.0.0.1",
              authEnabled: true,
              tokenAvailable: true,
              embeddingApiUrl: null,
              authUsername: null,
              configTokenIgnored: false,
            },
          },
        };
      }
      return { body: { ok: true } };
    });

    const own = [KeysAccessSection, ApiTokensTable, PasswordFields];
    let tree = await settle(<KeysAccessSection />, own);
    const revokeBtn = byType(tree, Button).find((n) => text(n.props.children).trim() === "Revoke")!;
    revokeBtn.props.onClick();
    tree = await settle(<KeysAccessSection />, own);
    const beforeCount = requests.filter((r) => r.path === "/api/settings").length;
    await byType(tree, SettingsConfirmDialog)[0]!.props.onConfirm();
    const afterCount = requests.filter((r) => r.path === "/api/settings").length;
    expect(afterCount).toBe(beforeCount + 1);
  });
});
