import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import type { PreferencesFile } from "../src/core/user-preferences/format.js";
import {
  USER_PREFERENCES_INTRO,
  USER_PREFERENCES_TAG,
  estimateTokens,
  selectForInjection,
} from "../src/core/user-preferences/block.js";

describe("user-preferences injection block", () => {
  const intro =
    "The user stated these standing preferences in earlier sessions. Follow them unless the current request says otherwise.";

  const mixedFile: PreferencesFile = {
    items: [
      {
        id: "p3",
        text: "Add a regression test with every fix.",
        state: "confirmed",
        support: 3,
      },
      {
        id: "p2",
        text: "Draft candidate ignored.",
        state: "candidate",
        support: 1,
      },
      {
        id: "p1",
        text: "Keep the final message short.",
        state: "confirmed",
        support: 2,
      },
      {
        id: "p4",
        text: "Retired item ignored.",
        state: "retired",
        support: 2,
      },
    ],
  };

  const oneBlock = `<user-preferences>\n${intro}\n- Add a regression test with every fix.\n</user-preferences>`;
  const twoBlock = `<user-preferences>\n${intro}\n- Add a regression test with every fix.\n- Keep the final message short.\n</user-preferences>`;

  test("constants match the tested tag and intro sentence", () => {
    expect(USER_PREFERENCES_TAG).toBe("user-preferences");
    expect(USER_PREFERENCES_INTRO).toBe(intro);
  });

  test("selects confirmed items in file order with SHA-256 fingerprint", () => {
    const expectedHash = createHash("sha256").update(twoBlock, "utf8").digest("hex");
    expect(selectForInjection(mixedFile, 400)).toEqual({
      ids: ["p3", "p1"],
      text: twoBlock,
      estTokens: Math.ceil(twoBlock.length / 4),
      fingerprint: expectedHash,
    });
  });

  test("empty confirmed set returns empty text and empty fingerprint", () => {
    const candidatesOnly: PreferencesFile = {
      items: [
        { id: "p1", text: "Candidate", state: "candidate", support: 1 },
        { id: "p2", text: "Retired", state: "retired", support: 2 },
      ],
    };
    expect(selectForInjection(candidatesOnly, 400)).toEqual({
      ids: [],
      text: "",
      estTokens: 0,
      fingerprint: "",
    });
  });

  test("budget boundary and break-not-skip rule stop at the first item exceeding the budget", () => {
    const fileWithFour: PreferencesFile = {
      items: [
        { id: "p1", text: "Add a regression test with every fix.", state: "confirmed", support: 2 },
        { id: "p2", text: "Keep the final message short.", state: "confirmed", support: 2 },
        {
          id: "p3",
          text: "Write exhaustive migration runbooks covering rollback verification and checksum steps for every schema release.",
          state: "confirmed",
          support: 2,
        },
        { id: "p4", text: "Use Bun.", state: "confirmed", support: 2 },
      ],
    };

    // Budget big enough for p1 + p2 + p4, but p3 pushes past the budget: must stop at [p1, p2] and not skip to p4.
    const twoPlusShortBlock = `<user-preferences>\n${intro}\n- Add a regression test with every fix.\n- Keep the final message short.\n- Use Bun.\n</user-preferences>`;
    const budgetAllowingShortFourth = estimateTokens(twoPlusShortBlock);
    const cut = selectForInjection(fileWithFour, budgetAllowingShortFourth);
    expect(cut.ids).toEqual(["p1", "p2"]);
    expect(cut.text).toBe(twoBlock);

    // Exact boundary tests on twoConfirmed.
    const twoTokens = estimateTokens(twoBlock);
    expect(selectForInjection(mixedFile, twoTokens).ids).toEqual(["p3", "p1"]);
    expect(selectForInjection(mixedFile, twoTokens - 1)).toEqual({
      ids: ["p3"],
      text: oneBlock,
      estTokens: estimateTokens(oneBlock),
      fingerprint: createHash("sha256").update(oneBlock, "utf8").digest("hex"),
    });
    expect(selectForInjection(mixedFile, estimateTokens(oneBlock) - 1)).toEqual({
      ids: [],
      text: "",
      estTokens: 0,
      fingerprint: "",
    });
  });
});
