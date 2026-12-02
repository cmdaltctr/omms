import { beforeEach, expect, it } from "bun:test";
import {
  allText,
  byType,
  installFetch,
  installReact,
  resetRender,
  settle,
  text,
  type Node,
} from "./space-kit.tsx";

installReact();

const { DiagnosticsSection } =
  await import("../src/lib/components/settings/DiagnosticsSection.tsx");
const { CaptureControls } = await import("../src/lib/components/settings/CaptureControls.tsx");
const { setLanguage } = await import("../src/lib/i18n/index.ts");
const { translateSettings } = await import("../src/lib/i18n/settings.ts");

const own = [DiagnosticsSection, CaptureControls];

function serveDiagnostics(usage?: unknown[]) {
  installFetch((request) => {
    if (request.path.startsWith("/api/settings/diagnostics")) {
      return {
        body: {
          byModel: [],
          byReason: [],
          recent: [],
          ...(usage !== undefined ? { usage } : {}),
        },
      };
    }
    if (request.path.startsWith("/api/settings/traces")) return { body: { traces: [] } };
    return {
      body: {
        revision: "r1",
        settings: {},
      },
    };
  });
}

function usageTable(tree: Node[]): Node | undefined {
  return byType(tree, "table").find((table) => {
    const caption =
      byType([table], "caption")[0] ??
      (Array.isArray(table.props.children)
        ? table.props.children.find((child: Node) => child?.type === "caption")
        : undefined);
    return (
      caption && text(caption.props.children) === translateSettings("Capture token usage", "en")
    );
  });
}

beforeEach(() => {
  resetRender();
  setLanguage("en");
});

it("shows an empty note instead of a table when no token usage was reported", async () => {
  serveDiagnostics([]);
  const tree = await settle(<DiagnosticsSection />, own);
  const words = allText(tree);
  expect(words).toContain("Capture token usage");
  expect(words).toContain("The capture model reported no token usage.");
  expect(usageTable(tree)).toBeUndefined();
});

it("treats omitted usage as empty without crashing", async () => {
  serveDiagnostics(undefined);
  const tree = await settle(<DiagnosticsSection />, own);
  expect(allText(tree)).toContain("The capture model reported no token usage.");
});

it("shows token totals per host and model with dash for unreported fields and no currency", async () => {
  serveDiagnostics([
    {
      host: "opencode",
      provider: "anthropic",
      model: "claude-sonnet-4",
      attempts: 12,
      reported: 10,
      inputTokens: 12345,
      outputTokens: 678,
      cacheReadTokens: 9000,
      cacheWriteTokens: 0,
    },
    {
      host: "pi",
      provider: null,
      model: null,
      attempts: 4,
      reported: 2,
      inputTokens: 500,
      outputTokens: 120,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    },
  ]);
  const tree = await settle(<DiagnosticsSection />, own);
  const words = allText(tree);
  expect(words).toContain("Capture token usage");
  for (const header of [
    "Host",
    "Model",
    "Input",
    "Output",
    "Cache read",
    "Cache write",
    "Reported",
  ]) {
    expect(words).toContain(header);
  }
  expect(words).toContain("OpenCode");
  expect(words).toContain("anthropic/claude-sonnet-4");
  expect(words).toContain("12,345");
  expect(words).toContain("678");
  expect(words).toContain("9,000");
  expect(words).toContain("0");
  expect(words).toContain("10 / 12");
  expect(words).toContain("Pi");
  expect(words).toContain("model not recorded");
  expect(words).toContain("-");
  expect(words).toContain("2 / 4");
  expect(words).not.toMatch(/\$|USD|\bcost\b|\bprice\b/i);

  const ltrSpans = tree.filter((node) => node.type === "span" && node.props.dir === "ltr");
  const ltrTexts = ltrSpans.map((node) => text(node.props.children));
  expect(ltrTexts).toContain("12,345");
  expect(ltrTexts).toContain("10 / 12");
  expect(ltrTexts).toContain("anthropic/claude-sonnet-4");
});

it("renders the capture token usage section in Chinese and Arabic", async () => {
  for (const lang of ["zh", "ar"] as const) {
    resetRender();
    setLanguage(lang);
    serveDiagnostics([
      {
        host: "claude-code",
        provider: "zai",
        model: "glm-5",
        attempts: 3,
        reported: 3,
        inputTokens: 100,
        outputTokens: 50,
        cacheReadTokens: null,
        cacheWriteTokens: null,
      },
    ]);
    const tree = await settle(<DiagnosticsSection />, own);
    const words = allText(tree);
    expect(words).toContain(translateSettings("Capture token usage", lang));
    for (const label of [
      "Host",
      "Model",
      "Input",
      "Output",
      "Cache read",
      "Cache write",
      "Reported",
    ]) {
      expect(translateSettings(label, lang)).not.toBe(label);
      expect(words).toContain(translateSettings(label, lang));
    }
    expect(words).not.toContain("Capture token usage");

    resetRender();
    serveDiagnostics([]);
    const emptyTree = await settle(<DiagnosticsSection />, own);
    expect(allText(emptyTree)).toContain(
      translateSettings("The capture model reported no token usage.", lang)
    );
  }
});
