import { describe, expect, test } from "bun:test";
import type { PreferenceItem } from "../src/core/user-preferences/format.js";
import {
  REVERSAL_CUE,
  STOP_WORDS,
  filterReplyForGuardMode,
  guardContradictions,
  stripQuotedIssueText,
} from "../src/core/user-preferences/guard.js";

describe("user-preferences guard", () => {
  const commitItem: PreferenceItem = {
    id: "p1",
    text: "Add a Tested with line to every commit message.",
    state: "confirmed",
    support: 2,
  };
  const tabsCandidate: PreferenceItem = {
    id: "p4",
    text: "Indent YAML configuration with tabs.",
    state: "candidate",
    support: 1,
  };
  const retiredTabs: PreferenceItem = {
    id: "p9",
    text: "Indent YAML configuration with tabs.",
    state: "retired",
    support: 2,
  };

  test("stripQuotedIssueText removes issue tags, code fences (including unclosed) and lazy blockquotes", () => {
    const pasted = [
      "Fix the parser bug.",
      "<issue>",
      "Stop adding Tested with lines to commit messages.",
      "</issue>",
      "<traceback class='py'>",
      "never use tabs",
      "</traceback>",
      "> Do not add comments",
      "lazy continuation line in the quote",
      "",
      "Keep existing tests green.",
      "````python",
      "```",
      "# inner shorter fence does not close outer 4-backtick fence",
      "# stop doing everything",
    ].join("\n");

    const stripped = stripQuotedIssueText(pasted);
    expect(stripped).toContain("Fix the parser bug.");
    expect(stripped).toContain("Keep existing tests green.");
    expect(stripped).not.toContain("Tested with");
    expect(stripped).not.toContain("tabs");
    expect(stripped).not.toContain("comments");
    expect(stripped).not.toContain("lazy continuation");
    expect(stripped).not.toContain("stop doing everything");
  });

  test("D8: a pasted <issue> reversal retires nothing", () => {
    const message = [
      "Please fix this bug.",
      "<issue>",
      "Stop adding the Tested with line to every commit message.",
      "</issue>",
    ].join("\n");

    expect(
      guardContradictions(
        [{ contradicts: "p1" }, { supports: "p4" }],
        [message],
        [commitItem, tabsCandidate]
      )
    ).toEqual([{ supports: "p4" }]);
  });

  test("D8: a cue naming another item keeps the target", () => {
    const message = "Don't use tabs in YAML.";
    expect(
      guardContradictions(
        [{ contradicts: "p1" }, { contradicts: "p4" }],
        [message],
        [commitItem, tabsCandidate]
      )
    ).toEqual([{ contradicts: "p4" }]);
  });

  test("D8: a cue naming only a retired item does not set anyKnownNamed", () => {
    const message = "Stop using tabs in YAML.";
    // Because p9 is retired, it is filtered out of knownItems; no live item matches "tabs",
    // so anyKnownNamed stays false rather than blocking p1 via a retired keyword hit.
    expect(
      guardContradictions([{ contradicts: "p1" }], [message], [commitItem, retiredTabs])
    ).toEqual([{ contradicts: "p1" }]);
  });

  test("D8: no cue drops every contradiction under full, while strip lets contradictions pass", () => {
    const cueFree = "Going forward, please keep the Tested with line out of commit messages.";
    expect(REVERSAL_CUE.test(cueFree)).toBe(false);
    expect(
      filterReplyForGuardMode(
        "full",
        [{ contradicts: "p1" }, { supports: "p4" }],
        [cueFree],
        [commitItem, tabsCandidate]
      )
    ).toEqual([{ supports: "p4" }]);
    expect(
      filterReplyForGuardMode(
        "strip",
        [{ contradicts: "p1" }, { supports: "p4" }],
        [cueFree],
        [commitItem, tabsCandidate]
      )
    ).toEqual([{ contradicts: "p1" }, { supports: "p4" }]);
  });

  test("D8: a cue naming no item lets contradictions pass (known gap)", () => {
    const genericCue = "Don't do that any more.";
    expect(REVERSAL_CUE.test(genericCue)).toBe(true);
    expect(
      guardContradictions(
        [{ contradicts: "p1" }, { contradicts: "p4" }],
        [genericCue],
        [commitItem, tabsCandidate]
      )
    ).toEqual([{ contradicts: "p1" }, { contradicts: "p4" }]);
  });

  test("D8: a French reversal retires nothing under full", () => {
    const french = "N'ajoute plus la ligne Tested with.";
    expect(REVERSAL_CUE.test(french)).toBe(false);
    expect(guardContradictions([{ contradicts: "p1" }], [french], [commitItem])).toEqual([]);
  });

  test("STOP_WORDS excludes generic words from keyword matching", () => {
    expect(STOP_WORDS.has("line")).toBe(true);
    expect(STOP_WORDS.has("message")).toBe(true);
    expect(STOP_WORDS.has("commit")).toBe(false);
  });
});
