import { beforeEach, expect, it, mock } from "bun:test";

const calls: Array<{ html: string; config: Record<string, unknown> | undefined }> = [];

mock.module("dompurify", () => ({
  default: {
    sanitize: (html: string, config?: Record<string, unknown>) => {
      calls.push({ html, config });
      return html;
    },
  },
}));

const { MARKDOWN_SANITIZE_CONFIG, renderMarkdown } = await import("../src/lib/markdown.ts");

beforeEach(() => {
  calls.length = 0;
});

it("passes a strict Markdown allowlist and disables style, form, img, button, and data attributes", () => {
  renderMarkdown("**hello** [link](https://example.com)");
  expect(calls).toHaveLength(1);
  const config = calls[0]!.config;
  expect(config).toBe(MARKDOWN_SANITIZE_CONFIG);
  expect(config?.ALLOW_DATA_ATTR).toBe(false);

  const allowedTags = config?.ALLOWED_TAGS as string[];
  expect(allowedTags).toContain("p");
  expect(allowedTags).toContain("a");
  expect(allowedTags).toContain("code");
  expect(allowedTags).toContain("pre");
  expect(allowedTags).not.toContain("style");
  expect(allowedTags).not.toContain("form");
  expect(allowedTags).not.toContain("img");
  expect(allowedTags).not.toContain("button");

  const allowedAttr = config?.ALLOWED_ATTR as string[];
  expect(allowedAttr).toContain("href");
  expect(allowedAttr).not.toContain("style");

  const forbidTags = config?.FORBID_TAGS as string[];
  for (const tag of ["style", "form", "input", "button", "img", "svg", "script", "iframe"]) {
    expect(forbidTags).toContain(tag);
  }
  expect(config?.FORBID_ATTR).toContain("style");
});
