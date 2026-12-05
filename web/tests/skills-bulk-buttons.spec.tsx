import { beforeEach, describe, expect, it } from "bun:test";
import {
  allText,
  byText,
  byType,
  installFetch,
  installReact,
  resetRender,
  settle,
} from "./space-kit.tsx";

installReact();

const { UnusedSkills } = await import("../src/lib/components/skills/UnusedSkills.tsx");
const { UnusedSkillRow } = await import("../src/lib/components/skills/UnusedSkillRow.tsx");
const { BulkArchiveButtons } = await import("../src/lib/components/skills/BulkArchiveButtons.tsx");
const { RefreshSkillsButton } =
  await import("../src/lib/components/skills/RefreshSkillsButton.tsx");
const { SkillsSections } = await import("../src/lib/components/skills/SkillsSections.tsx");
const { ArchiveAllDialog } = await import("../src/lib/components/skills/ArchiveAllDialog.tsx");
const { AutoArchiveDialog } = await import("../src/lib/components/skills/AutoArchiveDialog.tsx");
const { BulkWait, BulkSkillRows, BulkSkipped, BulkConfirmButton } =
  await import("../src/lib/components/skills/BulkArchiveParts.tsx");
const { AutoArchiveGroupCard } =
  await import("../src/lib/components/skills/AutoArchiveGroupCard.tsx");
const { BulkResultSummary } = await import("../src/lib/components/skills/BulkResultSummary.tsx");
const { DisabledHint } = await import("../src/lib/components/skills/DisabledHint.tsx");
const { Callout } = await import("../src/lib/components/skills/Callout.tsx");
const { InfoPopover } = await import("../src/lib/components/ui/info-popover.tsx");
const { Button } = await import("../src/lib/components/ui/button.tsx");
const { Input } = await import("../src/lib/components/ui/input.tsx");
const { Tooltip } = await import("../src/lib/components/ui/tooltip.tsx");
const { setLanguage } = await import("../src/lib/i18n/index.ts");

const own = [
  BulkWait,
  BulkSkillRows,
  BulkSkipped,
  BulkConfirmButton,
  AutoArchiveGroupCard,
  UnusedSkills,
  UnusedSkillRow,
  BulkArchiveButtons,
  RefreshSkillsButton,
  SkillsSections,
  ArchiveAllDialog,
  AutoArchiveDialog,
  BulkResultSummary,
  DisabledHint,
  Callout,
  InfoPopover,
  Button,
  Input,
  Tooltip,
];

const home = "/home/u/.agents/skills";
const folders = [
  { path: home, display: "~/.agents/skills", skills: 2, realSkills: 2, exists: true },
];
const row = (name: string, locked: boolean) => ({
  name,
  path: `${home}/${name}/SKILL.md`,
  notInWatchedFolder: false,
  uses: 0,
  failedTurns: 0,
  attention: 0,
  lastUsedAt: null,
  mode: "manual" as const,
  suggested: false,
  modified: false,
  lastAppliedAt: null,
  description: "",
  locked,
});

let calls: string[] = [];
const list = (skills = [row("s-rare", false), row("s-kept", true)]) => (
  <UnusedSkills
    skills={skills}
    folders={folders}
    period="the last 30 days"
    lastDays
    onOpen={() => {}}
    onArchive={() => {}}
    onDelete={() => {}}
    onLockChanged={() => {}}
    onBulk={(kind) => calls.push(kind)}
  />
);
type Tree = Awaited<ReturnType<typeof settle>>;
const info = (tree: Tree) =>
  byType(tree, "button").filter((b) =>
    String(b.props["aria-label"] ?? "").startsWith("What does this do?")
  );

// The "i" panel listens on the document; the other hooks here need no DOM.
const stubDocument = () =>
  Object.assign(globalThis, {
    document: {
      addEventListener: () => {},
      removeEventListener: () => {},
      documentElement: { clientWidth: 1000 },
    },
  });
// A language change writes to the document, so it runs before the stub exists.
const lang = (next: "en" | "zh" | "ar") => {
  delete (globalThis as { document?: unknown }).document;
  setLanguage(next);
  stubDocument();
};

beforeEach(() => {
  resetRender();
  calls = [];
  lang("en");
});

describe("Archive all and Auto archive buttons", () => {
  it("sit in the Unused header and start their own dialog", async () => {
    installFetch(() => ({ body: { success: true, data: {} } }));
    const tree = await settle(list(), own);
    const all = byType(tree, "button").find((b) => /Archive all/.test(String(b.props.children)))!;
    const auto = byType(tree, "button").find((b) => /Auto archive/.test(String(b.props.children)))!;
    expect(all.props.disabled).toBeFalsy();
    expect(auto.props.disabled).toBeFalsy();
    (all.props.onClick as () => void)();
    (auto.props.onClick as () => void)();
    expect(calls).toEqual(["archive-all", "auto-archive"]);
  });

  it("each has an i button with the Memory page label, and the panel says what it does", async () => {
    installFetch(() => ({ body: { success: true, data: {} } }));
    let tree = await settle(list(), own);
    expect(info(tree)).toHaveLength(2);
    // Two "i" buttons side by side need names a screen reader can tell apart.
    expect(info(tree).map((b) => b.props["aria-label"])).toEqual([
      "What does this do? (Archive all)",
      "What does this do? (Auto archive)",
    ]);
    (info(tree)[0]!.props.onClick as () => void)();
    tree = await settle(list(), own);
    const first = allText(tree);
    expect(first).toContain("Locked skills are skipped.");
    expect(first).toContain("Nothing moves until you confirm the preview.");
    expect(first).toContain("Archived skills in the Watched folders section");
    resetRender();
    tree = await settle(list(), own);
    (info(tree)[1]!.props.onClick as () => void)();
    tree = await settle(list(), own);
    const second = allText(tree);
    expect(second).toContain("similar meaning or by shared name words");
    expect(second).toContain("Locked skills are skipped.");
    expect(second).toContain("Archived skills in the Watched folders section");
  });

  it("show Arabic and Chinese text in the panel and the labels", async () => {
    installFetch(() => ({ body: { success: true, data: {} } }));
    const expected = {
      ar: ["ما وظيفة هذا؟", "أرشفة الكل", "تُتخطى المهارات المقفلة."],
      zh: ["这是做什么的？", "全部归档", "已锁定的技能会被跳过。"],
    } as const;
    for (const language of ["ar", "zh"] as const) {
      resetRender();
      lang(language);
      const [label, archiveAll, help] = expected[language];
      let tree = await settle(list(), own);
      const buttons = byType(tree, "button").filter((b) =>
        String(b.props["aria-label"] ?? "").startsWith(label)
      );
      expect(buttons).toHaveLength(2);
      expect(String(buttons[0]!.props["aria-label"])).toContain(archiveAll);
      expect(allText(tree)).toContain(archiveAll);
      (buttons[0]!.props.onClick as () => void)();
      tree = await settle(list(), own);
      expect(allText(tree)).toContain(help);
      expect(allText(tree)).not.toContain("Locked skills are skipped.");
    }
  });

  it("turn off with a reason when every skill shown is locked", async () => {
    installFetch(() => ({ body: { success: true, data: {} } }));
    const tree = await settle(list([row("s-kept", true)]), own);
    const all = byType(tree, "button").find((b) => /Archive all/.test(String(b.props.children)))!;
    expect(all.props.disabled).toBe(true);
    expect(typeof all.props["aria-describedby"]).toBe("string");
    expect(allText(tree)).toContain("Every skill shown is locked. Unlock one to use this button.");
  });

  it("stay on when the list covers a month, a year or every year", async () => {
    installFetch(() => ({ body: { success: true, data: {} } }));
    for (const period of ["September 2026", "2026", "all years"]) {
      resetRender();
      const tree = await settle(
        <UnusedSkills
          skills={[row("s-rare", false)]}
          folders={folders}
          period={period}
          lastDays={false}
          onOpen={() => {}}
          onArchive={() => {}}
          onDelete={() => {}}
          onLockChanged={() => {}}
          onBulk={(kind) => calls.push(kind)}
        />,
        own
      );
      for (const label of [/Archive all/, /Auto archive/]) {
        const button = byType(tree, "button").find((b) => label.test(String(b.props.children)))!;
        expect(button.props.disabled).toBeFalsy();
      }
      expect(allText(tree)).not.toContain("choose Last 30 days");
    }
  });
});

describe("SkillsSections wiring", () => {
  const skill = (name: string) => ({ ...row(name, false), uses: 0 });
  const props = {
    selectedSection: "skills-section-ranked" as const,
    overview: {
      recording: true,
      skills: [skill("s-run-a"), skill("s-run-b"), skill("s-other")],
      folders,
    },
    activity: {
      series: [],
      unused: ["s-run-a", "s-run-b", "s-other"].map((name) => ({
        name,
        path: `${home}/${name}/SKILL.md`,
        lastUsedAt: null,
        locked: false,
        description: "",
      })),
    } as never,
    archived: [],
    turns: 10,
    pending: [],
    recent: [],
    query: "run",
    folderFilter: home,
    modifiedFilter: "unused" as const,
    onQuery: () => {},
    onFolderFilter: () => {},
    onModifiedFilter: () => {},
    onOpen: () => {},
    onPendingChange: () => {},
    onRecentChange: () => {},
    onSelectSection: () => {},
  };

  it("sends the folder, the name filter and the 30 day range, and reloads once the move is done", async () => {
    let reloads = 0;
    const requests = installFetch((req) =>
      req.body?.confirm
        ? {
            body: {
              success: true,
              code: "archived",
              data: {
                archived: 2,
                results: req.body.skills.map((path: string) => ({
                  name: path,
                  path,
                  code: "archived",
                })),
              },
            },
          }
        : {
            body: {
              success: true,
              code: "preview",
              data: {
                skills: ["s-run-a", "s-run-b"].map((name) => ({
                  name,
                  path: `${home}/${name}/SKILL.md`,
                  target: `~/.agents/skills/archived/${name}`,
                })),
                locked: 0,
                refused: [],
              },
            },
          }
    );
    const el = <SkillsSections {...props} onReload={() => (reloads += 1)} />;
    let tree = await settle(el, own);
    const all = byType(tree, "button").find((b) => /Archive all/.test(String(b.props.children)))!;
    (all.props.onClick as () => void)();
    tree = await settle(el, own);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.body).toEqual({ folder: home, query: "run", days: 30 });
    expect(allText(tree)).toContain("s-run-a");
    const confirm = byType(tree, "button").find((b) =>
      /^Archive 2 skills$/.test(String(b.props.children))
    )!;
    (confirm.props.onClick as () => void)();
    await settle(el, own);
    tree = await settle(el, own);
    expect(reloads).toBe(1);
    expect(allText(tree)).toContain("Archived 2 of 2 skills.");
    // The summary stays open after the reload, so the reader can read it.
    expect(byText(tree, "button", "Close").length).toBeGreaterThan(0);
  });

  it("sends the month, the year or the year bucket of the shown range", async () => {
    const ranges = [
      [
        { bucket: "day", month: "2026-09" },
        { bucket: "day", month: "2026-09" },
      ],
      [
        { bucket: "month", year: 2025 },
        { bucket: "month", year: 2025 },
      ],
      [{ bucket: "year" }, { bucket: "year" }],
    ] as const;
    for (const [shownRange, fields] of ranges) {
      resetRender();
      const requests = installFetch(() => ({
        body: {
          success: true,
          code: "preview",
          data: { skills: [], locked: 0, refused: [] },
        },
      }));
      const el = <SkillsSections {...props} shownRange={shownRange} onReload={() => {}} />;
      const tree = await settle(el, own);
      const all = byType(tree, "button").find((b) => /Archive all/.test(String(b.props.children)))!;
      expect(all.props.disabled).toBeFalsy();
      (all.props.onClick as () => void)();
      await settle(el, own);
      expect(requests).toHaveLength(1);
      expect(requests[0]!.body).toEqual({ folder: home, query: "run", ...fields });
    }
  });
});

describe("Refresh button", () => {
  let reloads = 0;
  const withRefresh = () => (
    <UnusedSkills
      skills={[row("s-rare", false)]}
      folders={folders}
      period="the last 30 days"
      lastDays
      onOpen={() => {}}
      onArchive={() => {}}
      onDelete={() => {}}
      onLockChanged={() => {}}
      onBulk={() => {}}
      onRefreshed={() => (reloads += 1)}
    />
  );
  const refreshButton = (tree: Tree) =>
    byType(tree, "button").find((b) => /Refresh|刷新|تحديث/.test(String(b.props.children)))!;

  it("asks the server to read the folders again, then reloads the page", async () => {
    reloads = 0;
    const requests = installFetch(() => ({ body: { success: true, data: {} } }));
    const tree = await settle(withRefresh(), own);
    await (refreshButton(tree).props.onClick as () => Promise<void>)();
    expect(requests.map((r) => [r.method, r.path])).toEqual([["POST", "/api/skills/refresh"]]);
    expect(reloads).toBe(1);
  });

  it("does not reload when the refresh call fails, and can be used again", async () => {
    reloads = 0;
    installFetch(() => ({ status: 500, body: { success: false, error: "boom" } }));
    let tree = await settle(withRefresh(), own);
    await (refreshButton(tree).props.onClick as () => Promise<void>)();
    tree = await settle(withRefresh(), own);
    expect(reloads).toBe(0);
    expect(refreshButton(tree).props.disabled).toBeFalsy();
    // The reason shows, so the reader knows the list was not read again.
    expect(tree.some((n) => n.props.role === "alert" && allText([n]).includes("boom"))).toBe(true);
  });

  it("says it is refreshing while the call runs", async () => {
    let release: () => void = () => {};
    installFetch(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ body: { success: true, data: {} } });
        })
    );
    let tree = await settle(withRefresh(), own);
    const pending = (refreshButton(tree).props.onClick as () => Promise<void>)();
    tree = await settle(withRefresh(), own);
    expect(
      tree.some((n) => n.props.role === "status" && allText([n]).includes("Refreshing…"))
    ).toBe(true);
    expect(refreshButton(tree).props.disabled).toBe(true);
    release();
    await pending;
  });

  it("shows on the empty Unused list too", async () => {
    installFetch(() => ({ body: { success: true, data: {} } }));
    const tree = await settle(
      <UnusedSkills
        skills={[]}
        folders={folders}
        period="the last 30 days"
        lastDays
        onOpen={() => {}}
        onArchive={() => {}}
        onDelete={() => {}}
        onLockChanged={() => {}}
        onBulk={() => {}}
        onRefreshed={() => {}}
      />,
      own
    );
    expect(allText(tree)).toContain("Every watched skill was used in the last 30 days.");
    expect(refreshButton(tree)).toBeDefined();
  });

  it("has an i panel that says when to use it, in each language", async () => {
    installFetch(() => ({ body: { success: true, data: {} } }));
    const expected = {
      en: ["(Refresh)", "after you add, move or rename a skill folder"],
      zh: ["(刷新)", "添加、移动或重命名技能文件夹后使用"],
      ar: ["(تحديث)", "ويعيد تحميل القوائم في هذه الصفحة"],
    } as const;
    for (const language of ["en", "zh", "ar"] as const) {
      resetRender();
      lang(language);
      const [label, help] = expected[language];
      let tree = await settle(withRefresh(), own);
      expect(refreshButton(tree)).toBeDefined();
      const panel = byType(tree, "button").find((b) =>
        String(b.props["aria-label"] ?? "").endsWith(label)
      )!;
      (panel.props.onClick as () => void)();
      tree = await settle(withRefresh(), own);
      expect(allText(tree)).toContain(help);
    }
  });
});
