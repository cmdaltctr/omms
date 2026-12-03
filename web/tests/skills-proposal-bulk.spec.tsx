import { beforeEach, describe, expect, it } from "bun:test";
import type { Proposal, ProposalSummary } from "../src/lib/skills-api.ts";
import { allText, byText, installFetch, installReact, resetRender, settle } from "./space-kit.tsx";

installReact();

const prop = (
  id: string,
  skillName: string,
  over: Partial<ProposalSummary> = {}
): ProposalSummary => ({
  id,
  kind: "improve",
  skillName,
  skillPath: `/home/u/.agents/skills/${skillName}/SKILL.md`,
  summary: `First line for ${skillName}\nSecond line detail`,
  evidenceTurnIds: [1],
  state: "pending",
  appliedBy: null,
  createdAt: 1000,
  updatedAt: 2000,
  added: 4,
  removed: 1,
  hasDiff: true,
  ...over,
});

const toFull = (p: ProposalSummary, state: Proposal["state"]): Proposal => ({
  id: p.id,
  kind: p.kind,
  skillName: p.skillName,
  skillPath: p.skillPath,
  content: "updated",
  diff: "+updated",
  summary: p.summary,
  evidenceTurnIds: p.evidenceTurnIds,
  state,
  appliedBy: state === "applied" ? "person" : null,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt + 500,
});

beforeEach(() => {
  resetRender();
});

describe("Group 9: ProposalDecisionDialog, card confirm, and bulk pending toolbar", () => {
  it("runs sequential calls in list order, shows progress and results, stays open on partial failure, closes on full success", async () => {
    const { ProposalDecisionDialog } =
      await import("../src/lib/components/skills/ProposalDecisionDialog.tsx");
    const { Button } = await import("../src/lib/components/ui/button.tsx");
    const { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } =
      await import("../src/lib/components/ui/dialog.tsx");
    const { ScrollArea } = await import("../src/lib/components/ui/scroll-area.tsx");
    const { HuePill } = await import("../src/lib/components/skills/HuePill.tsx");
    const own = [
      ProposalDecisionDialog,
      Button,
      Dialog,
      DialogContent,
      DialogDescription,
      DialogFooter,
      DialogHeader,
      DialogTitle,
      ScrollArea,
      HuePill,
    ];

    const p1 = prop("p1", "s-alpha");
    const p2 = prop("p2", "s-beta");
    const p3 = prop("p3", "s-gamma");
    const order: string[] = [];
    const changed: ProposalSummary[] = [];
    let closed = 0;

    installFetch((req) => {
      const id = (req.body as { id?: string } | undefined)?.id ?? "";
      order.push(`${req.path}:${id}`);
      if (req.path === "/api/skills/apply" && id === "p1") {
        return { body: { success: true, data: { proposal: toFull(p1, "applied") } } };
      }
      if (req.path === "/api/skills/apply" && id === "p2") {
        return {
          status: 409,
          body: {
            success: false,
            code: "stale",
            error: "The skill file changed since this draft.",
          },
        };
      }
      if (req.path === "/api/skills/apply" && id === "p3") {
        return { body: { success: true, data: { proposal: toFull(p3, "applied") } } };
      }
      return { status: 404, body: { success: false, error: "not found" } };
    });

    const settled: Array<ReadonlyMap<string, "ok" | "failed">> = [];
    const el = (
      <ProposalDecisionDialog
        action="apply"
        proposals={[p1, p2, p3]}
        onChange={(next) => changed.push(next)}
        onSettled={(res) => settled.push(res)}
        onClose={() => (closed += 1)}
      />
    );
    let tree = await settle(el, own);
    const initial = allText(tree);
    expect(initial).toContain("Apply 3 proposals?");
    expect(initial).toContain("OMMS writes each change to its SKILL.md file.");
    expect(initial).toContain("s-alpha");
    expect(initial).toContain("s-beta");
    expect(initial).toContain("s-gamma");
    expect(order).toEqual([]);

    const confirmBtn = byText(tree, "button", "Apply 3")[0]!;
    await (confirmBtn.props.onClick as () => Promise<void>)();
    tree = await settle(el, own);

    expect(order).toEqual(["/api/skills/apply:p1", "/api/skills/apply:p2", "/api/skills/apply:p3"]);
    expect(closed).toBe(0);
    const afterText = allText(tree);
    expect(afterText).toContain("Applied");
    expect(afterText).toContain("The skill file changed since this draft.");
    expect(changed.map((c) => `${c.id}:${c.state}`)).toEqual([
      "p1:applied",
      "p2:stale",
      "p3:applied",
    ]);
    expect(settled[0]?.get("p1")).toBe("ok");
    expect(settled[0]?.get("p2")).toBe("failed");
    expect(settled[0]?.get("p3")).toBe("ok");

    // Full success closes the dialog.
    resetRender();
    let closedAll = 0;
    installFetch((req) => {
      if (req.path === "/api/skills/reject" && (req.body as { id?: string })?.id === "p1") {
        return { body: { success: true, data: { proposal: toFull(p1, "rejected") } } };
      }
      return { status: 404, body: { success: false, error: "not found" } };
    });
    const elOk = (
      <ProposalDecisionDialog
        action="reject"
        proposals={[p1]}
        onChange={() => {}}
        onClose={() => (closedAll += 1)}
      />
    );
    const treeOk = await settle(elOk, own);
    expect(allText(treeOk)).toContain("Reject 1 proposal?");
    expect(allText(treeOk)).toContain("A reject cannot be undone.");
    const rejBtn = byText(treeOk, "button", "Reject")[0]!;
    await (rejBtn.props.onClick as () => Promise<void>)();
    await settle(elOk, own);
    expect(closedAll).toBe(1);
  });

  it("opens ProposalDecisionDialog on card Apply/Reject without sending a request until confirmed, and Cancel sends nothing", async () => {
    const { ProposalCard } = await import("../src/lib/components/skills/ProposalCard.tsx");
    const { ProposalDecisionDialog } =
      await import("../src/lib/components/skills/ProposalDecisionDialog.tsx");
    const { Button } = await import("../src/lib/components/ui/button.tsx");
    const { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } =
      await import("../src/lib/components/ui/dialog.tsx");
    const { ScrollArea } = await import("../src/lib/components/ui/scroll-area.tsx");
    const { HuePill } = await import("../src/lib/components/skills/HuePill.tsx");
    const own = [
      ProposalCard,
      ProposalDecisionDialog,
      Button,
      Dialog,
      DialogContent,
      DialogDescription,
      DialogFooter,
      DialogHeader,
      DialogTitle,
      ScrollArea,
      HuePill,
    ];

    const p1 = prop("p1", "s-alpha");
    const reqs = installFetch(() => ({
      body: { success: true, data: { proposal: toFull(p1, "rejected") } },
    }));

    const el = <ProposalCard proposal={p1} onChange={() => {}} />;
    let tree = await settle(el, own);

    const rejectBtn = byText(tree, "button", "Reject")[0]!;
    (rejectBtn.props.onClick as () => void)();
    tree = await settle(el, own);
    expect(reqs).toHaveLength(0);
    expect(allText(tree)).toContain("Reject 1 proposal?");

    const cancelBtn = byText(tree, "button", "Cancel")[0]!;
    (cancelBtn.props.onClick as () => void)();
    tree = await settle(el, own);
    expect(reqs).toHaveLength(0);
    expect(allText(tree)).not.toContain("Reject 1 proposal?");
  });

  it("disables Apply selected when two proposals belong to one skill, and keeps failed proposals selected", async () => {
    const { PendingProposals } = await import("../src/lib/components/skills/PendingProposals.tsx");
    const { ProposalList } = await import("../src/lib/components/skills/ProposalList.tsx");
    const { ProposalCard } = await import("../src/lib/components/skills/ProposalCard.tsx");
    const { ProposalDecisionDialog } =
      await import("../src/lib/components/skills/ProposalDecisionDialog.tsx");
    const { PagedList } = await import("../src/lib/components/paged-list/index.ts");
    const { Button } = await import("../src/lib/components/ui/button.tsx");
    const { Checkbox } = await import("../src/lib/components/ui/checkbox.tsx");
    const { Tooltip } = await import("../src/lib/components/ui/tooltip.tsx");
    const { ScrollArea } = await import("../src/lib/components/ui/scroll-area.tsx");
    const { HuePill } = await import("../src/lib/components/skills/HuePill.tsx");
    const { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } =
      await import("../src/lib/components/ui/dialog.tsx");
    const own = [
      PendingProposals,
      ProposalList,
      ProposalCard,
      ProposalDecisionDialog,
      PagedList,
      Button,
      Checkbox,
      Tooltip,
      ScrollArea,
      HuePill,
      Dialog,
      DialogContent,
      DialogDescription,
      DialogFooter,
      DialogHeader,
      DialogTitle,
    ];

    const p1 = prop("p1", "s-plan", { createdAt: 3000 });
    const p2 = prop("p2", "s-plan", { createdAt: 2000 });
    const p3 = prop("p3", "s-other", { createdAt: 1000 });

    installFetch((req) => {
      const id = (req.body as { id?: string } | undefined)?.id ?? "";
      if (req.path === "/api/skills/apply" && id === "p1") {
        return { status: 409, body: { success: false, code: "stale", error: "Stale file." } };
      }
      if (req.path === "/api/skills/apply" && id === "p3") {
        return { body: { success: true, data: { proposal: toFull(p3, "applied") } } };
      }
      return { status: 404, body: { success: false, error: "not found" } };
    });

    const findCheckboxes = (root: unknown): Array<{ props: Record<string, unknown> }> => {
      const out: Array<{ props: Record<string, unknown> }> = [];
      const walk = (node: unknown) => {
        if (!node || typeof node !== "object") return;
        if (Array.isArray(node)) {
          node.forEach(walk);
          return;
        }
        const n = node as { props?: Record<string, unknown>; children?: unknown[] };
        if (n.props?.["data-slot"] === "checkbox") out.push({ props: n.props });
        if (n.children) walk(n.children);
        if (n.props?.children) walk(n.props.children);
      };
      walk(root);
      return out;
    };

    const el = <PendingProposals proposals={[p1, p2, p3]} onChange={() => {}} />;
    let tree = await settle(el, own);

    // Select all -> selects p1, p2 (both s-plan) and p3.
    expect(findCheckboxes(tree)).toHaveLength(4); // Select all + 3 cards
    (findCheckboxes(tree)[0]!.props.onCheckedChange as () => void)();
    tree = await settle(el, own);

    const applySelBtn = (n: number) => byText(tree, "button", `Apply selected (${n})`)[0]!;
    const rejectSelBtn = (n: number) => byText(tree, "button", `Reject selected (${n})`)[0]!;
    expect(applySelBtn(3).props.disabled).toBe(true);
    expect(allText(tree)).toContain("Pick one proposal per skill");
    expect(rejectSelBtn(3).props.disabled).toBe(false);

    // Uncheck p2 -> indeterminate Select all, Apply selected (2) enabled.
    (findCheckboxes(tree)[2]!.props.onCheckedChange as () => void)();
    tree = await settle(el, own);
    expect(findCheckboxes(tree)[0]!.props.checked).toBe("indeterminate");
    expect(applySelBtn(2).props.disabled).toBe(false);

    // Run bulk apply of p1 (fails stale) + p3 (succeeds).
    (applySelBtn(2).props.onClick as () => void)();
    tree = await settle(el, own);
    const runBtn = byText(tree, "button", "Apply 2")[0]!;
    await (runBtn.props.onClick as () => Promise<void>)();
    tree = await settle(el, own);
    expect(allText(tree)).toContain("Stale file.");
    // Close dialog: p1 stays selected (count 1), p3 was removed from selection.
    const closeBtn = byText(tree, "button", "Close")[0]!;
    (closeBtn.props.onClick as () => void)();
    tree = await settle(el, own);
    expect(allText(tree)).toContain("Apply selected (1)");

    const { replyProblem } = await import("../src/lib/proposal-decisions.ts");
    expect(replyProblem("not-pending", "Proposal p1 is applied.")).toEqual({
      message: "This proposal has already been decided.",
      reload: true,
    });
    const { arabicCount } = await import("../src/lib/i18n/arabic-count.ts");
    expect(arabicCount("Apply {count} proposals?", 2)).toBe("تطبيق مقترحين؟");
    expect(arabicCount("Reject {count} proposals?", 2)).toBe("رفض مقترحين؟");
  });

  it("keeps dialog rows, title and failed selection intact when parent applies onChange in state", async () => {
    const { useState } = await import("react");
    const { PendingProposals } = await import("../src/lib/components/skills/PendingProposals.tsx");
    const { ProposalList } = await import("../src/lib/components/skills/ProposalList.tsx");
    const { ProposalCard } = await import("../src/lib/components/skills/ProposalCard.tsx");
    const { ProposalDecisionDialog } =
      await import("../src/lib/components/skills/ProposalDecisionDialog.tsx");
    const { PagedList } = await import("../src/lib/components/paged-list/index.ts");
    const { Button } = await import("../src/lib/components/ui/button.tsx");
    const { Checkbox } = await import("../src/lib/components/ui/checkbox.tsx");
    const { Tooltip } = await import("../src/lib/components/ui/tooltip.tsx");
    const { ScrollArea } = await import("../src/lib/components/ui/scroll-area.tsx");
    const { HuePill } = await import("../src/lib/components/skills/HuePill.tsx");
    const { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } =
      await import("../src/lib/components/ui/dialog.tsx");

    const p1 = prop("p1", "s-alpha", { createdAt: 2000 });
    const p2 = prop("p2", "s-beta", { createdAt: 1000 });

    function StatefulPending() {
      const [list, setList] = useState<ProposalSummary[]>([p1, p2]);
      return (
        <PendingProposals
          proposals={list}
          onChange={(next) =>
            setList((cur) => cur.map((item) => (item.id === next.id ? next : item)))
          }
        />
      );
    }

    const own = [
      StatefulPending,
      PendingProposals,
      ProposalList,
      ProposalCard,
      ProposalDecisionDialog,
      PagedList,
      Button,
      Checkbox,
      Tooltip,
      ScrollArea,
      HuePill,
      Dialog,
      DialogContent,
      DialogDescription,
      DialogFooter,
      DialogHeader,
      DialogTitle,
    ];

    installFetch((req) => {
      const id = (req.body as { id?: string } | undefined)?.id ?? "";
      if (req.path === "/api/skills/apply" && id === "p1") {
        return { status: 409, body: { success: false, code: "stale", error: "Stale file." } };
      }
      if (req.path === "/api/skills/apply" && id === "p2") {
        return { body: { success: true, data: { proposal: toFull(p2, "applied") } } };
      }
      return { status: 404, body: { success: false, error: "not found" } };
    });

    const findCheckboxes = (root: unknown): Array<{ props: Record<string, unknown> }> => {
      const out: Array<{ props: Record<string, unknown> }> = [];
      const walk = (node: unknown) => {
        if (!node || typeof node !== "object") return;
        if (Array.isArray(node)) {
          node.forEach(walk);
          return;
        }
        const n = node as { props?: Record<string, unknown>; children?: unknown[] };
        if (n.props?.["data-slot"] === "checkbox") out.push({ props: n.props });
        if (n.children) walk(n.children);
        if (n.props?.children) walk(n.props.children);
      };
      walk(root);
      return out;
    };

    const el = <StatefulPending />;
    let tree = await settle(el, own);
    (findCheckboxes(tree)[0]!.props.onCheckedChange as () => void)();
    tree = await settle(el, own);
    const applySel = byText(tree, "button", "Apply selected (2)")[0]!;
    (applySel.props.onClick as () => void)();
    tree = await settle(el, own);

    const runBtn = byText(tree, "button", "Apply 2")[0]!;
    await (runBtn.props.onClick as () => Promise<void>)();
    tree = await settle(el, own);

    const dialogTxt = allText(tree);
    expect(dialogTxt).toContain("Apply 2 proposals?");
    expect(dialogTxt).not.toContain("Apply 0 proposals?");
    expect(dialogTxt).toContain("Stale file.");
    expect(dialogTxt).toContain("Applied");

    const closeBtn = byText(tree, "button", "Close")[0]!;
    (closeBtn.props.onClick as () => void)();
    tree = await settle(el, own);
    expect(allText(tree)).toContain("Apply selected (1)");
  });
});
