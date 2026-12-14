import { describe, expect, test } from "bun:test";
import {
  idNumber,
  nextFreeNumber,
  parsePreferences,
  renderPreferences,
} from "../src/core/user-preferences/format.js";

const SAMPLE = `# User preferences

Preferences learned from what you wrote. Edit or delete any line.
Only the items under "Confirmed" are sent to the agent.

## Confirmed

- [p1] Add a regression test with every fix. (support: 3 sessions)

## Candidates

- [p4] Keep the final message under 150 words. (support: 1 session)

## Retired
`;

describe("user-preferences format", () => {
  test("round trip of the prototype sample file keeps every item, state and count", () => {
    const parsed = parsePreferences(SAMPLE);
    expect(parsed.items).toEqual([
      {
        id: "p1",
        text: "Add a regression test with every fix.",
        state: "confirmed",
        support: 3,
      },
      {
        id: "p4",
        text: "Keep the final message under 150 words.",
        state: "candidate",
        support: 1,
      },
    ]);
    expect(renderPreferences(parsed)).toBe(SAMPLE);
    expect(parsePreferences(renderPreferences(parsed))).toEqual(parsed);
  });

  test("hand edits: unknown lines ignored, hand-moved line takes new section, missing id skips evidence ids", () => {
    const edited = `# User preferences
Some note the user typed.

## Confirmed
- [p4] Keep the final message under 150 words. (support: 1 session)
Free text that is not an item.
- Use British spelling in comments.

## Candidates

## Retired
- [p1] Add a regression test with every fix. (support: 3 sessions)
`;
    const parsed = parsePreferences(edited);
    expect(parsed.items).toEqual([
      {
        id: "p4",
        text: "Keep the final message under 150 words.",
        state: "confirmed",
        support: 1,
      },
      {
        id: "p5",
        text: "Use British spelling in comments.",
        state: "confirmed",
        support: 0,
      },
      {
        id: "p1",
        text: "Add a regression test with every fix.",
        state: "retired",
        support: 3,
      },
    ]);
    expect(renderPreferences(parsed)).not.toContain("Free text");
    expect(renderPreferences(parsed)).not.toContain("Some note");

    // Ids already used in evidence are never assigned to a hand-added line.
    expect(parsePreferences(edited, ["p9"]).items[1]?.id).toBe("p10");
  });

  test("first-id-wins when an id appears twice", () => {
    const duplicated = `# User preferences

## Confirmed
- [p2] First rule keeps p2. (support: 2 sessions)

## Candidates
- [p2] Duplicate id gets a fresh id. (support: 1 session)
`;
    const parsed = parsePreferences(duplicated, ["p3"]);
    expect(parsed.items).toEqual([
      { id: "p2", text: "First rule keeps p2.", state: "confirmed", support: 2 },
      { id: "p4", text: "Duplicate id gets a fresh id.", state: "candidate", support: 1 },
    ]);
  });

  test("ignores list items outside the three known sections", () => {
    const text = `# User preferences
- [p1] Before any section

## Notes
- [p2] Inside an unknown section

## Candidates
* [p3] Asterisk bullet in Candidates (support: 1 session)
`;
    const parsed = parsePreferences(text);
    expect(parsed.items).toEqual([
      { id: "p3", text: "Asterisk bullet in Candidates", state: "candidate", support: 1 },
    ]);
  });

  test("idNumber and nextFreeNumber compute sequential ids safely", () => {
    expect(idNumber("p12")).toBe(12);
    expect(idNumber("invalid")).toBe(0);
    expect(nextFreeNumber([])).toBe(1);
    expect(nextFreeNumber(["p2", "p9", "other"])).toBe(10);
  });

  test("normalises hand-edited uppercase [P1] ids so newly assigned ids never collide and duplicates deduplicate (UP-REV-05)", () => {
    expect(idNumber("P12")).toBe(12);
    expect(nextFreeNumber(["P1", "P9"])).toBe(10);

    const edited = `# User preferences

## Confirmed
- [P1] Hand-edited uppercase id
- Hand-edited line without id

## Candidates
- [p1] Duplicate lowercase id gets a fresh id
`;
    const parsed = parsePreferences(edited, ["P4"]);
    expect(parsed.items).toEqual([
      { id: "p1", text: "Hand-edited uppercase id", state: "confirmed", support: 0 },
      { id: "p5", text: "Hand-edited line without id", state: "confirmed", support: 0 },
      { id: "p6", text: "Duplicate lowercase id gets a fresh id", state: "candidate", support: 0 },
    ]);
  });
});
