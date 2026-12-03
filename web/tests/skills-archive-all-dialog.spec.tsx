import { beforeEach, describe, expect, it } from "bun:test";
import {
  allText,
  byText,
  byType,
  installFetch,
  installReact,
  resetRender,
  settle,
  text,
} from "./space-kit.tsx";

installReact();

const { ArchiveAllDialog } = await import("../src/lib/components/skills/ArchiveAllDialog.tsx");
const { BulkWait, BulkSkillRows, BulkSkipped, BulkConfirmButton } =
  await import("../src/lib/components/skills/BulkArchiveParts.tsx");
const { BulkResultSummary } = await import("../src/lib/components/skills/BulkResultSummary.tsx");
const { DisabledHint } = await import("../src/lib/components/skills/DisabledHint.tsx");
const { Callout } = await import("../src/lib/components/skills/Callout.tsx");
const { Button } = await import("../src/lib/components/ui/button.tsx");
const { Tooltip } = await import("../src/lib/components/ui/tooltip.tsx");

const own = [
  BulkWait,
  BulkSkillRows,
  BulkSkipped,
  BulkConfirmButton,
  ArchiveAllDialog,
  BulkResultSummary,
  DisabledHint,
  Callout,
  Button,
  Tooltip,
];

const skill = (name: string) => ({
  name,
  path: `/home/u/.agents/skills/${name}/SKILL.md`,
  target: `~/.agents/skills/archived/${name}`,
});
const scope = {
  folder: "/home/u/.agents/skills",
  query: "run",
  range: { bucket: "day" as const, month: null },
};
const previewData = {
  skills: [skill("s-run-a"), skill("s-run-b")],
  locked: 1,
  refused: [
    {
      name: "s-linked",
      path: "/home/u/.agents/skills/s-linked/SKILL.md",
      code: "outside-watched",
      message: "raw server text",
    },
  ],
};

beforeEach(() => resetRender());

function server(overrides: { confirm?: () => unknown; preview?: () => unknown } = {}) {
  return installFetch((req) => {
    if (req.path !== "/api/skills/archive-all") return { status: 404, body: { success: false } };
    if (req.body?.confirm) {
      return (
        (overrides.confirm?.() as never) ?? {
          body: {
            success: true,
            code: "archived",
            data: {
              archived: 1,
              results: [
                { name: "s-run-a", path: previewData.skills[0]!.path, code: "archived", id: "x" },
                {
                  name: "s-run-b",
                  path: previewData.skills[1]!.path,
                  code: "now-used",
                  message: "raw",
                },
              ],
            },
          },
        }
      );
    }
    return (
      (overrides.preview?.() as never) ?? {
        body: { success: true, code: "preview", data: previewData },
      }
    );
  });
}

const dialog = (onDone = () => {}, onClose = () => {}) => (
  <ArchiveAllDialog scope={scope} onDone={onDone} onClose={onClose} />
);
const confirmButton = (tree: Awaited<ReturnType<typeof settle>>) =>
  byType(tree, "button").find((b) => /^Archive \d+ skills?$/.test(String(b.props.children)));

describe("ArchiveAllDialog preview", () => {
  it("asks the server for the list the page shows and moves nothing yet", async () => {
    const requests = server();
    const tree = await settle(dialog(), own);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toEqual({
      method: "POST",
      path: "/api/skills/archive-all",
      body: { folder: "/home/u/.agents/skills", query: "run", days: 30 },
    });
    const text = allText(tree);
    expect(text).toContain("s-run-a");
    expect(text).toContain("~/.agents/skills/archived/s-run-a");
    expect(text).toContain("s-run-b");
    expect(text).toContain("1 locked skill is skipped.");
    // The refusal is in words, with the skill name beside it.
    expect(text).toContain("s-linked");
    expect(text).toContain("The real skill folder sits outside every watched folder.");
    expect(byType(tree, "bdi").some((n) => allText([n]) === "s-run-a")).toBe(true);
  });

  it("shows a wait line while the preview loads and keeps Confirm off", async () => {
    let release: () => void = () => {};
    installFetch(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ body: { success: true, code: "preview", data: previewData } });
        })
    );
    let tree = await settle(dialog(), own);
    expect(allText(tree)).toContain("Loading preview…");
    expect(tree.some((n) => n.props.role === "status")).toBe(true);
    expect(
      byType(tree, "button").find(
        (b) => b.props.disabled === true && /Archive/.test(String(b.props.children))
      )
    ).toBeDefined();
    release();
    tree = await settle(dialog(), own);
    expect(confirmButton(tree)?.props.disabled).toBe(false);
  });

  it("disables Confirm with a reason when nothing can move", async () => {
    server({
      preview: () => ({
        body: { success: true, code: "preview", data: { skills: [], locked: 2, refused: [] } },
      }),
    });
    const tree = await settle(dialog(), own);
    const button = byType(tree, "button").find((b) =>
      String(b.props.children).startsWith("Archive")
    );
    expect(button?.props.disabled).toBe(true);
    expect(typeof button?.props["aria-describedby"]).toBe("string");
    expect(allText(tree)).toContain("No unlocked unused skill to archive.");
  });

  it("says skill learning is off and shows no list", async () => {
    server({
      preview: () => ({
        status: 409,
        body: {
          success: false,
          code: "recording-off",
          error: "Skill learning is off, so OMMS ...",
        },
      }),
    });
    const tree = await settle(dialog(), own);
    expect(tree.some((n) => n.props.role === "alert")).toBe(true);
    expect(allText(tree)).toContain(
      "Skill learning is off, so OMMS cannot tell which skills are unused."
    );
    expect(allText(tree)).not.toContain("s-run-a");
  });
});

describe("ArchiveAllDialog confirm", () => {
  it("sends confirm with the previewed paths, then shows who moved and who was refused", async () => {
    const requests = server();
    let done = 0;
    const el = dialog(() => (done += 1));
    let tree = await settle(el, own);
    (confirmButton(tree)!.props.onClick as () => void)();
    await settle(el, own);
    tree = await settle(el, own);
    expect(requests[1]!.body).toEqual({
      folder: "/home/u/.agents/skills",
      query: "run",
      days: 30,
      confirm: true,
      skills: previewData.skills.map((s) => s.path),
    });
    const text = allText(tree);
    expect(text).toContain("Archived 1 of 2 skills.");
    expect(text).toContain("s-run-b");
    expect(text).toContain("This skill was used after the preview, so it stays in place.");
    expect(done).toBe(1);
    // The preview is gone and only Close is left.
    expect(confirmButton(tree)).toBeUndefined();
    expect(byText(tree, "button", "Close").length).toBeGreaterThan(0);
  });

  it("keeps the preview and says why when the whole request is refused", async () => {
    server({
      confirm: () => ({
        status: 409,
        body: { success: false, code: "recording-off", error: "raw" },
      }),
    });
    let done = 0;
    const el = dialog(() => (done += 1));
    let tree = await settle(el, own);
    (confirmButton(tree)!.props.onClick as () => void)();
    await settle(el, own);
    tree = await settle(el, own);
    expect(done).toBe(0);
    expect(allText(tree)).toContain("Skill learning is off");
    expect(confirmButton(tree)).toBeDefined();
  });
});

describe("ArchiveAllDialog while the archive request runs", () => {
  it("gives the disabled Confirm and Cancel a described busy reason", async () => {
    installFetch((req) =>
      req.body?.confirm
        ? new Promise(() => {})
        : { body: { success: true, code: "preview", data: previewData } }
    );
    const el = dialog();
    let tree = await settle(el, own);
    (confirmButton(tree)!.props.onClick as () => void)();
    tree = await settle(el, own);
    const reasonOf = (button: { props: Record<string, unknown> }) => {
      const id = button.props["aria-describedby"];
      expect(typeof id).toBe("string");
      return text(tree.find((n) => n.props.id === id)?.props.children);
    };
    const confirm = confirmButton(tree)!;
    const cancel = byText(tree, "button", "Cancel")[0]!;
    expect(confirm.props.disabled).toBe(true);
    expect(cancel.props.disabled).toBe(true);
    expect(reasonOf(confirm)).toBe("Archiving…");
    expect(reasonOf(cancel)).toBe("Archiving…");
  });
});
