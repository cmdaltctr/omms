import { describe, expect, it } from "bun:test";
import type { ReactElement, ReactNode } from "react";
import * as react from "react";

type Node = ReactElement<{ children?: ReactNode; [key: string]: unknown }>;
function find(node: ReactNode, predicate: (node: Node) => boolean): Node[] {
  if (!react.isValidElement(node)) {
    return Array.isArray(node) ? node.flatMap((child) => find(child, predicate)) : [];
  }
  const element = node as Node;
  return [...(predicate(element) ? [element] : []), ...find(element.props.children, predicate)];
}

describe("selectedSection", () => {
  it("picks the section matching the hash and falls back to the fallback or first section", async () => {
    const { selectedSection } = await import("../src/lib/page-sections.ts");
    const sections = [{ id: "sec-a" }, { id: "sec-b" }, { id: "sec-c" }] as const;
    expect(selectedSection("/skills", sections)).toBe("sec-a");
    expect(selectedSection("/skills#sec-b", sections)).toBe("sec-b");
    expect(selectedSection("/skills#unknown", sections)).toBe("sec-a");
    expect(selectedSection("/skills#unknown", sections, "sec-c")).toBe("sec-c");
    expect(selectedSection("/skills#unknown", sections, "not-in-list")).toBe("sec-a");
  });
});

describe("SectionChips", () => {
  it("renders a wrapping group with pressed state, optional counts and onSelect callbacks", async () => {
    const { SectionChips } = await import("../src/lib/components/SectionChips.tsx");
    const clicked: string[] = [];
    const tree = SectionChips({
      sections: [
        { id: "skills-section-ranked", label: "Skills" },
        { id: "skills-section-pending", label: "Pending proposals", count: 2 },
        { id: "skills-section-recent", label: "Recent proposals", count: 0 },
      ],
      selected: "skills-section-pending",
      groupLabel: "Sections",
      onSelect: (id) => clicked.push(id),
    });

    const groups = find(tree, (n) => n.props.role === "group");
    expect(groups).toHaveLength(1);
    expect(groups[0]!.props["aria-label"]).toBe("Sections");
    expect(String(groups[0]!.props.className)).toContain("flex-wrap");

    const buttons = find(tree, (n) => "aria-pressed" in n.props);
    expect(buttons).toHaveLength(3);
    expect(buttons.map((b) => b.props["aria-pressed"])).toEqual([false, true, false]);
    expect(buttons.map((b) => b.props.children)).toEqual([
      "Skills",
      "Pending proposals (2)",
      "Recent proposals",
    ]);

    (buttons[0]!.props.onClick as () => void)();
    expect(clicked).toEqual(["skills-section-ranked"]);
  });
});
