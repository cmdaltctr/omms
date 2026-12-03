import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { arabicCount } from "../web/src/lib/i18n/arabic-count.ts";
import { skillText } from "../web/src/lib/i18n/skills.ts";
import { workflowReasonText } from "../web/src/lib/skills-api.ts";
import { workflowMetricsText } from "../web/src/lib/i18n/workflow-metrics.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const DIALOG = read("../web/src/lib/components/skills/PromoteWorkflowDialog.tsx");
const IDEAS = read("../web/src/lib/components/skills/WorkflowLoopIdeas.tsx");
const CHECKLIST = read("../web/src/lib/components/skills/LoopContractChecklist.tsx");

describe("workflow promotion UI (Devin review on PR 333)", () => {
  it("gives Arabic workflow counts their singular, dual, plural and tanween forms", () => {
    const forms = [1, 2, 3, 11, 100].map((n) => arabicCount("{count} workflows", n));
    expect(forms.every((text) => typeof text === "string")).toBe(true);
    expect(new Set(forms.slice(0, 4)).size).toBe(4);
    expect(forms[2]).toContain("3");
    expect(IDEAS).toContain('arabicCount("{count} workflows"');
  });

  it("translates known promotion refusal codes and keeps unknown server text", () => {
    const t = (key: string) => `T:${key}`;
    for (const code of ["exists", "ineligible", "read-only", "invalid-reply", "not-configured"]) {
      const text = workflowReasonText(code, "raw server text", t);
      expect(text.startsWith("T:")).toBe(true);
      expect(Object.hasOwn(skillText, text.slice(2))).toBe(true);
    }
    expect(workflowReasonText("something-new", "raw server text", t)).toBe("raw server text");
    expect(DIALOG.match(/workflowReasonText\((?:preview|submit)Failure\.code/g)?.length).toBe(2);
  });

  it("marks failed contract parts with a separate icon and a spoken pass or fail state", () => {
    expect(CHECKLIST).toMatch(/ok \? Check : X/);
    expect(CHECKLIST).toContain('s(ok ? "Passed" : "Failed")');
    expect(skillText).toHaveProperty("Passed");
    expect(skillText).toHaveProperty("Failed");
  });

  it("explains the disabled Show preview button with a tooltip and a linked hint", () => {
    expect(DIALOG).toContain("aria-describedby={previewHint ? previewHintId : undefined}");
    expect(DIALOG).toContain("<DisabledHint hint={previewHint} id={previewHintId}>");
  });

  it("mirrors forward arrows in right-to-left layouts", () => {
    for (const source of [DIALOG, IDEAS]) {
      expect(source).toContain('<ArrowRight className="rtl:-scale-x-100" aria-hidden="true" />');
      expect(source).not.toContain('<ArrowRight aria-hidden="true" />');
    }
  });

  it("drops rows only when a failed load was for a different filter", () => {
    const load = IDEAS.slice(
      IDEAS.indexOf("const load = useCallback"),
      IDEAS.indexOf("}, [includeIneligible]);")
    );
    const success = load.slice(load.indexOf("if (reply.ok)"), load.indexOf("} else {"));
    const failure = load.slice(load.indexOf("} else {"));
    expect(success).toContain("loadedFilter.current = includeIneligible");
    expect(failure).toContain("if (loadedFilter.current !== includeIneligible)");
    // Rows are cleared only inside the filter-changed branch.
    expect(failure.indexOf("setWorkflows([])")).toBeGreaterThan(
      failure.indexOf("if (loadedFilter.current !== includeIneligible)")
    );
    expect(failure.match(/setWorkflows\(\[\]\)/g)?.length).toBe(1);
    expect(failure).toContain("setError(reply.error)");
  });

  it("shows contract parts as not checked until a current preview exists", () => {
    expect(DIALOG).not.toMatch(/parts\.\w+ \?\? true/);
    expect(DIALOG).toContain(
      "const parts = preview && !previewLoading ? preview.contract.parts : null;"
    );
    expect(DIALOG).toContain("<LoopContractChecklist parts={parts} />");
    expect(CHECKLIST).toContain("ok === null ? Circle");
    expect(CHECKLIST).toContain('s("Not checked yet")');
    expect(skillText).toHaveProperty("Not checked yet");
  });

  it("names the size limit when an oversized preview blocks Create", () => {
    expect(DIALOG).toContain('preview?.contract.missing.includes("too-large")');
    expect(DIALOG).toContain('s("The generated SKILL.md is larger than 100 KB.")');
  });

  it("explains controls that are blocked while the proposal saves", () => {
    expect(DIALOG).toContain("showCloseButton={!submitting}");
    expect(DIALOG).toContain('const savingHint = submitting ? s("Saving…") : ""');
    expect(DIALOG).toContain("<DisabledHint hint={savingHint} id={cancelHintId}>");
    expect(DIALOG).toMatch(/created\s*\?\s*""\s*:\s*submitting\s*\?\s*savingHint/);
  });

  it("uses plural forms for run and step counts in every language", () => {
    const t = (key: string) => key;
    const metrics = { frequency: 1, steps: 2, confidence: 0.5, readinessScore: 0.4 };
    const en = workflowMetricsText(metrics, "en", t);
    expect(en).toContain("1 run ·");
    expect(en).toContain("2 steps");
    expect(workflowMetricsText({ ...metrics, frequency: 2, steps: 1 }, "en", t)).toMatch(
      /2 runs · 1 step ·/
    );
    const ar = workflowMetricsText({ ...metrics, frequency: 2 }, "ar", t);
    expect(ar).toContain(arabicCount("{count} runs", 2)!);
    expect(arabicCount("{count} runs", 2)).not.toContain("2");
    expect(arabicCount("{count} steps", 3)).toContain("3");
    for (const source of [DIALOG, IDEAS]) {
      expect(source).toContain("workflowMetricsText(");
      expect(source).not.toContain("{runs} runs");
    }
  });

  it("shows checklist states as visible text", () => {
    expect(CHECKLIST).not.toContain('className="sr-only"');
    expect(CHECKLIST).toContain('s(ok ? "Passed" : "Failed")');
  });

  it("keeps save progress and save errors in the pinned footer", () => {
    // The status strip sits after the scrolling body, just above the footer buttons.
    const strip = DIALOG.indexOf('data-slot="promote-status"');
    expect(strip).toBeGreaterThan(-1);
    const footer = DIALOG.slice(strip, DIALOG.indexOf("</DialogFooter>"));
    const body = DIALOG.slice(DIALOG.indexOf("overflow-y-auto"), strip);
    expect(footer).toContain("Creating pending proposal…");
    expect(footer.indexOf("<DialogFooter")).toBeGreaterThan(footer.indexOf("{submitError}"));
    expect(footer).toContain("{submitError}");
    expect(body).not.toContain("{submitError}");
  });

  it("links a reason to form fields disabled by saving or by no watched folders", () => {
    expect(DIALOG).toContain("const fieldHint = ");
    expect(DIALOG).toMatch(/const folderHint =\s/);
    expect(DIALOG.match(/aria-describedby=\{fieldHint \? fieldHintId : undefined\}/g)?.length).toBe(
      3
    );
    expect(DIALOG).toContain("aria-describedby={folderHint ? folderHintId : undefined}");
    expect(DIALOG).toContain("<DisabledHint hint={folderHint} id={folderHintId}");
  });
});
