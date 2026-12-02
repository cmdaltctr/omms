import { describe, expect, it } from "bun:test";
import {
  addCaptureUsage,
  sanitiseCaptureUsage,
  usageFromAnthropic,
  usageFromGemini,
  usageFromOpenAIChat,
  usageFromOpenAIResponses,
  usageFromPi,
} from "../src/services/ai/capture-usage.js";

describe("capture usage normalisers", () => {
  it("normalises Anthropic usage including cache read and cache creation tokens", () => {
    expect(
      usageFromAnthropic({
        input_tokens: 1200,
        output_tokens: 180,
        cache_read_input_tokens: 400,
        cache_creation_input_tokens: 250,
      })
    ).toEqual({
      inputTokens: 1200,
      outputTokens: 180,
      cacheReadTokens: 400,
      cacheWriteTokens: 250,
    });
  });

  it("normalises OpenAI chat completion usage with cached prompt tokens", () => {
    expect(
      usageFromOpenAIChat({
        prompt_tokens: 900,
        completion_tokens: 120,
        prompt_tokens_details: { cached_tokens: 300 },
      })
    ).toEqual({
      inputTokens: 900,
      outputTokens: 120,
      cacheReadTokens: 300,
      cacheWriteTokens: null,
    });
  });

  it("normalises OpenAI Responses usage with cached input tokens", () => {
    expect(
      usageFromOpenAIResponses({
        input_tokens: 800,
        output_tokens: 95,
        input_tokens_details: { cached_tokens: 200 },
      })
    ).toEqual({
      inputTokens: 800,
      outputTokens: 95,
      cacheReadTokens: 200,
      cacheWriteTokens: null,
    });
  });

  it("normalises Gemini usageMetadata fields", () => {
    expect(
      usageFromGemini({
        promptTokenCount: 1500,
        candidatesTokenCount: 220,
        cachedContentTokenCount: 600,
      })
    ).toEqual({
      inputTokens: 1500,
      outputTokens: 220,
      cacheReadTokens: 600,
      cacheWriteTokens: null,
    });
  });

  it("normalises Pi usage fields", () => {
    expect(
      usageFromPi({
        input: 700,
        output: 85,
        cacheRead: 150,
        cacheWrite: 45,
      })
    ).toEqual({
      inputTokens: 700,
      outputTokens: 85,
      cacheReadTokens: 150,
      cacheWriteTokens: 45,
    });
  });

  it("returns undefined for missing, null, non-object, or empty usage", () => {
    for (const normalise of [
      usageFromAnthropic,
      usageFromOpenAIChat,
      usageFromOpenAIResponses,
      usageFromGemini,
      usageFromPi,
    ]) {
      expect(normalise(undefined)).toBeUndefined();
      expect(normalise(null)).toBeUndefined();
      expect(normalise("1200")).toBeUndefined();
      expect(normalise([])).toBeUndefined();
      expect(normalise({})).toBeUndefined();
    }
  });

  it("turns string, NaN, Infinity, and negative values into null per field", () => {
    expect(
      usageFromAnthropic({
        input_tokens: "1200",
        output_tokens: 180,
        cache_read_input_tokens: Number.NaN,
        cache_creation_input_tokens: -5,
      })
    ).toEqual({
      inputTokens: null,
      outputTokens: 180,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    });

    expect(
      usageFromOpenAIChat({
        prompt_tokens: Number.POSITIVE_INFINITY,
        completion_tokens: "50",
        prompt_tokens_details: { cached_tokens: -1 },
      })
    ).toBeUndefined();

    expect(
      usageFromOpenAIResponses({
        input_tokens: 10,
        output_tokens: Number.NEGATIVE_INFINITY,
        input_tokens_details: "invalid",
      })
    ).toEqual({
      inputTokens: 10,
      outputTokens: null,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    });

    expect(
      usageFromGemini({
        promptTokenCount: "100",
        candidatesTokenCount: Number.NaN,
        cachedContentTokenCount: Number.POSITIVE_INFINITY,
      })
    ).toBeUndefined();

    expect(
      usageFromPi({
        input: -1,
        output: "99",
        cacheRead: Number.NaN,
        cacheWrite: 0,
      })
    ).toEqual({
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheWriteTokens: 0,
    });
  });

  it("preserves zero as 0 and never null", () => {
    expect(
      usageFromAnthropic({
        input_tokens: 0,
        output_tokens: 0,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
      })
    ).toEqual({
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    });
    expect(
      usageFromOpenAIChat({
        prompt_tokens: 0,
        completion_tokens: 0,
        prompt_tokens_details: { cached_tokens: 0 },
      })
    ).toEqual({
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: null,
    });
    expect(
      usageFromPi({
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
      })
    ).toBeDefined();
  });

  it("includes Gemini thoughtsTokenCount in outputTokens when reported", () => {
    expect(
      usageFromGemini({
        promptTokenCount: 100,
        candidatesTokenCount: 20,
        thoughtsTokenCount: 80,
      })
    ).toEqual({
      inputTokens: 100,
      outputTokens: 100,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    });
    expect(
      usageFromGemini({
        promptTokenCount: 50,
        thoughtsTokenCount: 80,
      })
    ).toEqual({
      inputTokens: 50,
      outputTokens: 80,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    });
    expect(
      usageFromGemini({
        promptTokenCount: 50,
        candidatesTokenCount: 20,
        thoughtsTokenCount: "bad",
      })
    ).toEqual({
      inputTokens: 50,
      outputTokens: 20,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    });
    expect(
      usageFromGemini({
        promptTokenCount: 50,
        candidatesTokenCount: 20,
      })
    ).toEqual({
      inputTokens: 50,
      outputTokens: 20,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    });
  });
});

describe("addCaptureUsage", () => {
  it("returns the defined side when one side is undefined", () => {
    const u = {
      inputTokens: 100,
      outputTokens: 20,
      cacheReadTokens: null,
      cacheWriteTokens: 5,
    };
    expect(addCaptureUsage(undefined, undefined)).toBeUndefined();
    expect(addCaptureUsage(undefined, u)).toEqual(u);
    expect(addCaptureUsage(u, undefined)).toEqual(u);
  });

  it("sums across loop iterations and preserves null only when both sides are null", () => {
    const first = {
      inputTokens: 100,
      outputTokens: 20,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    };
    const second = {
      inputTokens: 250,
      outputTokens: 40,
      cacheReadTokens: 50,
      cacheWriteTokens: null,
    };
    const third = {
      inputTokens: 0,
      outputTokens: 10,
      cacheReadTokens: 25,
      cacheWriteTokens: null,
    };

    let total = addCaptureUsage(undefined, first);
    total = addCaptureUsage(total, second);
    total = addCaptureUsage(total, third);

    expect(total).toEqual({
      inputTokens: 350,
      outputTokens: 70,
      cacheReadTokens: 75,
      cacheWriteTokens: null,
    });
  });

  it("treats null + 50 as 50", () => {
    expect(
      addCaptureUsage(
        { inputTokens: null, outputTokens: 10, cacheReadTokens: null, cacheWriteTokens: null },
        { inputTokens: 50, outputTokens: null, cacheReadTokens: null, cacheWriteTokens: null }
      )
    ).toEqual({
      inputTokens: 50,
      outputTokens: 10,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    });
  });
});

describe("sanitiseCaptureUsage", () => {
  it("returns a 4-field CaptureTokenUsage with invalid or missing fields as null", () => {
    expect(sanitiseCaptureUsage(undefined)).toEqual({
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    });
    expect(sanitiseCaptureUsage(null)).toEqual({
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    });
    expect(sanitiseCaptureUsage("not an object")).toEqual({
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    });
    expect(
      sanitiseCaptureUsage({
        inputTokens: 1200,
        outputTokens: "180",
        cacheReadTokens: Number.NaN,
        cacheWriteTokens: -5,
      })
    ).toEqual({
      inputTokens: 1200,
      outputTokens: null,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    });
    expect(
      sanitiseCaptureUsage({
        inputTokens: 0,
        outputTokens: 20,
      })
    ).toEqual({
      inputTokens: 0,
      outputTokens: 20,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    });
  });
});
