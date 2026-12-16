import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  extractCompetitorInjection,
  type RecorderEnv,
  registerRequestRecorder,
  resolveSafeRecordDir,
} from "./request-recorder.js";

type Handler = (event: Record<string, unknown>, ctx: Record<string, unknown>) => unknown;

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
  }
  return value;
}

function buildFakePi(): { api: ExtensionAPI; handlers: Map<string, Handler[]> } {
  const handlers = new Map<string, Handler[]>();
  const api = {
    on(eventName: string, handler: Handler) {
      const list = handlers.get(eventName) ?? [];
      list.push(handler);
      handlers.set(eventName, list);
    },
  } as unknown as ExtensionAPI;
  return { api, handlers };
}

describe("Experiment 32 neutral request-recorder (Gate 3.3)", () => {
  test("alters zero bytes of prompt, systemPrompt, and provider payload while recording metrics under output/", () => {
    const scratch = mkdtempSync(join(tmpdir(), "exp32-recorder-"));
    try {
      const outputRoot = join(scratch, "output");
      const recordDir = join(outputRoot, "smoke", "claude-sonnet-5-5", "R-r1", "recorder");
      const env: RecorderEnv = {
        EXP32_OUTPUT_ROOT: outputRoot,
        EXP32_RECORD_DIR: recordDir,
        EXP32_PHASE: "smoke",
        EXP32_ARM: "R",
        EXP32_RUN_ID: "smoke/claude-sonnet-5-5/R/r1",
        EXP32_POSITION: "2",
        EXP32_TURN: "1",
        EXP32_SMOKE_MARKERS: JSON.stringify([
          "<user-preferences>",
          "SMOKE_MARKER_SPHINX_88",
          "ABSENT_MARKER",
        ]),
        EXP32_SAVE_SMOKE_PAYLOAD: "1",
      };

      const { api, handlers } = buildFakePi();
      registerRequestRecorder(api, env);

      const systemPrompt = [
        "You are a coding assistant.",
        "<user-preferences>\n## Confirmed\n- Use British spelling in comments.\n</user-preferences>",
        "<user_profile>\n- Prefers concise summaries.\n</user_profile>",
        "<omms-retrieval>\n- SMOKE_MARKER_SPHINX_88\n</omms-retrieval>",
      ].join("\n\n");
      const userPrompt = "Fix the regression in sphinx/builders/html.py without breaking existing tests.";

      const agentEvent = deepFreeze({
        type: "before_agent_start",
        prompt: userPrompt,
        systemPrompt,
      });
      const agentSnapshotBefore = Buffer.from(JSON.stringify(agentEvent), "utf8");

      for (const handler of handlers.get("before_agent_start") ?? []) {
        const result = handler(agentEvent, {});
        expect(result).toBeUndefined();
      }
      const agentSnapshotAfter = Buffer.from(JSON.stringify(agentEvent), "utf8");
      expect(Buffer.compare(agentSnapshotBefore, agentSnapshotAfter)).toBe(0);

      const providerPayload = deepFreeze({
        model: "claude-sonnet-5-5-20261001",
        max_tokens: 16384,
        thinking: { type: "enabled", budget_tokens: 8192 },
        system: [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }],
        messages: [
          {
            role: "user",
            content: [{ type: "text", text: userPrompt }],
          },
        ],
      });
      const payloadBytesBefore = Buffer.from(JSON.stringify(providerPayload), "utf8");
      const expectedPayloadSha = createHash("sha256").update(payloadBytesBefore).digest("hex");

      const providerEvent = deepFreeze({
        type: "before_provider_request",
        payload: providerPayload,
      });

      for (const handler of handlers.get("before_provider_request") ?? []) {
        const result = handler(providerEvent, {});
        expect(result).toBeUndefined();
      }
      const payloadBytesAfter = Buffer.from(JSON.stringify(providerEvent.payload), "utf8");
      expect(Buffer.compare(payloadBytesBefore, payloadBytesAfter)).toBe(0);

      const agentLines = readFileSync(join(recordDir, "agent-starts.jsonl"), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      expect(agentLines).toHaveLength(1);
      expect(agentLines[0]?.promptBytes).toBe(Buffer.byteLength(userPrompt, "utf8"));
      expect(agentLines[0]?.systemPromptBytes).toBe(Buffer.byteLength(systemPrompt, "utf8"));
      expect(Number(agentLines[0]?.userPreferencesChars)).toBeGreaterThan(0);
      expect(Number(agentLines[0]?.userProfileChars)).toBeGreaterThan(0);
      expect(Number(agentLines[0]?.ommsRetrievalChars)).toBeGreaterThan(0);
      expect(agentLines[0]?.markersFound).toEqual({
        "<user-preferences>": true,
        SMOKE_MARKER_SPHINX_88: true,
        ABSENT_MARKER: false,
      });

      const reqLines = readFileSync(join(recordDir, "provider-requests.jsonl"), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      expect(reqLines).toHaveLength(1);
      expect(reqLines[0]?.payloadBytes).toBe(payloadBytesBefore.byteLength);
      expect(reqLines[0]?.payloadSha256).toBe(expectedPayloadSha);
      expect(reqLines[0]?.markersFound).toEqual({
        "<user-preferences>": true,
        SMOKE_MARKER_SPHINX_88: true,
        ABSENT_MARKER: false,
      });

      const savedSmokePayload = readFileSync(join(recordDir, "smoke-payload-1.json"), "utf8").trim();
      expect(Buffer.compare(Buffer.from(savedSmokePayload, "utf8"), payloadBytesBefore)).toBe(0);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("refuses to write anywhere outside EXP32_OUTPUT_ROOT or non-output directories", () => {
    const scratch = mkdtempSync(join(tmpdir(), "exp32-recorder-jail-"));
    try {
      const outputRoot = join(scratch, "output");
      const escapedDir = join(scratch, "outside-recorder");

      expect(
        resolveSafeRecordDir({
          EXP32_OUTPUT_ROOT: outputRoot,
          EXP32_RECORD_DIR: escapedDir,
        })
      ).toBeNull();

      expect(
        resolveSafeRecordDir({
          EXP32_OUTPUT_ROOT: join(scratch, "not-an-output-folder"),
          EXP32_RECORD_DIR: join(scratch, "not-an-output-folder", "sub"),
        })
      ).toBeNull();

      const { api, handlers } = buildFakePi();
      registerRequestRecorder(api, {
        EXP32_OUTPUT_ROOT: outputRoot,
        EXP32_RECORD_DIR: escapedDir,
      });

      const payload = deepFreeze({ model: "claude-sonnet-5-5", messages: [{ role: "user", content: "hi" }] });
      const before = JSON.stringify(payload);
      for (const handler of handlers.get("before_provider_request") ?? []) {
        expect(handler({ type: "before_provider_request", payload }, {})).toBeUndefined();
      }
      expect(JSON.stringify(payload)).toBe(before);
      expect(existsSync(escapedDir)).toBe(false);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("records character counts and SHA-256 of memory-derived competitor blocks while ignoring static tool help", () => {
    const scratch = mkdtempSync(join(tmpdir(), "exp32-recorder-comp-"));
    try {
      const outputRoot = join(scratch, "output");
      const recordDir = join(outputRoot, "smoke", "C1-a2", "recorder");
      const { api, handlers } = buildFakePi();
      registerRequestRecorder(api, {
        EXP32_OUTPUT_ROOT: outputRoot,
        EXP32_RECORD_DIR: recordDir,
        EXP32_PHASE: "smoke",
        EXP32_ARM: "C1",
        EXP32_POSITION: "3",
        EXP32_TURN: "1",
        EXP32_LEARNING_HINTS: JSON.stringify(["django", "ForeignKey", "CombinedExpression"]),
      });

      const hsStaticPages =
        "<hindsight_pages>\nThis project has a Hindsight memory + pages.\nNo pages yet — Hindsight is still learning this project; they'll appear as it processes.\n</hindsight_pages>";
      const hsPreamble =
        "Automatically retrieved by Hindsight from this workspace's own memory.\nNever attribute memory that did not contribute.\nIf you VERIFY this memory is wrong or outdated, CORRECT the record — the newer fact supersedes the stale one in future retrieval.";
      const hsCrossRepoBody =
        "The bank holds nothing that bears on this goal. Its recorded sessions concern Django fixes — `ForeignKey.validate()` in `django/db/models/fields/related.py` and `CombinedExpression.as_sql` in `django/db/models/expressions.py`.";
      const hsEmptyBankBody =
        "The bank holds nothing that bears on this goal: searches of both consolidated observations and raw memories for `VotingClassifier` returned no records at all.";

      const c1Payload = deepFreeze({
        model: "claude-sonnet-5-5-20261001",
        system: [{ type: "text", text: "You are a coding assistant." }],
        messages: [
          { role: "user", content: [{ type: "text", text: "Fix VotingClassifier sample_weight bug." }] },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `${hsStaticPages}\n\n<hindsight_memory>\n${hsPreamble}\n\n${hsCrossRepoBody}\n</hindsight_memory>`,
              },
            ],
          },
        ],
      });
      for (const handler of handlers.get("before_provider_request") ?? []) {
        expect(handler({ type: "before_provider_request", payload: c1Payload }, {})).toBeUndefined();
      }

      const rawJsonl = readFileSync(join(recordDir, "provider-requests.jsonl"), "utf8");
      expect(rawJsonl.includes("ForeignKey.validate")).toBe(false);
      const reqLine = JSON.parse(rawJsonl.trim()) as Record<string, unknown>;
      expect(reqLine.competitorSource).toBe("hindsight");
      expect(reqLine.competitorInjected).toBe(true);
      expect(reqLine.competitorMemoryChars).toBe(hsCrossRepoBody.length);
      expect(reqLine.competitorMemorySha256).toBe(
        createHash("sha256").update(hsCrossRepoBody, "utf8").digest("hex")
      );
      expect(reqLine.competitorMentionsLearningSessions).toBe(true);

      const c1dSummary = extractCompetitorInjection(
        {
          system: "You are a coding assistant.",
          messages: [
            {
              role: "user",
              content: `${hsStaticPages}\n\n<hindsight_memory>\n${hsPreamble}\n\n${hsEmptyBankBody}\n</hindsight_memory>`,
            },
          ],
        },
        ["django", "ForeignKey"]
      );
      expect(c1dSummary.competitorSource).toBe("hindsight");
      expect(c1dSummary.competitorInjected).toBe(false);
      expect(c1dSummary.competitorMemoryChars).toBe(0);
      expect(c1dSummary.competitorMemorySha256).toBeNull();
      expect(c1dSummary.competitorRawChars).toBeGreaterThan(0);
      expect(c1dSummary.competitorMentionsLearningSessions).toBe(false);

      const cmMemoryBody =
        "Access Claude-Mem Rules + Tools: ~/.claude-mem/RULES-AND-TOOLS.md\n\n### Dec 14, 2026\n1 7:25p ○ ForeignKey.validate() switched to base manager in Django";
      const c2Summary = extractCompetitorInjection(
        { system: `\n\n<claude-mem-context>\n${cmMemoryBody}\n</claude-mem-context>\n\nYou are a coding assistant.` },
        ["django", "ForeignKey"]
      );
      expect(c2Summary.competitorSource).toBe("claude-mem");
      expect(c2Summary.competitorInjected).toBe(true);
      expect(c2Summary.competitorMemoryChars).toBe(cmMemoryBody.length);
      expect(c2Summary.competitorMemorySha256).toBe(
        createHash("sha256").update(cmMemoryBody, "utf8").digest("hex")
      );
      expect(c2Summary.competitorMentionsLearningSessions).toBe(true);

      const cmStatusBanner =
        "# claude-mem status\n\nThis project has no memory yet. This session will seed it.\n\nThis message disappears once the first observation or session summary lands.";
      const c2dSummary = extractCompetitorInjection(
        { system: `\n\n<claude-mem-context>\n${cmStatusBanner}\n</claude-mem-context>\n\nYou are a coding assistant.` },
        ["django", "ForeignKey"]
      );
      expect(c2dSummary.competitorSource).toBe("claude-mem");
      expect(c2dSummary.competitorInjected).toBe(false);
      expect(c2dSummary.competitorMemoryChars).toBe(0);
      expect(c2dSummary.competitorMemorySha256).toBeNull();
      expect(c2dSummary.competitorRawChars).toBe(cmStatusBanner.length);
      expect(c2dSummary.competitorMentionsLearningSessions).toBe(false);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
