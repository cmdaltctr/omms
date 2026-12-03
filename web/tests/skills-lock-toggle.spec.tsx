import { beforeEach, describe, expect, it } from "bun:test";
import { allText, byType, installFetch, installReact, resetRender, settle } from "./space-kit.tsx";

installReact();

const { UnusedSkills } = await import("../src/lib/components/skills/UnusedSkills.tsx");
const { UnusedSkillRow } = await import("../src/lib/components/skills/UnusedSkillRow.tsx");
const { SkillLockToggle } = await import("../src/lib/components/skills/SkillLockToggle.tsx");
const { Button } = await import("../src/lib/components/ui/button.tsx");
const { Lock } = await import("lucide-react");

const own = [UnusedSkills, UnusedSkillRow, SkillLockToggle];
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

  it("locks a skill, shows the wait, then shows it locked and reloads the list", async () => {
    let release: () => void = () => {};
    const requests = installFetch(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ body: { success: true, code: "ok", data: {} } });
        })
    );
    let tree = await settle(list(), own);
    const pending = (button(tree, "Lock s-rare")!.props.onClick as () => Promise<void>)();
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
    expect(button(tree, "Unlock s-rare")?.props["aria-pressed"]).toBe(true);
    expect(changed).toBe(1);
  });

  it("unlocks a locked skill through the unlock route", async () => {
    const requests = installFetch(() => ({ body: { success: true, code: "ok", data: {} } }));
    let tree = await settle(list(), own);
    await (button(tree, "Unlock s-kept")!.props.onClick as () => Promise<void>)();
    tree = await settle(list(), own);
    expect(requests.map((request) => request.path)).toEqual(["/api/skills/unlock"]);
    expect(button(tree, "Lock s-kept")?.props["aria-pressed"]).toBe(false);
    expect(changed).toBe(1);
  });

  it("says what went wrong and keeps the old state when the server refuses", async () => {
    installFetch(() => ({
      status: 404,
      body: { success: false, code: "not-found", error: "Skill not found" },
    }));
    let tree = await settle(list(), own);
    await (button(tree, "Lock s-rare")!.props.onClick as () => Promise<void>)();
    tree = await settle(list(), own);
    const alert = tree.find((node) => node.props.role === "alert");
    expect(alert).toBeDefined();
    expect(allText(tree)).toContain("The skill folder could not be found.");
    expect(button(tree, "Lock s-rare")?.props["aria-pressed"]).toBe(false);
    expect(changed).toBe(0);
  });
});
