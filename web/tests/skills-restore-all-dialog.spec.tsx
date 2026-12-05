import { beforeEach, describe, expect, it } from "bun:test";
import { allText, byType, installFetch, installReact, resetRender, settle } from "./space-kit.tsx";

installReact();

const { RestoreAllDialog } = await import("../src/lib/components/skills/RestoreAllDialog.tsx");
const { BulkWait, BulkSkillRows, BulkConfirmButton } =
  await import("../src/lib/components/skills/BulkArchiveParts.tsx");
const { DisabledHint } = await import("../src/lib/components/skills/DisabledHint.tsx");
const { Callout } = await import("../src/lib/components/skills/Callout.tsx");
const { Button } = await import("../src/lib/components/ui/button.tsx");
const { Tooltip } = await import("../src/lib/components/ui/tooltip.tsx");

const own = [
  RestoreAllDialog,
  BulkWait,
  BulkSkillRows,
  BulkConfirmButton,
  DisabledHint,
  Callout,
  Button,
  Tooltip,
];

const previewData = {
  skills: [
    { name: "s-old", id: "~/.agents/skills/archived/s-old", target: "~/.agents/skills/s-old" },
    {
      name: "s-handoff",
      id: "~/.agents/skills/archived/tools/s-handoff",
      target: "~/.agents/skills/s-skills/s-handoff",
    },
  ],
  refused: [
    {
      name: "s-taken",
      id: "~/.agents/skills/archived/s-taken",
      code: "target-exists",
      message: "raw server text",
    },
  ],
};

beforeEach(() => resetRender());

function server(confirmBody?: unknown) {
  return installFetch((req) => {
    if (req.path !== "/api/skills/restore-all") return { status: 404, body: { success: false } };
    if (req.body?.confirm) {
      return {
        body: confirmBody ?? {
          success: true,
          code: "restored",
          data: { restored: 2, refused: previewData.refused },
        },
      };
    }
    return { body: { success: true, code: "preview", data: previewData } };
  });
}

const dialog = (onDone = () => {}) => <RestoreAllDialog onDone={onDone} onClose={() => {}} />;
const confirmButton = (tree: Awaited<ReturnType<typeof settle>>) =>
  byType(tree, "button").find((b) => /^Restore \d+ skills?$/.test(String(b.props.children)));

describe("RestoreAllDialog", () => {
  it("previews each skill with its original folder and moves nothing yet", async () => {
    const requests = server();
    const tree = await settle(dialog(), own);
    expect(requests).toEqual([{ method: "POST", path: "/api/skills/restore-all", body: {} }]);
    const text = allText(tree);
    expect(text).toContain("s-old");
    expect(text).toContain("~/.agents/skills/s-skills/s-handoff");
    expect(text).toContain("s-taken");
    expect(text).toContain("A folder already exists at the original location.");
    expect(confirmButton(tree)?.props.children).toBe("Restore 2 skills");
  });

  it("sends confirm, shows the count and the refusals, and reloads the page", async () => {
    const requests = server();
    let done = 0;
    const el = dialog(() => (done += 1));
    let tree = await settle(el, own);
    (confirmButton(tree)!.props.onClick as () => void)();
    await settle(el, own);
    tree = await settle(el, own);
    expect(requests[1]).toEqual({
      method: "POST",
      path: "/api/skills/restore-all",
      body: { confirm: true },
    });
    const text = allText(tree);
    expect(text).toContain("Restored 2 skills.");
    expect(text).toContain("s-taken");
    expect(done).toBe(1);
    expect(confirmButton(tree)).toBeUndefined();
  });

  it("says in the body that nothing can be restored when the archive is empty", async () => {
    installFetch(() => ({
      body: { success: true, code: "none", data: { restored: 0 } },
    }));
    const tree = await settle(dialog(), own);
    expect(allText(tree)).toContain("No archived skill can be restored.");
    expect(
      tree.some((n) => n.type === "p" && allText([n]) === "No archived skill can be restored.")
    ).toBe(true);
  });

  it("passes a close-focus handler to the dialog", async () => {
    server();
    let called = 0;
    const tree = await settle(
      <RestoreAllDialog
        onDone={() => {}}
        onClose={() => {}}
        onCloseAutoFocus={() => (called += 1)}
      />,
      own
    );
    const content = tree.find((n) => typeof n.props.onCloseAutoFocus === "function");
    (content!.props.onCloseAutoFocus as () => void)();
    expect(called).toBe(1);
  });

  it("keeps the page as it is when the restore fails", async () => {
    server({ success: false, code: "read-only", error: "Read-only store" });
    let done = 0;
    const el = dialog(() => (done += 1));
    let tree = await settle(el, own);
    (confirmButton(tree)!.props.onClick as () => void)();
    await settle(el, own);
    tree = await settle(el, own);
    expect(tree.some((n) => n.props.role === "alert")).toBe(true);
    expect(allText(tree)).toContain("Read-only store");
    expect(done).toBe(0);
  });
});
