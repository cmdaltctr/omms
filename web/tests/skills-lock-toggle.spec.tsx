import { beforeEach, describe, expect, it } from "bun:test";
import { allText, byType, installFetch, installReact, resetRender, settle } from "./space-kit.tsx";

installReact();

const { UnusedSkills } = await import("../src/lib/components/skills/UnusedSkills.tsx");
const { UnusedSkillRow } = await import("../src/lib/components/skills/UnusedSkillRow.tsx");
const { SkillLockToggle, LockDialog } =
  await import("../src/lib/components/skills/SkillLockToggle.tsx");
const { Callout } = await import("../src/lib/components/skills/Callout.tsx");
const { DisabledHint } = await import("../src/lib/components/skills/DisabledHint.tsx");
const { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } =
  await import("../src/lib/components/ui/dialog.tsx");
const { Button } = await import("../src/lib/components/ui/button.tsx");
const { Lock } = await import("lucide-react");

const own = [
  UnusedSkills,
  UnusedSkillRow,
  SkillLockToggle,
  LockDialog,
  Callout,
  DisabledHint,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
];
const folders = [
  { path: "/home/u/.agents/skills", display: "~/.agents/skills", skills: 2, exists: true },
];
const row = (name: string, locked: boolean) => ({
  name,
  path: `/home/u/.agents/skills/${name}/SKILL.md`,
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

let changed = 0;
const list = () => (
  <UnusedSkills
    skills={[row("s-rare", false), row("s-kept", true)]}
    folders={folders}
    period="the last 30 days"
    lastDays
    days={30}
    onOpen={() => {}}
    onArchive={() => {}}
    onDelete={() => {}}
    onLockChanged={() => {
      changed++;
    }}
    onBulk={() => {}}
  />
);
const button = (tree: ReturnType<typeof byType>, label: string) =>
  byType(tree, Button).find((node) => node.props["aria-label"] === label);
// The dialog's own buttons have no aria-label; the row buttons do.
const dialogButton = (tree: ReturnType<typeof byType>, label: string) =>
  byType(tree, Button).find(
    (node) => node.props["aria-label"] === undefined && [node.props.children].flat().includes(label)
  );

beforeEach(() => {
  resetRender();
  changed = 0;
});

describe("lock toggle on Unused rows", () => {
  it("is a pressed or unpressed button named after the skill, with a mark on locked rows", async () => {
    installFetch(() => ({ body: { success: true, data: {} } }));
    const tree = await settle(list(), own);
    expect(button(tree, "Lock s-rare")?.props["aria-pressed"]).toBe(false);
    expect(button(tree, "Unlock s-kept")?.props["aria-pressed"]).toBe(true);
    // One lock mark (and the icon in the Unlock button) for the locked row only.
    expect(byType(tree, Lock).length).toBeGreaterThanOrEqual(1);
    expect(allText(tree)).toContain("Locked: Archive all and Auto archive skip this skill.");
    // A locked skill keeps its own Archive and Delete.
    expect(button(tree, "Delete s-kept")).toBeDefined();
    const archive = byType(tree, Button).filter((node) =>
      [node.props.children].flat().includes("Archive")
    );
    expect(archive).toHaveLength(2);
  });

  it("opens a confirm dialog first, and Cancel sends nothing and keeps the saved state", async () => {
    const requests = installFetch(() => ({ body: { success: true, code: "ok", data: {} } }));
    let tree = await settle(list(), own);
    expect(allText(tree)).not.toContain("Lock s-rare?");
    (button(tree, "Lock s-rare")!.props.onClick as () => void)();
    tree = await settle(list(), own);
    expect(allText(tree)).toContain("Lock s-rare?");
    expect(allText(tree)).toContain("Archive all and Auto archive will skip this skill");
    expect(requests).toEqual([]);
    (dialogButton(tree, "Cancel")!.props.onClick as () => void)();
    tree = await settle(list(), own);
    expect(allText(tree)).not.toContain("Lock s-rare?");
    expect(requests).toEqual([]);
    expect(button(tree, "Lock s-rare")?.props["aria-pressed"]).toBe(false);
    expect(changed).toBe(0);
  });

  it("locks a skill after Confirm, shows the wait, then shows it locked and reloads the list", async () => {
    let release: () => void = () => {};
    const requests = installFetch(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ body: { success: true, code: "ok", data: {} } });
        })
    );
    let tree = await settle(list(), own);
    (button(tree, "Lock s-rare")!.props.onClick as () => void)();
    tree = await settle(list(), own);
    const pending = (dialogButton(tree, "Lock")!.props.onClick as () => Promise<void>)();
    tree = await settle(list(), own);
    expect(allText(tree)).toContain("Locking…");
    expect(requests).toEqual([
      {
        method: "POST",
        path: "/api/skills/lock",
        body: { skill: "/home/u/.agents/skills/s-rare/SKILL.md" },
      },
    ]);
    release();
    await pending;
    tree = await settle(list(), own);
    expect(allText(tree)).not.toContain("Locking…");
    expect(allText(tree)).not.toContain("Lock s-rare?");
    expect(button(tree, "Unlock s-rare")?.props["aria-pressed"]).toBe(true);
    expect(changed).toBe(1);
  });

  it.each([
    ["Lock s-rare", "Lock", "Locking…"],
    ["Unlock s-kept", "Unlock", "Unlocking…"],
  ])(
    "while %p runs, Cancel and Confirm stay visible, disabled, and say why",
    async (rowLabel, confirmLabel, reason) => {
      installFetch(() => new Promise(() => {}));
      let tree = await settle(list(), own);
      (button(tree, rowLabel)!.props.onClick as () => void)();
      tree = await settle(list(), own);
      // Before the request there is nothing to explain.
      for (const label of ["Cancel", confirmLabel]) {
        expect(dialogButton(tree, label)!.props["aria-describedby"]).toBeUndefined();
      }
      void (dialogButton(tree, confirmLabel)!.props.onClick as () => Promise<void>)();
      tree = await settle(list(), own);
      const reasonOf = (id: unknown) => {
        const span = tree.find((node) => node.props.id === id);
        return [span?.props.children].flat().join("");
      };
      for (const label of ["Cancel", confirmLabel]) {
        const control = dialogButton(tree, label)!;
        expect(control.props.disabled).toBe(true);
        expect(reasonOf(control.props["aria-describedby"])).toBe(reason);
      }
    }
  );

  it("unlocks a locked skill through the unlock route after Confirm", async () => {
    const requests = installFetch(() => ({ body: { success: true, code: "ok", data: {} } }));
    let tree = await settle(list(), own);
    (button(tree, "Unlock s-kept")!.props.onClick as () => void)();
    tree = await settle(list(), own);
    expect(allText(tree)).toContain("Unlock s-kept?");
    expect(requests).toEqual([]);
    await (dialogButton(tree, "Unlock")!.props.onClick as () => Promise<void>)();
    tree = await settle(list(), own);
    expect(requests.map((request) => request.path)).toEqual(["/api/skills/unlock"]);
    expect(button(tree, "Lock s-kept")?.props["aria-pressed"]).toBe(false);
    expect(changed).toBe(1);
  });

  it("says what went wrong inside the dialog and keeps the old state when the server refuses", async () => {
    installFetch(() => ({
      status: 404,
      body: { success: false, code: "not-found", error: "Skill not found" },
    }));
    let tree = await settle(list(), own);
    (button(tree, "Lock s-rare")!.props.onClick as () => void)();
    tree = await settle(list(), own);
    await (dialogButton(tree, "Lock")!.props.onClick as () => Promise<void>)();
    tree = await settle(list(), own);
    const alert = tree.find((node) => node.props.role === "alert");
    expect(alert).toBeDefined();
    expect(allText(tree)).toContain("The skill folder could not be found.");
    expect(allText(tree)).toContain("Lock s-rare?");
    expect(button(tree, "Lock s-rare")?.props["aria-pressed"]).toBe(false);
    expect(changed).toBe(0);
  });
});
