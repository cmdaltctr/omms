import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { arabicCount } from "../web/src/lib/i18n/arabic-count.ts";
import { skillText } from "../web/src/lib/i18n/skills.ts";
import { workflowReasonText } from "../web/src/lib/skills-api.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const DIALOG = read("../web/src/lib/components/skills/PromoteWorkflowDialog.tsx");
const IDEAS = read("../web/src/lib/components/skills/WorkflowLoopIdeas.tsx");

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
    expect(DIALOG).toMatch(/item\.ok \? Check : X/);
    expect(DIALOG).toContain('s(item.ok ? "Passed" : "Failed")');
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

  it("drops rows from the previous filter when the workflow list fails to load", () => {
    const load = IDEAS.slice(
      IDEAS.indexOf("const load = useCallback"),
      IDEAS.indexOf("}, [includeIneligible]);")
    );
    const failure = load.slice(load.indexOf("} else {"));
    expect(failure).toContain("setWorkflows([])");
  });
});
