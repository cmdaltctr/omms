import { describe, expect, test } from "bun:test";
import {
  parsePreferences,
  renderPreferences,
  type PreferencesFile,
} from "../src/core/user-preferences/format.js";
import {
  applyLearning,
  type EvidenceEvent,
  type LearningOptions,
  type LearningSession,
  type ModelItem,
} from "../src/core/user-preferences/lifecycle.js";

const SAMPLE = `# User preferences

Preferences learned from what you wrote. Edit or delete any line.
Only the items under "Confirmed" are sent to the agent.

## Confirmed

- [p1] Add a regression test with every fix. (support: 3 sessions)

## Candidates

- [p4] Keep the final message under 150 words. (support: 1 session)

## Retired
`;

function session(n: number, files: string[], projectPath = "/work/repo"): LearningSession {
  return {
    sessionId: `s${n}`,
    projectPath,
    changedFiles: files,
    at: `2026-12-08T00:00:0${n}Z`,
  };
}

function runSessions(
  start: PreferencesFile,
  steps: Array<{ items: ModelItem[]; session: LearningSession }>,
  options: LearningOptions = { confirmAfter: 2 }
): { file: PreferencesFile; evidence: EvidenceEvent[] } {
  let file = start;
  let evidence: EvidenceEvent[] = [];
  for (const step of steps) {
    const out = applyLearning(file, evidence, step.items, step.session, options);
    file = out.file;
    evidence = [...evidence, ...out.newEvidence];
  }
  return { file, evidence };
}

const empty: PreferencesFile = { items: [] };
const stateOf = (file: PreferencesFile, id: string) =>
  file.items.find((item) => item.id === id)?.state;

describe("user-preferences lifecycle", () => {
  test("confirmAfter is passed in and controls promotion", () => {
    const step = (n: number) => ({
      items: [{ new: "Add a regression test." }] as ModelItem[],
      session: session(n, [`f${n}.py`]),
    });

    const atTwoWithThresholdTwo = runSessions(empty, [step(1), step(2)], { confirmAfter: 2 });
    expect(atTwoWithThresholdTwo.file.items[0]).toMatchObject({
      id: "p1",
      state: "confirmed",
      support: 2,
    });

    const atTwoWithThresholdThree = runSessions(empty, [step(1), step(2)], { confirmAfter: 3 });
    expect(atTwoWithThresholdThree.file.items).toEqual([
      { id: "p1", text: "Add a regression test.", state: "candidate", support: 2 },
    ]);

    const atThreeWithThresholdThree = runSessions(empty, [step(1), step(2), step(3)], {
      confirmAfter: 3,
    });
    expect(atThreeWithThresholdThree.file.items[0]).toMatchObject({
      id: "p1",
      state: "confirmed",
      support: 3,
    });
  });

  test("the same relative path in two projects is not an overlap", () => {
    const item: ModelItem[] = [{ new: "Add a regression test with every fix." }];
    const out = runSessions(
      empty,
      [
        { items: item, session: session(1, ["setup.py"], "/work/a") },
        { items: [{ supports: "p1" }], session: session(2, ["setup.py"], "/work/b") },
      ],
      { confirmAfter: 2 }
    );
    expect(stateOf(out.file, "p1")).toBe("confirmed");
  });

  test("overlapping changed files block confirmation until an independent session arrives", () => {
    const items: ModelItem[] = [{ new: "Add a regression test." }];
    const shared = runSessions(
      empty,
      [
        { items, session: session(1, ["a.py", "shared.py"]) },
        { items, session: session(2, ["shared.py"]) },
      ],
      { confirmAfter: 2 }
    );
    expect(stateOf(shared.file, "p1")).toBe("candidate");

    const out = applyLearning(
      shared.file,
      shared.evidence,
      [{ supports: "p1" }],
      session(3, ["c.py"]),
      { confirmAfter: 2 }
    );
    expect(stateOf(out.file, "p1")).toBe("confirmed");
    expect(out.changes.confirmed).toEqual(["p1"]);
  });

  test("an item gains at most one support event per session, including normalised text matches", () => {
    const first = applyLearning(
      empty,
      [],
      [{ new: "Add a regression test." }, { new: "  add   a regression test! " }],
      session(1, ["a.py"]),
      { confirmAfter: 2 }
    );
    expect(first.newEvidence).toHaveLength(1);
    expect(first.changes.skipped).toBe(1);

    const again = applyLearning(
      first.file,
      first.newEvidence,
      [{ supports: "p1" }],
      session(1, ["a.py"]),
      { confirmAfter: 2 }
    );
    expect(again.newEvidence).toHaveLength(0);
    expect(again.file.items[0]?.support).toBe(1);
  });

  test("manual events never count as support", () => {
    const manualEvidence: EvidenceEvent[] = [
      {
        at: "2026-12-08T00:00:00Z",
        itemId: "p1",
        kind: "manual",
        action: "edit",
        sessionId: "web",
        projectPath: "",
        changedFiles: [],
        text: "Add a regression test.",
      },
    ];
    const file: PreferencesFile = {
      items: [{ id: "p1", text: "Add a regression test.", state: "candidate", support: 0 }],
    };
    const out = applyLearning(file, manualEvidence, [{ supports: "p1" }], session(1, ["a.py"]), {
      confirmAfter: 2,
    });
    expect(out.file.items[0]?.support).toBe(1);
    expect(out.file.items[0]?.state).toBe("candidate");
  });

  test("contradicting confirmed and candidate items records previousState on contradict events", () => {
    const parsed = parsePreferences(SAMPLE);
    const out = applyLearning(
      parsed,
      [],
      [{ contradicts: "p1" }, { contradicts: "p4" }],
      session(1, ["a.py"]),
      { confirmAfter: 2 }
    );
    expect(stateOf(out.file, "p1")).toBe("retired");
    expect(stateOf(out.file, "p4")).toBe("retired");
    expect(out.changes.retired).toEqual(["p1", "p4"]);
    expect(out.newEvidence).toEqual([
      expect.objectContaining({
        itemId: "p1",
        kind: "contradict",
        previousState: "confirmed",
      }),
      expect.objectContaining({
        itemId: "p4",
        kind: "contradict",
        previousState: "candidate",
      }),
    ]);

    // Contradicting an already retired item is skipped.
    const second = applyLearning(
      out.file,
      out.newEvidence,
      [{ contradicts: "p1" }],
      session(2, ["b.py"]),
      { confirmAfter: 2 }
    );
    expect(second.changes.skipped).toBe(1);
    expect(second.newEvidence).toHaveLength(0);
  });

  test("evidence for missing ids is ignored and never reused", () => {
    const items: ModelItem[] = [{ new: "Add a regression test." }];
    const built = runSessions(empty, [{ items, session: session(1, ["a.py"]) }], {
      confirmAfter: 2,
    });
    const deleted = parsePreferences(
      renderPreferences(built.file).replace(/^- \[p1\].*$/m, ""),
      built.evidence.map((e) => e.itemId)
    );
    expect(deleted.items).toEqual([]);

    const out = applyLearning(
      deleted,
      built.evidence,
      [{ new: "Add a regression test." }],
      session(2, ["b.py"]),
      { confirmAfter: 2 }
    );
    expect(out.file.items).toEqual([
      { id: "p2", text: "Add a regression test.", state: "candidate", support: 1 },
    ]);
  });

  test("support for a retired item starts a new candidate with a new id", () => {
    const retired = applyLearning(
      parsePreferences(SAMPLE),
      [],
      [{ contradicts: "p1" }],
      session(1, []),
      { confirmAfter: 2 }
    );
    const out = applyLearning(
      retired.file,
      retired.newEvidence,
      [{ supports: "p1" }],
      session(2, ["a.py"]),
      { confirmAfter: 2 }
    );
    expect(stateOf(out.file, "p1")).toBe("retired");
    expect(out.file.items.at(-1)).toEqual({
      id: "p5",
      text: "Add a regression test with every fix.",
      state: "candidate",
      support: 1,
    });

    const byText = applyLearning(
      retired.file,
      retired.newEvidence,
      [{ new: "Add a regression test with every fix." }],
      session(2, []),
      { confirmAfter: 2 }
    );
    expect(byText.changes.added).toEqual(["p5"]);
  });

  test("confirming a candidate appends a confirm evidence event that survives later retirement", () => {
    const s1 = applyLearning(empty, [], [{ new: "Leave a FIXME comment." }], session(1, ["a.py"]), {
      confirmAfter: 2,
    });
    expect(s1.newEvidence.filter((e) => e.kind === "confirm")).toHaveLength(0);

    const s2 = applyLearning(s1.file, s1.newEvidence, [{ supports: "p1" }], session(2, ["b.py"]), {
      confirmAfter: 2,
    });
    const evidenceAfterConfirm = [...s1.newEvidence, ...s2.newEvidence];
    expect(s2.changes.confirmed).toEqual(["p1"]);
    expect(evidenceAfterConfirm.filter((e) => e.kind === "confirm")).toHaveLength(1);

    const s3 = applyLearning(
      s2.file,
      evidenceAfterConfirm,
      [{ contradicts: "p1" }],
      session(3, ["c.py"]),
      { confirmAfter: 2 }
    );
    expect(s3.file.items[0]?.state).toBe("retired");
    expect(s3.newEvidence[0]?.previousState).toBe("confirmed");
    expect(
      [...evidenceAfterConfirm, ...s3.newEvidence].filter((e) => e.kind === "confirm")
    ).toHaveLength(1);
  });

  test("D6: two chat-only sessions in one project stay a candidate", () => {
    const out = runSessions(
      empty,
      [
        {
          items: [{ new: "Use British spelling in docs." }],
          session: session(1, [], "/work/repo"),
        },
        { items: [{ supports: "p1" }], session: session(2, [], "/work/repo") },
      ],
      { confirmAfter: 2 }
    );
    expect(stateOf(out.file, "p1")).toBe("candidate");
    expect(out.file.items[0]?.support).toBe(2);
  });

  test("D6: chat-only plus another project confirms", () => {
    const withCodingElsewhere = runSessions(
      empty,
      [
        {
          items: [{ new: "Use British spelling in docs." }],
          session: session(1, [], "/work/repo-a"),
        },
        { items: [{ supports: "p1" }], session: session(2, ["main.py"], "/work/repo-b") },
      ],
      { confirmAfter: 2 }
    );
    expect(stateOf(withCodingElsewhere.file, "p1")).toBe("confirmed");

    const withChatElsewhere = runSessions(
      empty,
      [
        {
          items: [{ new: "Use British spelling in docs." }],
          session: session(1, [], "/work/repo-a"),
        },
        { items: [{ supports: "p1" }], session: session(2, [], "/work/repo-b") },
      ],
      { confirmAfter: 2 }
    );
    expect(stateOf(withChatElsewhere.file, "p1")).toBe("confirmed");
  });

  test("D6: chat-only plus coding session in one project stays a candidate", () => {
    const out = runSessions(
      empty,
      [
        {
          items: [{ new: "Use British spelling in docs." }],
          session: session(1, [], "/work/repo"),
        },
        { items: [{ supports: "p1" }], session: session(2, ["main.py"], "/work/repo") },
      ],
      { confirmAfter: 2 }
    );
    expect(stateOf(out.file, "p1")).toBe("candidate");
    expect(out.file.items[0]?.support).toBe(2);
  });
});
