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

const { SkillArchiveDialog } = await import("../src/lib/components/skills/SkillArchiveDialog.tsx");
const { SkillDeleteDialog } = await import("../src/lib/components/skills/SkillDeleteDialog.tsx");
const { ArchivedSkills, RestoreSkillDialog } =
  await import("../src/lib/components/skills/ArchivedSkills.tsx");
const { SkillsSections } = await import("../src/lib/components/skills/SkillsSections.tsx");
const { RankedSkills, SkillList } = await import("../src/lib/components/skills/SkillList.tsx");
const { PagedList } = await import("../src/lib/components/paged-list/index.ts");
const { Select } = await import("../src/lib/components/ui/select.tsx");
const { Tooltip } = await import("../src/lib/components/ui/tooltip.tsx");
const { Callout } = await import("../src/lib/components/skills/Callout.tsx");
const { Button } = await import("../src/lib/components/ui/button.tsx");
const { Input } = await import("../src/lib/components/ui/input.tsx");
const { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } =
  await import("../src/lib/components/ui/dialog.tsx");

const own = [
  SkillArchiveDialog,
  SkillDeleteDialog,
  ArchivedSkills,
  RestoreSkillDialog,
  SkillsSections,
  RankedSkills,
  SkillList,
  PagedList,
  Select,
  Tooltip,
  Callout,
  Button,
  Input,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
];

const basePreview = {
  name: "s-old",
  indexedPath: "/home/u/.agents/skills/s-old/SKILL.md",
  realPath: "/home/u/.agents/skills/s-old",
  display: "~/.agents/skills/s-old",
  homeFolder: "/home/u/.agents/skills",
  homeDisplay: "~/.agents/skills",
  targetDisplay: "~/.agents/skills/archived/s-old",
  files: 3,
  bytes: 1200,
  links: [],
  linkDisplays: [],
  blocked: null,
  blockedMessage: null,
};

beforeEach(() => {
  resetRender();
});

describe("SkillArchiveDialog", () => {
  it("shows preview with links warning, disables Archive when blocked, and keeps dialog open on server error", async () => {
    let previewData: Record<string, unknown> = {
      ...basePreview,
      links: ["/home/u/.claude/skills/s-old"],
      linkDisplays: ["~/.claude/skills/s-old"],
    };
    let archiveError = "";
    const reqs = installFetch((req) => {
      if (req.path.startsWith("/api/skills/archive/preview")) {
        return { body: { success: true, code: "preview", data: { preview: previewData } } };
      }
      if (req.path === "/api/skills/archive") {
        if (archiveError) {
          return {
            status: 500,
            body: { success: false, code: "error", error: archiveError },
          };
        }
        return { body: { success: true, code: "archived", data: { entry: {} } } };
      }
      return { status: 404, body: { success: false, error: "not found" } };
    });

    let closed = 0;
    const el = (
      <SkillArchiveDialog
        skill={{ name: "s-old", path: basePreview.indexedPath }}
        pendingCount={2}
        onDone={() => {}}
        onClose={() => (closed += 1)}
      />
    );
    let tree = await settle(el, own);
    const txt = allText(tree);
    expect(txt).toContain("~/.agents/skills/s-old");
    expect(txt).toContain("~/.agents/skills/archived/s-old");
    expect(txt).toContain("Other tools that link to this folder lose this skill too.");
    expect(txt).toContain("2 pending proposals");

    // Server error keeps dialog open and shows error inside.
    archiveError = "Disk full";
    const archBtn = byText(tree, "button", "Archive")[0]!;
    expect(archBtn.props.disabled).toBe(false);
    await (archBtn.props.onClick as () => Promise<void>)();
    tree = await settle(el, own);
    expect(closed).toBe(0);
    expect(allText(tree)).toContain("Disk full");
    expect(reqs.some((r) => r.path === "/api/skills/archive")).toBe(true);

    // Blocked preview disables Archive, exposes an accessible reason, and wraps skill name in <bdi>.
    resetRender();
    previewData = {
      ...basePreview,
      blocked: "archive-folder-taken",
      blockedMessage:
        "A skill named archived already uses this folder. Rename that skill, then archive again.",
    };
    tree = await settle(el, own);
    expect(allText(tree)).toContain("A skill named archived already uses this folder.");
    const blockedBtn = byText(tree, "button", "Archive")[0]!;
    expect(blockedBtn.props.disabled).toBe(true);
    expect(typeof blockedBtn.props["aria-describedby"]).toBe("string");
    expect(byType(tree, "bdi").some((node) => allText([node]) === "s-old")).toBe(true);
  });

  it("translates preview error codes such as not-indexed", async () => {
    installFetch((req) => {
      if (req.path.startsWith("/api/skills/archive/preview")) {
        return {
          status: 409,
          body: { success: false, code: "not-indexed", error: "Raw server text" },
        };
      }
      return { status: 404, body: { success: false, error: "not found" } };
    });
    const el = (
      <SkillArchiveDialog
        skill={{ name: "s-old", path: basePreview.indexedPath }}
        pendingCount={0}
        onDone={() => {}}
        onClose={() => {}}
      />
    );
    const tree = await settle(el, own);
    expect(allText(tree)).toContain("This path is not a skill in the current skill index.");
  });
});

describe("SkillDeleteDialog", () => {
  it("keeps Delete for good disabled on a near match, sends confirm on exact match, and supports Archive instead", async () => {
    const reqs = installFetch((req) => {
      if (req.path.startsWith("/api/skills/archive/preview")) {
        return { body: { success: true, code: "preview", data: { preview: basePreview } } };
      }
      if (req.path === "/api/skills/delete-skill") {
        return { body: { success: true, code: "deleted", data: {} } };
      }
      return { status: 404, body: { success: false, error: "not found" } };
    });

    let switched = 0;
    let done = 0;
    const el = (
      <SkillDeleteDialog
        target={{ kind: "skill", name: "s-old", path: basePreview.indexedPath }}
        onArchiveInstead={() => (switched += 1)}
        onDone={() => (done += 1)}
        onClose={() => {}}
      />
    );
    let tree = await settle(el, own);
    const delBtn = () => byText(tree, "button", "Delete for good")[0]!;
    expect(delBtn().props.disabled).toBe(true);

    // Near match stays disabled.
    const input = () => byType(tree, "input")[0]!;
    (input().props.onChange as (e: { target: { value: string } }) => void)({
      target: { value: "s-ol" },
    });
    tree = await settle(el, own);
    expect(delBtn().props.disabled).toBe(true);

    // Exact match enables Delete for good and sends confirm.
    (input().props.onChange as (e: { target: { value: string } }) => void)({
      target: { value: "s-old" },
    });
    tree = await settle(el, own);
    expect(delBtn().props.disabled).toBe(false);
    await (delBtn().props.onClick as () => Promise<void>)();
    tree = await settle(el, own);
    expect(reqs.find((r) => r.path === "/api/skills/delete-skill")?.body).toEqual({
      path: basePreview.indexedPath,
      confirm: "s-old",
    });
    expect(done).toBe(1);

    // Archive instead switches dialogs.
    const switchBtn = byText(tree, "button", "Archive instead")[0]!;
    (switchBtn.props.onClick as () => void)();
    expect(switched).toBe(1);

    // Preview must be fetched only once across renders and typing.
    expect(reqs.filter((r) => r.path.startsWith("/api/skills/archive/preview"))).toHaveLength(1);
    expect(byType(tree, "bdi").some((node) => allText([node]) === "s-old")).toBe(true);
  });

  it("does not refetch preview or clear the error after a failed delete", async () => {
    const reqs = installFetch((req) => {
      if (req.path.startsWith("/api/skills/archive/preview")) {
        return { body: { success: true, code: "preview", data: { preview: basePreview } } };
      }
      if (req.path === "/api/skills/delete-skill") {
        return { status: 500, body: { success: false, code: "error", error: "Permission denied" } };
      }
      return { status: 404, body: { success: false, error: "not found" } };
    });

    const el = (
      <SkillDeleteDialog
        target={{ kind: "skill", name: "s-old", path: basePreview.indexedPath }}
        onDone={() => {}}
        onClose={() => {}}
      />
    );
    let tree = await settle(el, own);
    const disabledBtn = byText(tree, "button", "Delete for good")[0]!;
    expect(disabledBtn.props.disabled).toBe(true);
    expect(typeof disabledBtn.props["aria-describedby"]).toBe("string");

    (byType(tree, "input")[0]!.props.onChange as (e: { target: { value: string } }) => void)({
      target: { value: "s-old" },
    });
    tree = await settle(el, own);
    await (byText(tree, "button", "Delete for good")[0]!.props.onClick as () => Promise<void>)();
    tree = await settle(el, own);

    expect(allText(tree)).toContain("Permission denied");
    expect(reqs.filter((r) => r.path.startsWith("/api/skills/archive/preview"))).toHaveLength(1);
  });
});

describe("ArchivedSkills restore and delete dialogs", () => {
  it("shows target-exists error inside Restore dialog and keeps it open", async () => {
    const reqs = installFetch((req) => {
      if (req.path === "/api/skills/restore") {
        return {
          status: 409,
          body: {
            success: false,
            code: "target-exists",
            error: "A folder already exists at ~/.agents/skills/s-old. Move or remove it first.",
          },
        };
      }
      return { status: 404, body: { success: false, error: "not found" } };
    });

    const entry = {
      id: "~/.agents/skills/archived/s-old",
      name: "s-old",
      originalPath: "/home/u/.agents/skills/s-old",
      originalDisplay: "~/.agents/skills/s-old",
      archivePath: "/home/u/.agents/skills/archived/s-old",
      archiveDisplay: "~/.agents/skills/archived/s-old",
      homeFolder: "/home/u/.agents/skills",
      homeDisplay: "~/.agents/skills",
      archivedAt: Date.UTC(2026, 9, 15),
      files: 3,
      bytes: 1200,
      links: [],
      linkDisplays: [],
      byHand: false,
    };

    let changed = 0;
    const el = <ArchivedSkills entries={[entry]} onChanged={() => (changed += 1)} />;
    let tree = await settle(el, own);
    const openBtn = byText(tree, "button", "Restore")[0]!;
    (openBtn.props.onClick as () => void)();
    tree = await settle(el, own);
    expect(allText(tree)).toContain("Restore");
    expect(byType(tree, "bdi").some((node) => allText([node]) === "s-old")).toBe(true);

    // Confirm restore; server returns target-exists.
    const confirmBtns = byText(tree, "button", "Restore");
    const confirmBtn = confirmBtns[confirmBtns.length - 1]!;
    await (confirmBtn.props.onClick as () => Promise<void>)();
    tree = await settle(el, own);
    expect(reqs.find((r) => r.path === "/api/skills/restore")?.body).toEqual({ id: entry.id });
    expect(changed).toBe(0);
    expect(allText(tree)).toContain("A folder already exists at the original location.");
  });
});

describe("SkillsSections Folder menu", () => {
  const mkSkill = (name: string, folder: string) => ({
    name,
    path: `${folder}/${name}/SKILL.md`,
    notInWatchedFolder: false,
    uses: 5,
    failedTurns: 0,
    attention: 0.2,
    lastUsedAt: Date.UTC(2026, 9, 15),
    mode: "manual" as const,
    suggested: false,
    modified: false,
    lastAppliedAt: null,
  });

  const baseProps = {
    selectedSection: "skills-section-ranked" as const,
    activity: null,
    archived: [],
    turns: 10,
    pending: [],
    recent: [],
    query: "",
    folderFilter: "",
    modifiedFilter: "all" as const,
    onQuery: () => {},
    onFolderFilter: () => {},
    onModifiedFilter: () => {},
    onOpen: () => {},
    onPendingChange: () => {},
    onRecentChange: () => {},
    onSelectSection: () => {},
    onReload: () => {},
  };

  it("hides the Folder menu with one folder and filters rows when two folders exist", async () => {
    const oneFolder = {
      recording: true,
      skills: [mkSkill("s-one", "/home/u/.agents/skills")],
      folders: [
        {
          path: "/home/u/.agents/skills",
          display: "~/.agents/skills",
          skills: 1,
          realSkills: 1,
          exists: true,
        },
      ],
    };
    const oneTree = await settle(<SkillsSections {...baseProps} overview={oneFolder} />, own);
    expect(
      byType(oneTree, "button").filter((b) => b.props["aria-label"] === "Folder")
    ).toHaveLength(0);

    resetRender();
    const twoFolders = {
      recording: true,
      skills: [
        mkSkill("s-one", "/home/u/.agents/skills"),
        mkSkill("s-two", "/home/u/.claude/skills"),
      ],
      folders: [
        {
          path: "/home/u/.agents/skills",
          display: "~/.agents/skills",
          skills: 1,
          realSkills: 1,
          exists: true,
        },
        {
          path: "/home/u/.claude/skills",
          display: "~/.claude/skills",
          skills: 1,
          realSkills: 1,
          exists: true,
        },
      ],
    };
    const filteredTree = await settle(
      <SkillsSections {...baseProps} overview={twoFolders} folderFilter="/home/u/.claude/skills" />,
      own
    );
    expect(
      byType(filteredTree, "button").filter((b) => b.props["aria-label"] === "Folder")
    ).toHaveLength(1);
    const txt = allText(filteredTree);
    expect(txt).toContain("s-two");
    expect(txt).not.toContain("s-one");
  });
});
