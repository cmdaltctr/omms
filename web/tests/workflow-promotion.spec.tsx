import { beforeEach, describe, expect, it } from "bun:test";
import type {
  FolderRow,
  PromotableWorkflow,
  Proposal,
  WorkflowPreviewData,
} from "../src/lib/skills-api.ts";
import { allText, byText, installFetch, installReact, resetRender, settle } from "./space-kit.tsx";

installReact();

const FOLDERS: FolderRow[] = [
  { path: "/home/dev/.agents/skills", display: "~/.agents/skills", skills: 3, exists: true },
];

const ELIGIBLE_WF: PromotableWorkflow = {
  id: "wf_111122223333",
  description: "Implement an OpenSpec change end to end in a dedicated worktree",
  steps: [
    "Verify worktree root and branch",
    "Write failing tests first",
    "Run bun run ci:local",
    "Ask user before commit and push",
  ],
  frequency: 484,
  confidence: 0.57,
  lastSeen: 1_700_000_000_000,
  pendingValidation: false,
  eligible: true,
  ineligibleReasons: [],
  readinessScore: 0.72,
  suggestedName: "implement-an-openspec-change-end-to-end",
  matchedSkills: ["openspec-apply-change", "s-handoff"],
  existingProposalId: null,
};

const INELIGIBLE_WF: PromotableWorkflow = {
  ...ELIGIBLE_WF,
  id: "wf_444455556666",
  description: "Draft unvalidated scratch loop",
  frequency: 12,
  pendingValidation: true,
  eligible: false,
  ineligibleReasons: ["pending-validation"],
  readinessScore: 0.45,
  suggestedName: "draft-unvalidated-scratch-loop",
  matchedSkills: [],
};

const PREVIEW: WorkflowPreviewData = {
  content:
    "---\nname: openspec-loop\ndescription: Run loop\n---\n## When to use\n...\n## Workflow steps\n1. A\n2. B\n3. C\n## Verify-and-retry loop\n- Max retries: 3\n- Exhaustion rule: stop\n## Stop gates\n- commit, push, merge, destructive\n",
  summary: "Loop-ready skill promoted offline",
  skillName: "openspec-loop",
  skillPath: "/home/dev/.agents/skills/openspec-loop/SKILL.md",
  maxRetries: 3,
  workflow: ELIGIBLE_WF,
  contract: {
    valid: true,
    parts: {
      frontmatterAndTriggers: true,
      orderedSteps: true,
      verifyAndRetryLoop: true,
      stopGates: true,
    },
    missing: [],
  },
  existingProposalId: null,
};

const CREATED_PROPOSAL: Proposal = {
  id: "prop-loop-1",
  kind: "new",
  skillName: "openspec-loop",
  skillPath: "/home/dev/.agents/skills/openspec-loop/SKILL.md",
  content: PREVIEW.content,
  diff: "+---",
  summary: PREVIEW.summary,
  evidenceTurnIds: [],
  state: "pending",
  appliedBy: null,
  draftedBy: "workflow",
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
};

beforeEach(() => {
  resetRender();
  (globalThis as any).window = {
    __OMMS_TOKEN__: "test-token",
    location: { pathname: "/user-profile", hash: "" },
    history: { pushState: () => {}, replaceState: () => {} },
    addEventListener: () => {},
  };
});

describe("Workflow-to-loop-skill UI components", () => {
  it("PromoteWorkflowDialog loads preview, shows 4-part contract, discloses External API cost, and promotes on confirm", async () => {
    const { PromoteWorkflowDialog } =
      await import("../src/lib/components/skills/PromoteWorkflowDialog.tsx");
    const { Button } = await import("../src/lib/components/ui/button.tsx");
    const { Callout } = await import("../src/lib/components/skills/Callout.tsx");
    const { HuePill } = await import("../src/lib/components/skills/HuePill.tsx");
    const own = [PromoteWorkflowDialog, Callout, HuePill];

    const calls = installFetch((req) => {
      if (req.path === "/api/skills/workflows/preview") {
        return { body: { success: true, code: "preview", data: PREVIEW } };
      }
      if (req.path === "/api/skills/workflows/promote") {
        return {
          body: {
            success: true,
            code: "proposed",
            data: {
              proposal: CREATED_PROPOSAL,
              workflow: ELIGIBLE_WF,
              contract: PREVIEW.contract,
              path: CREATED_PROPOSAL.skillPath,
            },
          },
        };
      }
      return { status: 404, body: { success: false, code: "not-found", error: "unexpected" } };
    });

    let jumpedTo: string | null = null;
    const el = (
      <PromoteWorkflowDialog
        workflow={ELIGIBLE_WF}
        folders={FOLDERS}
        onPromoted={() => {}}
        onOpenPending={(id) => {
          jumpedTo = id;
        }}
        onClose={() => {}}
      />
    );
    let tree = await settle(el, own);

    expect(calls.some((c) => c.path === "/api/skills/workflows/preview")).toBe(true);
    expect(calls.some((c) => c.path === "/api/skills/workflows/promote")).toBe(false);
    const text = allText(tree);
    expect(text).toContain("4-part loop contract");
    expect(text).toContain("Deterministic (offline, no model call)");
    expect(text).toContain("No model call. Saves a pending proposal only.");

    // Switching mode to External API discloses cost before confirmation.
    const selects = tree.filter(
      (node) => typeof node.props?.onChange === "function" && node.props.value === "offline"
    );
    expect(selects.length).toBeGreaterThan(0);
    selects[0]!.props.onChange({ target: { value: "model" } });
    tree = await settle(el, own);
    expect(allText(tree)).toContain("may incur cost");

    // Switch back to offline and confirm.
    const modeSelect = tree.find(
      (node) => typeof node.props?.onChange === "function" && node.props.value === "model"
    );
    modeSelect!.props.onChange({ target: { value: "offline" } });
    tree = await settle(el, own);

    const submitBtn = byText(tree, Button, "Create pending proposal")[0];
    expect(submitBtn).toBeDefined();
    submitBtn!.props.onClick();
    tree = await settle(el, own);

    const promoteCall = calls.find((c) => c.path === "/api/skills/workflows/promote");
    expect(promoteCall).toBeDefined();
    expect(allText(tree)).toContain("prop-loop-1");
    const reviewBtn = byText(tree, Button, "Review in Pending proposals")[0];
    expect(reviewBtn).toBeDefined();
    reviewBtn!.props.onClick();
    expect(jumpedTo).toBe("prop-loop-1");
  });

  it("PromoteWorkflowDialog pins header/footer when preview expands, validates raw Max retries, isolates RTL folder value, and retains inputs on error", async () => {
    const { PromoteWorkflowDialog } =
      await import("../src/lib/components/skills/PromoteWorkflowDialog.tsx");
    const { Button } = await import("../src/lib/components/ui/button.tsx");
    const { DialogContent, DialogFooter, DialogHeader } =
      await import("../src/lib/components/ui/dialog.tsx");
    const { Input } = await import("../src/lib/components/ui/input.tsx");
    const { Select } = await import("../src/lib/components/ui/select.tsx");
    const { Callout } = await import("../src/lib/components/skills/Callout.tsx");
    const { HuePill } = await import("../src/lib/components/skills/HuePill.tsx");
    const own = [PromoteWorkflowDialog, Callout, HuePill];

    installFetch((req) => {
      if (req.path === "/api/skills/workflows/preview") {
        return { body: { success: true, code: "preview", data: PREVIEW } };
      }
      if (req.path === "/api/skills/workflows/promote") {
        return {
          status: 409,
          body: {
            success: false,
            code: "exists",
            error: "/skills/custom-slug/SKILL.md already exists",
          },
        };
      }
      return { status: 404, body: { success: false, code: "not-found", error: "unexpected" } };
    });

    const el = (
      <PromoteWorkflowDialog
        workflow={ELIGIBLE_WF}
        folders={FOLDERS}
        onPromoted={() => {}}
        onOpenPending={() => {}}
        onClose={() => {}}
      />
    );
    let tree = await settle(el, own);

    // Bounded flex column layout keeps header/footer pinned while middle body scrolls.
    const dialogContent = tree.find((n) => n.type === DialogContent);
    const dialogHeader = tree.find((n) => n.type === DialogHeader);
    const dialogFooter = tree.find((n) => n.type === DialogFooter);
    expect(String(dialogContent?.props.className)).toContain("flex-col");
    expect(String(dialogContent?.props.className)).toContain("overflow-hidden");
    expect(String(dialogHeader?.props.className)).toContain("shrink-0");
    expect(String(dialogFooter?.props.className)).toContain("shrink-0");

    // Folder Select isolates value direction via valueDir="ltr" (not wrapping whole Select in dir="ltr").
    const folderSelect = tree.find((n) => n.type === Select && n.props.value === FOLDERS[0]!.path);
    expect(folderSelect?.props.valueDir).toBe("ltr");

    // Preview expands and collapses cleanly.
    const showPreviewBtn = byText(tree, Button, "Show preview")[0];
    expect(showPreviewBtn).toBeDefined();
    showPreviewBtn!.props.onClick();
    tree = await settle(el, own);
    expect(allText(tree)).toContain("Hide preview");
    expect(allText(tree)).toContain("Max retries: 3");

    // Clearing Max retries keeps empty string (does not snap to "0"), uses dir="ltr", and shows role="alert".
    const retriesInput = tree.find((n) => n.type === Input && n.props.type === "number");
    expect(retriesInput?.props.dir).toBe("ltr");
    retriesInput!.props.onChange({ target: { value: "" } });
    tree = await settle(el, own);
    const clearedRetries = tree.find((n) => n.type === Input && n.props.type === "number");
    expect(clearedRetries?.props.value).toBe("");
    const alerts = tree.filter((n) => n.props?.role === "alert");
    expect(alerts.length).toBeGreaterThan(0);

    // Restore valid retries, edit name, trigger submit error, and confirm inputs are kept + alert has dir="auto".
    clearedRetries!.props.onChange({ target: { value: "5" } });
    const nameInput = tree.find((n) => n.type === Input && n.props.type !== "number");
    nameInput!.props.onChange({ target: { value: "custom-slug" } });
    tree = await settle(el, own);

    const submitBtn = byText(tree, Button, "Create pending proposal")[0];
    submitBtn!.props.onClick();
    tree = await settle(el, own);
    const submitAlert = tree.find(
      (n) => n.props?.role === "alert" && String(n.props.children).includes("already exists")
    );
    expect(submitAlert).toBeDefined();
    expect(submitAlert?.props.dir).toBe("auto");
    const keptName = tree.find((n) => n.type === Input && n.props.type !== "number");
    expect(keptName?.props.value).toBe("custom-slug");
  });

  it("WorkflowLoopIdeas lists workflows, shows matched skills, and toggles ineligible rows with reasons", async () => {
    const { WorkflowIdeaRow, WorkflowLoopIdeas } =
      await import("../src/lib/components/skills/WorkflowLoopIdeas.tsx");
    const { HuePill } = await import("../src/lib/components/skills/HuePill.tsx");
    const { PagedList } = await import("../src/lib/components/paged-list/index.ts");
    const own = [WorkflowLoopIdeas, WorkflowIdeaRow, HuePill, PagedList];

    const calls = installFetch((req) => {
      if (req.path.startsWith("/api/skills/workflows")) {
        const all = req.path.includes("includeIneligible=true");
        const waitingWf = { ...ELIGIBLE_WF, existingProposalId: "prop-waiting-99" };
        return {
          body: {
            success: true,
            code: "ok",
            data: {
              workflows: all ? [waitingWf, INELIGIBLE_WF] : [waitingWf],
              total: 2,
              eligibleCount: 1,
              folders: [FOLDERS[0]!.path],
            },
          },
        };
      }
      return { body: { success: true, code: "preview", data: PREVIEW } };
    });

    let openedPending: string | null = null;
    const el = (
      <WorkflowLoopIdeas
        folders={FOLDERS}
        onPromoted={() => {}}
        onOpenPending={(id) => {
          openedPending = id;
        }}
      />
    );
    let tree = await settle(el, own);

    expect(calls.some((c) => c.path === "/api/skills/workflows")).toBe(true);
    expect(allText(tree)).toContain("From profile workflows");
    expect(allText(tree)).toContain(ELIGIBLE_WF.description);
    expect(allText(tree)).not.toContain(INELIGIBLE_WF.description);

    // Waiting proposal jump button routes straight to Pending proposals.
    const { Button } = await import("../src/lib/components/ui/button.tsx");
    const waitingBtn = byText(tree, Button, "Review waiting proposal")[0];
    expect(waitingBtn).toBeDefined();
    waitingBtn!.props.onClick();
    expect(openedPending).toBe("prop-waiting-99");

    // Toggle Show ineligible workflows on.
    const checkbox = tree.find((node) => typeof node.props?.onCheckedChange === "function");
    expect(checkbox).toBeDefined();
    checkbox!.props.onCheckedChange(true);
    tree = await settle(el, own);
    expect(calls.some((c) => c.path.includes("includeIneligible=true"))).toBe(true);
    expect(allText(tree)).toContain(INELIGIBLE_WF.description);
    expect(allText(tree)).toContain("Pending validation");
  });

  it("WorkflowPromoteAction enables promotion for eligible workflows and disables with reason for ineligible ones", async () => {
    const { WorkflowPromoteAction } =
      await import("../src/lib/components/explorer/WorkflowPromoteAction.tsx");
    const { Button } = await import("../src/lib/components/ui/button.tsx");
    const own = [WorkflowPromoteAction];

    let opened = false;
    const eligibleTree = await settle(
      <WorkflowPromoteAction
        item={{
          description: ELIGIBLE_WF.description,
          steps: ELIGIBLE_WF.steps,
          frequency: 484,
          confidence: 0.57,
          pendingValidation: false,
        }}
        onPromote={() => {
          opened = true;
        }}
      />,
      own
    );
    const btn = byText(eligibleTree, Button, "Promote to loop skill")[0];
    expect(btn).toBeDefined();
    expect(btn!.props.disabled).toBeFalsy();
    btn!.props.onClick();
    expect(opened).toBe(true);

    resetRender();
    const blockedTree = await settle(
      <WorkflowPromoteAction
        item={{
          description: INELIGIBLE_WF.description,
          steps: INELIGIBLE_WF.steps,
          frequency: 12,
          confidence: 0.5,
          pendingValidation: true,
        }}
        onPromote={() => {}}
      />,
      own
    );
    const blockedBtn = byText(blockedTree, Button, "Promote to loop skill")[0];
    expect(blockedBtn).toBeDefined();
    expect(blockedBtn!.props.disabled).toBe(true);
    const blockedText = allText(blockedTree);
    expect(blockedText).toContain("Pending validation");

    // When overview() fails while workflows() succeeds with folders, fall back to wfReply.data.folders.
    resetRender();
    const { PromoteWorkflowDialog } =
      await import("../src/lib/components/skills/PromoteWorkflowDialog.tsx");
    const { Callout } = await import("../src/lib/components/skills/Callout.tsx");
    const { HuePill } = await import("../src/lib/components/skills/HuePill.tsx");
    installFetch((req) => {
      if (req.path.startsWith("/api/skills/workflows/preview")) {
        return { body: { success: true, code: "preview", data: PREVIEW } };
      }
      if (req.path.startsWith("/api/skills/workflows")) {
        return {
          body: {
            success: true,
            code: "ok",
            data: {
              workflows: [ELIGIBLE_WF],
              total: 1,
              eligibleCount: 1,
              folders: [FOLDERS[0]!.path],
            },
          },
        };
      }
      return { status: 500, body: { success: false, code: "error", error: "overview down" } };
    });

    const fallbackEl = (
      <WorkflowPromoteAction
        item={{
          description: ELIGIBLE_WF.description,
          steps: ELIGIBLE_WF.steps,
          frequency: 484,
          confidence: 0.57,
          pendingValidation: false,
        }}
      />
    );
    const ownWithDialog = [WorkflowPromoteAction, PromoteWorkflowDialog, Callout, HuePill];
    let fbTree = await settle(fallbackEl, ownWithDialog);
    const fbBtn = byText(fbTree, Button, "Promote to loop skill")[0];
    fbBtn!.props.onClick();
    fbTree = await settle(fallbackEl, ownWithDialog);
    expect(allText(fbTree)).not.toContain("Add a watched folder in Watched folders");
    expect(allText(fbTree)).toContain("4-part loop contract");
  });
});
