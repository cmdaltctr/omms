import { beforeEach, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import {
  allText,
  byText,
  byType,
  installFetch,
  installReact,
  render,
  resetRender,
  settle,
  text,
  type Node,
  type Request,
} from "./space-kit.tsx";

installReact();

const { RerankerSection } = await import("../src/lib/components/memory/RerankerSection.tsx");
const { RerankerCutoffField } =
  await import("../src/lib/components/memory/RerankerCutoffField.tsx");
const { SettingRow } = await import("../src/lib/components/settings/SettingRow.tsx");
const { KeySourceField } = await import("../src/lib/components/settings/KeySourceField.tsx");
const { SettingsConfirmDialog } =
  await import("../src/lib/components/settings/SettingsConfirmDialog.tsx");
const { Button } = await import("../src/lib/components/ui/button.tsx");
const { Input } = await import("../src/lib/components/ui/input.tsx");
const { setLanguage } = await import("../src/lib/i18n/index.ts");
const { translateSettings } = await import("../src/lib/i18n/settings.ts");
const controls = await import("../src/lib/reranker-controls.ts");
const { SHARED_ROW_IDS } = await import("../src/lib/memory-sections.ts");

const own = [RerankerSection, RerankerCutoffField, SettingRow];
const element = <RerankerSection />;
const SERVER = "http://127.0.0.1:3008/v1";

type Secret = { set: boolean; source: string | null; reference: string | null };
function snapshotFixture(secret: Secret = { set: false, source: null, reference: null }) {
  return {
    revision: "rev-1",
    settings: {
      rerankerEnabled: { value: false, source: "default", globalValue: false },
      rerankerApiUrl: { value: undefined, source: "default" },
      rerankerModel: { value: undefined, source: "default" },
      rerankerTimeoutMs: { value: 4000, source: "default", globalValue: 4000 },
    },
    secrets: { rerankerApiKey: secret },
  };
}

let requests: Request[] = [];
type Reply = { status?: number; body: unknown } | undefined;
function serve(secret?: Secret, reply?: (request: Request) => Reply) {
  requests = installFetch((request) => {
    const custom = reply?.(request);
    if (custom) return custom;
    if (request.method === "PATCH") return { body: { revision: "rev-3" } };
    return { body: snapshotFixture(secret) };
  });
}
async function load(secret?: Secret, reply?: Parameters<typeof serve>[1]) {
  serve(secret, reply);
  return settle(element, own);
}
const after = () => render(element, own);
const flush = async () => {
  for (let tick = 0; tick < 6; tick++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const field = (tree: Node[], id: string) => byType(tree, Input).find((n) => n.props.id === id)!;
const enable = (tree: Node[]) => tree.find((n) => n.props.id === "reranker-enabled")!;
const setEnabled = (tree: Node[], checked: boolean) => enable(tree).props.onCheckedChange(checked);
const keyField = (tree: Node[]) => byType(tree, KeySourceField)[0]!;
const typeInto = (tree: Node[], id: string, value: string) =>
  field(tree, id).props.onChange({ target: { value } });
const statusLine = (tree: Node[]) =>
  text(tree.find((n) => n.props.role === "status" && n.type === "p")?.props.children);
async function fillServer(tree: Node[]) {
  setEnabled(tree, true);
  typeInto(after(), "reranker-url", SERVER);
  typeInto(after(), "reranker-model", "Qwen3-Reranker-0.6B");
  return after();
}
const click = async (tree: Node[], label: string) => {
  await byText(tree, Button, label)[0]!.props.onClick();
  await flush();
};
/** Confirms the dialog a Save opened, as the user does, and lets the request finish. */
const confirm = async () => {
  await byType(after(), SettingsConfirmDialog)[0]!.props.onConfirm();
  await flush();
};

beforeEach(() => {
  resetRender();
  setLanguage("en");
});

it("shows the default state: switch off, empty fields, timeout 4000, unchanged search", async () => {
  const tree = await load();
  const words = allText(tree);
  expect(words).toContain("Reranker");
  expect(enable(tree).props.checked).toBe(false);
  expect(field(tree, "reranker-url").props.value).toBe("");
  expect(field(tree, "reranker-model").props.value).toBe("");
  expect(field(tree, "reranker-timeout").props.value).toBe("4000");
  expect(field(tree, "reranker-min-score").props.value).toBe("");
  expect(words).toContain(
    "When set, recall may inject no memories for a prompt if none reaches this score."
  );
  expect(words).toContain("Search is unchanged while the switch is off.");
  expect(words).toContain(
    "The reranker sends the prompt and the text of candidate memories to the server URL. A server on the same machine is recommended."
  );
  expect(words).toContain(
    "A project file cannot change these settings. The reranker settings are global only."
  );
  expect(words).not.toContain("leaves this machine");
});

it("leads each row with a plain name and shows the config key as secondary text", async () => {
  const tree = await load();
  const words = allText(tree);
  for (const [name, key] of [
    ["Reorder results with a reranker", "rerankerEnabled"],
    ["Reranker server address", "rerankerApiUrl"],
    ["Reranker model", "rerankerModel"],
    ["Reranker key", "rerankerApiKey"],
    ["Reranker wait time", "rerankerTimeoutMs"],
    ["Minimum score", "rerankerMinScore"],
  ] as const) {
    expect(words, name).toContain(name);
    expect(words.indexOf(name), key).toBeLessThan(words.indexOf(key));
    const code = tree.find((n) => n.type === "code" && text(n.props.children) === key);
    expect(code?.props.dir, key).toBe("ltr");
  }
});

it("refuses to save with the switch on and a blank URL or model", async () => {
  let tree = await load();
  setEnabled(tree, true);
  tree = after();
  expect(byText(tree, Button, "Save")[0]!.props.disabled).toBe(true);
  expect(allText(tree)).toContain("Enter the server URL and model before turning the reranker on.");
  typeInto(tree, "reranker-url", SERVER);
  expect(byText(after(), Button, "Save")[0]!.props.disabled).toBe(true);
  typeInto(after(), "reranker-model", "m");
  expect(byText(after(), Button, "Save")[0]!.props.disabled).toBe(false);
});

it("accepts only an http:// or https:// URL", async () => {
  let tree = await load();
  typeInto(tree, "reranker-url", "127.0.0.1:3008");
  tree = after();
  expect(byText(tree, Button, "Save")[0]!.props.disabled).toBe(true);
  expect(allText(tree)).toContain("Enter a web address that starts with http:// or https://.");
  typeInto(tree, "reranker-url", SERVER);
  expect(byText(after(), Button, "Save")[0]!.props.disabled).toBe(false);
});

it("uses the shared key-entry control with paste and No key, and no free-text reference box", async () => {
  const tree = await load();
  const key = keyField(tree);
  expect(key.props.optional).toBe(true);
  expect(key.props.choice).toBe("none");
  expect(key.props.id).toBe("reranker-key");
  expect(tree.some((n) => n.props.id === "reranker-key" && n.type !== KeySourceField)).toBe(false);
});

it("shows the saved key source and keeps Save off until a chosen key is complete", async () => {
  let tree = await load({ set: true, source: "env", reference: "RERANK_KEY" });
  expect(keyField(tree).props.choice).toBe("env");
  expect(keyField(tree).props.input.name).toBe("RERANK_KEY");
  // An untouched saved key does not block a save.
  typeInto(tree, "reranker-url", SERVER);
  expect(byText(after(), Button, "Save")[0]!.props.disabled).toBe(false);
  // A pasted key with no text does.
  keyField(tree).props.onChoice("paste");
  tree = after();
  expect(byText(tree, Button, "Save")[0]!.props.disabled).toBe(true);
  expect(allText(tree)).toContain("Paste the key");
  keyField(tree).props.onInput({ name: "rerank", path: "", value: "sk-secret" });
  expect(byText(after(), Button, "Save")[0]!.props.disabled).toBe(false);
});

it("refuses an invalid variable name and out-of-range timeouts", async () => {
  let tree = await load();
  keyField(tree).props.onChoice("env");
  keyField(after()).props.onInput({ name: "not a name", path: "", value: "" });
  tree = after();
  expect(byText(tree, Button, "Save")[0]!.props.disabled).toBe(true);
  expect(allText(tree)).toContain("Enter a variable name such as ZAI_API_KEY");
  keyField(tree).props.onChoice("none");
  for (const timeout of ["100", "40000", "2500.5", ""]) {
    typeInto(after(), "reranker-timeout", timeout);
    expect(byText(after(), Button, "Save")[0]!.props.disabled, `timeout ${timeout}`).toBe(true);
  }
  expect(allText(after())).toContain("Enter a whole number from 500 to 30,000.");
  expect(allText(after())).toContain(
    "OpenCode waits up to 5 seconds for memories before it sends your prompt. The default, 4000 milliseconds, finishes in time. Over 5000, OpenCode can send your prompt without memories."
  );
});

it("shows the remote-host notice only for non-loopback URLs", async () => {
  const tree = await load();
  typeInto(tree, "reranker-url", "https://rerank.example.com/v1");
  expect(allText(after())).toContain("memory text leaves this machine");
  typeInto(after(), "reranker-url", SERVER);
  expect(allText(after())).not.toContain("leaves this machine");
});

it("saves a pasted key to a private file first, then the other settings, with the new revision", async () => {
  const tree = await fillServer(await load());
  typeInto(tree, "reranker-timeout", "6000");
  keyField(after()).props.onChoice("paste");
  keyField(after()).props.onInput({ name: "rerank", path: "", value: "sk-secret" });
  requests.length = 0;
  serve(undefined, (request) =>
    request.path === "/api/settings/external-api/key" ? { body: { revision: "rev-2" } } : undefined
  );
  await click(after(), "Save");
  await confirm();
  const writes = requests.filter((r) => r.method !== "GET");
  expect(writes.map((r) => `${r.method} ${r.path}`)).toEqual([
    "POST /api/settings/external-api/key",
    "PATCH /api/settings",
  ]);
  expect(writes[0]!.body).toEqual({
    source: "paste",
    name: "rerank",
    value: "sk-secret",
    replace: false,
    setting: "rerankerApiKey",
    revision: "rev-1",
  });
  expect(writes[1]!.body).toEqual({
    edits: {
      rerankerEnabled: true,
      rerankerApiUrl: SERVER,
      rerankerModel: "Qwen3-Reranker-0.6B",
      rerankerTimeoutMs: 6000,
      rerankerMinScore: null,
    },
    revision: "rev-2",
  });
  // The pasted key leaves the form and is never shown again.
  expect(keyField(after()).props.input.value).toBe("");
  expect(statusLine(after())).toBe("Saved. New searches use these settings.");
});

it("saves an environment variable key through the same route", async () => {
  const tree = await fillServer(await load());
  keyField(tree).props.onChoice("env");
  keyField(after()).props.onInput({ name: "RERANK_KEY", path: "", value: "" });
  await click(after(), "Save");
  await confirm();
  const key = requests.find((r) => r.path === "/api/settings/external-api/key")!;
  expect(key.body).toMatchObject({ source: "env", name: "RERANK_KEY", setting: "rerankerApiKey" });
});

it("asks before it replaces an existing key file, and sends nothing else until it does", async () => {
  const tree = await fillServer(await load());
  keyField(tree).props.onChoice("paste");
  keyField(after()).props.onInput({ name: "rerank", path: "", value: "sk-new" });
  serve(undefined, (request) =>
    request.path === "/api/settings/external-api/key" && request.body.replace !== true
      ? {
          status: 409,
          body: { error: "A key file named rerank.key exists. Confirm to replace it." },
        }
      : request.path === "/api/settings/external-api/key"
        ? { body: { revision: "rev-2" } }
        : undefined
  );
  await click(after(), "Save");
  expect(requests.some((r) => r.method === "PATCH")).toBe(false);
  // The shared dialog is the confirmation of the Save; the server then asks about the key file.
  await byType(after(), SettingsConfirmDialog)[0]!.props.onConfirm();
  await flush();
  expect(requests.some((r) => r.method === "PATCH")).toBe(false);
  const dialog = byType(after(), SettingsConfirmDialog)[0]!;
  expect(dialog).toBeTruthy();
  expect(dialog.props.title).toBe("Replace the key file?");
  const result = await dialog.props.onConfirm();
  await flush();
  expect(result.success).toBe(true);
  const keyCalls = requests.filter((r) => r.path === "/api/settings/external-api/key");
  expect(keyCalls.map((r) => r.body.replace)).toEqual([false, true]);
  expect(requests.some((r) => r.method === "PATCH")).toBe(true);
});

it("removes the saved key only when the user chooses No key", async () => {
  const tree = await load({ set: true, source: "file", reference: "/keys/rerank.key" });
  expect(keyField(tree).props.choice).toBe("file");
  keyField(tree).props.onChoice("none");
  typeInto(after(), "reranker-model", "m");
  await click(after(), "Save");
  await confirm();
  expect(requests.some((r) => r.path === "/api/settings/external-api/key")).toBe(false);
  const patch = requests.find((r) => r.method === "PATCH")!;
  expect(patch.body.edits.rerankerApiKey).toBeNull();
});

it("asks before it saves, and sends nothing until the user confirms", async () => {
  const tree = await fillServer(await load());
  typeInto(tree, "reranker-timeout", "6000");
  requests.length = 0;
  await click(after(), "Save");
  const dialog = byType(after(), SettingsConfirmDialog)[0]!;
  expect(dialog.props.title).toBe("Save the reranker settings?");
  expect(dialog.props.confirmLabel).toBe("Save");
  expect(dialog.props.body.props.changes).toEqual([
    { key: "rerankerEnabled", label: "Reorder results with a reranker", from: "Off", to: "On" },
    { key: "rerankerApiUrl", label: "Reranker server address", from: "Not set", to: SERVER },
    { key: "rerankerModel", label: "Reranker model", from: "Not set", to: "Qwen3-Reranker-0.6B" },
    {
      key: "rerankerTimeoutMs",
      label: "Reranker wait time",
      from: "4000 milliseconds",
      to: "6000 milliseconds",
    },
  ]);
  expect(requests.filter((r) => r.method !== "GET")).toHaveLength(0);
  // Cancel keeps the typed values as a draft, and sends nothing.
  dialog.props.onClose();
  await flush();
  expect(byType(after(), SettingsConfirmDialog)).toHaveLength(0);
  expect(requests.filter((r) => r.method !== "GET")).toHaveLength(0);
  expect(field(after(), "reranker-url").props.value).toBe(SERVER);
  expect(field(after(), "reranker-timeout").props.value).toBe("6000");
});

it("lists the key change in words, never the key itself", async () => {
  const tree = await fillServer(await load({ set: true, source: "env", reference: "RERANK_KEY" }));
  keyField(tree).props.onChoice("paste");
  keyField(after()).props.onInput({ name: "rerank", path: "", value: "sk-secret" });
  await click(after(), "Save");
  const dialog = byType(after(), SettingsConfirmDialog)[0]!;
  const row = (dialog.props.body.props.changes as { key: string }[]).find(
    (change) => change.key === "rerankerApiKey"
  )!;
  expect(row).toEqual({
    key: "rerankerApiKey",
    label: "Reranker key",
    from: "Environment variable RERANK_KEY",
    to: "Key file rerank",
  });
  expect(JSON.stringify(dialog.props.body)).not.toContain("sk-secret");
});

it("lists a key that changes but keeps its source, so a new key is never left out", async () => {
  const keyRow = () =>
    (byType(after(), SettingsConfirmDialog)[0]!.props.body.props.changes as { key: string }[]).find(
      (change) => change.key === "rerankerApiKey"
    );
  // A new pasted key lands in a file too, so the source words alone would not change.
  const saved = {
    set: true,
    source: "file",
    reference: "/home/me/.config/omms/secrets/reranker.key",
  };
  keyField(await fillServer(await load(saved))).props.onChoice("paste");
  keyField(after()).props.onInput({ name: "rerank", path: "", value: "sk-secret" });
  await click(after(), "Save");
  expect(keyRow()).toMatchObject({
    from: "Key file /home/me/.config/omms/secrets/reranker.key",
    to: "Key file rerank",
  });
  expect(JSON.stringify(keyRow())).not.toContain("sk-secret");

  // Another variable name is a new key too.
  resetRender();
  const first = await fillServer(await load({ set: true, source: "env", reference: "RERANK_KEY" }));
  keyField(first).props.onInput({ name: "OTHER_KEY", path: "", value: "" });
  await click(after(), "Save");
  expect(keyRow()).toMatchObject({
    from: "Environment variable RERANK_KEY",
    to: "Environment variable OTHER_KEY",
  });
});

it("opens the dialog with an empty change list when nothing changed, and saves only on confirm", async () => {
  const MODEL = "Qwen3-Reranker-0.6B";
  const entry = (value: unknown) => ({ value, source: "global", globalValue: value });
  const same = {
    revision: "rev-1",
    settings: {
      rerankerEnabled: entry(true),
      rerankerApiUrl: entry(SERVER),
      rerankerModel: entry(MODEL),
      rerankerTimeoutMs: entry(4000),
    },
    secrets: { rerankerApiKey: { set: false, source: null, reference: null } },
  };
  await load(undefined, (request) => (request.method === "GET" ? { body: same } : undefined));
  requests.length = 0;
  await click(after(), "Save");

  // Nothing changed, so the dialog opens with no rows and sends nothing yet.
  const dialog = byType(after(), SettingsConfirmDialog)[0]!;
  expect(dialog.props.body.props.changes).toEqual([]);
  expect(requests.find((request) => request.method === "PATCH")).toBeUndefined();
  await dialog.props.onConfirm();
  await flush();
  const patch = requests.find((request) => request.method === "PATCH")!;
  expect(patch.body.edits).toEqual({
    rerankerEnabled: true,
    rerankerApiUrl: SERVER,
    rerankerModel: MODEL,
    rerankerTimeoutMs: 4000,
    rerankerMinScore: null,
  });
});

it("keeps a save refusal inside the dialog, which stays open", async () => {
  const REFUSED = "Config changed. Reload settings and save again.";
  await fillServer(
    await load(undefined, (request) =>
      request.method === "PATCH" ? { status: 409, body: { error: REFUSED } } : undefined
    )
  );
  await click(after(), "Save");
  const dialog = byType(after(), SettingsConfirmDialog)[0]!;
  expect(await dialog.props.onConfirm()).toEqual({ success: false, error: REFUSED });
  await flush();
  expect(byType(after(), SettingsConfirmDialog)).toHaveLength(1);
  expect(allText(after())).toContain(REFUSED);
  // The drafts stay, so the user can save again.
  expect(field(after(), "reranker-url").props.value).toBe(SERVER);
});

it("tests the values in the form, with the key source from the form", async () => {
  const tree = await fillServer(await load());
  typeInto(tree, "reranker-timeout", "6000");
  keyField(after()).props.onChoice("env");
  keyField(after()).props.onInput({ name: "RERANK_KEY", path: "", value: "" });
  serve(undefined, (request) =>
    request.path === "/api/settings/reranker/test" ? { body: { success: true } } : undefined
  );
  await click(after(), "Test");
  const test = requests.find((r) => r.path === "/api/settings/reranker/test")!;
  expect(test.body).toEqual({
    rerankerApiUrl: SERVER,
    rerankerModel: "Qwen3-Reranker-0.6B",
    rerankerApiKey: "env://RERANK_KEY",
    rerankerTimeoutMs: 6000,
  });
  expect(requests.some((r) => r.method === "PATCH")).toBe(false);
  expect(statusLine(after())).toBe("Test passed.");
});

it("sends a pasted key to the test in memory only and saves nothing", async () => {
  const tree = await fillServer(await load());
  keyField(tree).props.onChoice("paste");
  keyField(after()).props.onInput({ name: "rerank", path: "", value: "sk-secret" });
  serve(undefined, (request) =>
    request.path === "/api/settings/reranker/test" ? { body: { success: true } } : undefined
  );
  await click(after(), "Test");
  const test = requests.find((r) => r.path === "/api/settings/reranker/test")!;
  expect(test.body.rerankerApiKeyValue).toBe("sk-secret");
  expect(test.body.rerankerApiKey).toBeUndefined();
  expect(requests.filter((r) => r.method !== "GET").length).toBe(1);
});

it("shows the server's reason when it refuses a pasted key on a network host", async () => {
  const tree = await fillServer(await load());
  keyField(tree).props.onChoice("paste");
  keyField(after()).props.onInput({ name: "rerank", path: "", value: "sk-secret" });
  serve(undefined, (request) =>
    request.path === "/api/settings/reranker/test"
      ? {
          status: 403,
          body: { error: "Testing a pasted key requires Basic Auth on network hosts" },
        }
      : undefined
  );
  await click(after(), "Test");
  const line = statusLine(after());
  expect(line).toContain("Testing a pasted key requires Basic Auth on network hosts");
  expect(line).not.toContain("could not reach");
});

it("says what went wrong in a sentence, not a code", async () => {
  await fillServer(await load());
  serve(undefined, (request) =>
    request.path === "/api/settings/reranker/test"
      ? { body: { success: false, code: "reranker_unreachable" } }
      : undefined
  );
  await click(after(), "Test");
  const line = statusLine(after());
  expect(line).toContain("OMMS could not reach the reranker server.");
  expect(line).toContain("Check the URL");
  expect(allText(after())).not.toContain("reranker_unreachable");
});

it("shows a general sentence with the code as secondary text for an unknown code", async () => {
  await fillServer(await load());
  serve(undefined, (request) =>
    request.path === "/api/settings/reranker/test"
      ? { body: { success: false, code: "reranker_brand_new" } }
      : undefined
  );
  await click(after(), "Test");
  const status = after().find((n) => n.props.role === "status" && n.type === "p")!;
  expect(text(status.props.children)).toContain("The reranker test failed.");
  const secondary = after().find(
    (n) => n.type === "code" && text(n.props.children) === "reranker_brand_new"
  );
  expect(secondary?.props.dir).toBe("ltr");
});

it("shows a message while the test runs and answers again when it ends", async () => {
  await fillServer(await load());
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  requests = installFetch(async (request) => {
    if (request.path === "/api/settings/reranker/test") {
      await gate;
      return { body: { success: true } };
    }
    return { body: snapshotFixture() };
  });
  const pending = byText(after(), Button, "Test")[0]!.props.onClick();
  await flush();
  expect(allText(after())).toContain("Testing the reranker…");
  release();
  await pending;
  await flush();
  expect(statusLine(after())).toBe("Test passed.");
});

it("restores the saved values on Cancel without any request", async () => {
  const tree = await load();
  typeInto(tree, "reranker-url", "http://x");
  typeInto(after(), "reranker-timeout", "9000");
  requests.length = 0;
  await click(after(), "Cancel");
  expect(field(after(), "reranker-url").props.value).toBe("");
  expect(field(after(), "reranker-timeout").props.value).toBe("4000");
  expect(requests).toEqual([]);
});

it("sits in the Shared view below Memory limits", () => {
  const ids: readonly string[] = SHARED_ROW_IDS;
  expect(ids.indexOf("shared-reranker")).toBe(ids.indexOf("shared-keywords") + 1);
  expect(ids.indexOf("shared-keywords")).toBe(ids.indexOf("shared-limits") + 1);
});

it("has no raw button, no window.confirm, and the pure messages stay translated", () => {
  const cjk = /[一-鿿]/;
  const arabic = /[؀-ۿ]/;
  for (const file of ["RerankerSection.tsx", "RerankerCutoffField.tsx"]) {
    const source = readFileSync(
      new URL(`../src/lib/components/memory/${file}`, import.meta.url),
      "utf8"
    );
    expect(source, file).not.toMatch(/<button|<input|window\.confirm/);
    for (const match of source.matchAll(/\bs\(\s*"((?:[^"\\]|\\.)*)"\s*\)/g)) {
      const label = JSON.parse(`"${match[1]}"`) as string;
      expect(cjk.test(translateSettings(label, "zh")), `${file} zh: ${label}`).toBe(true);
      expect(arabic.test(translateSettings(label, "ar")), `${file} ar: ${label}`).toBe(true);
    }
  }
  for (const message of controls.RERANKER_MESSAGES) {
    expect(translateSettings(message, "zh")).not.toBe(message);
    expect(translateSettings(message, "ar")).not.toBe(message);
  }
});

it("reads in Chinese", async () => {
  setLanguage("zh");
  const tree = await load();
  expect(allText(tree)).not.toContain("Search is unchanged while the switch is off.");
  expect(allText(tree)).not.toContain("Reranker server address");
});

it("parses valid minimum scores including zero and negatives, and rejects non-numbers", () => {
  const parse = (controls as { parseRerankerMinScore?: (raw: string) => number | undefined })
    .parseRerankerMinScore!;
  expect(parse("0")).toBe(0);
  expect(parse("-0")).toBe(0);
  expect(parse("0.3")).toBe(0.3);
  expect(parse("-2.5")).toBe(-2.5);
  expect(parse("")).toBeUndefined();
  expect(parse("   ")).toBeUndefined();
  expect(parse("high")).toBeUndefined();
  expect(parse("NaN")).toBeUndefined();
  expect(parse("Infinity")).toBeUndefined();
  expect(parse("0x1")).toBeUndefined();
  expect(parse("1e-7")).toBe(1e-7);
  expect(parse("1e5")).toBe(100000);
  expect(parse("1e999")).toBeUndefined();
  expect(parse("1e")).toBeUndefined();
});

it("saves a zero minimum score as 0, and clears a saved cutoff to null", async () => {
  const tree = await fillServer(await load());
  typeInto(tree, "reranker-min-score", "0");
  await click(after(), "Save");
  await confirm();
  const patchZero = requests.find((r) => r.method === "PATCH")!;
  expect(patchZero.body.edits.rerankerMinScore).toBe(0);

  resetRender();
  const entry = (value: unknown) => ({ value, source: "global", globalValue: value });
  await load(undefined, (request) =>
    request.method === "GET"
      ? {
          body: {
            revision: "rev-1",
            settings: {
              rerankerEnabled: entry(true),
              rerankerApiUrl: entry(SERVER),
              rerankerModel: entry("Qwen3-Reranker-0.6B"),
              rerankerTimeoutMs: entry(4000),
              rerankerMinScore: entry(0.3),
            },
            secrets: { rerankerApiKey: { set: false, source: null, reference: null } },
          },
        }
      : undefined
  );
  expect(field(after(), "reranker-min-score").props.value).toBe("0.3");
  typeInto(after(), "reranker-min-score", "  ");
  requests.length = 0;
  await click(after(), "Save");
  const dialog = byType(after(), SettingsConfirmDialog)[0]!;
  expect(dialog.props.body.props.changes).toEqual([
    {
      key: "rerankerMinScore",
      label: "Minimum score",
      from: "0.3",
      to: "Default (Not set)",
    },
  ]);
  await confirm();
  const patchNull = requests.find((r) => r.method === "PATCH")!;
  expect(patchNull.body.edits.rerankerMinScore).toBeNull();
});

it("disables Save for an invalid minimum score while keeping Suggest enabled", async () => {
  const tree = await fillServer(await load());
  typeInto(tree, "reranker-min-score", "high");
  const updated = after();
  expect(field(updated, "reranker-min-score").props["aria-invalid"]).toBe(true);
  expect(allText(updated)).toContain("Enter a number, or leave empty for no cutoff.");
  expect(byText(updated, Button, "Save")[0]!.props.disabled).toBe(true);
  expect(byText(updated, Button, "Suggest")[0]!.props.disabled).toBe(false);
});

it("suggests a cutoff and fills the field on Use this value without saving", async () => {
  const tree = await load();
  expect(byText(tree, Button, "Suggest")[0]!.props.disabled).toBe(true);
  // Suggest works even while the switch stays off, once URL and model are entered.
  typeInto(tree, "reranker-url", SERVER);
  typeInto(after(), "reranker-model", "Qwen3-Reranker-0.6B");
  typeInto(after(), "reranker-timeout", "6000");
  keyField(after()).props.onChoice("env");
  keyField(after()).props.onInput({ name: "RERANK_KEY", path: "", value: "" });
  expect(byText(after(), Button, "Suggest")[0]!.props.disabled).toBe(false);

  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  requests = installFetch(async (request) => {
    if (request.path === "/api/settings/reranker/suggest-cutoff") {
      await gate;
      return {
        body: { success: true, lowestMatch: 0.68, highestNonMatch: 0.24, suggested: 0.46 },
      };
    }
    return { body: snapshotFixture() };
  });

  const pending = byText(after(), Button, "Suggest")[0]!.props.onClick();
  await flush();
  expect(allText(after())).toContain("Checking sample scores…");
  release();
  await pending;
  await flush();

  const suggest = requests.find((r) => r.path === "/api/settings/reranker/suggest-cutoff")!;
  expect(suggest.body).toEqual({
    rerankerApiUrl: SERVER,
    rerankerModel: "Qwen3-Reranker-0.6B",
    rerankerApiKey: "env://RERANK_KEY",
    rerankerTimeoutMs: 6000,
  });

  const done = after();
  const words = allText(done);
  expect(words).toContain("Lowest matching score");
  expect(words).toContain("0.68");
  expect(words).toContain("Highest non-matching score");
  expect(words).toContain("0.24");
  expect(words).toContain("Suggested minimum score");
  expect(words).toContain("0.46");
  expect(requests.some((r) => r.method === "PATCH")).toBe(false);

  await click(done, "Use this value");
  expect(field(after(), "reranker-min-score").props.value).toBe("0.46");
  expect(requests.some((r) => r.method === "PATCH")).toBe(false);
});

it("explains overlapping sample scores without a Use this value button", async () => {
  await fillServer(await load());
  serve(undefined, (request) =>
    request.path === "/api/settings/reranker/suggest-cutoff"
      ? { body: { success: true, lowestMatch: 0.35, highestNonMatch: 0.42, suggested: null } }
      : undefined
  );
  await click(after(), "Suggest");
  const done = after();
  const words = allText(done);
  expect(words).toContain("Lowest matching score");
  expect(words).toContain("0.35");
  expect(words).toContain("Highest non-matching score");
  expect(words).toContain("0.42");
  expect(words).toContain(
    "This reranker does not separate the samples. Leave the minimum score empty for this reranker."
  );
  expect(byText(done, Button, "Use this value")).toHaveLength(0);
});

it("shows a plain failure sentence when Suggest fails and clears it on Cancel", async () => {
  await fillServer(await load());
  serve(undefined, (request) =>
    request.path === "/api/settings/reranker/suggest-cutoff"
      ? { body: { success: false, code: "reranker_unreachable" } }
      : undefined
  );
  await click(after(), "Suggest");
  expect(allText(after())).toContain("OMMS could not reach the reranker server.");
  expect(allText(after())).not.toContain("reranker_unreachable");

  await click(after(), "Cancel");
  expect(allText(after())).not.toContain("OMMS could not reach the reranker server.");
});

it("shows server 403 error message on Suggest failure", async () => {
  const tree = await fillServer(await load());
  keyField(tree).props.onChoice("paste");
  keyField(after()).props.onInput({ name: "rerank", path: "", value: "sk-secret" });
  serve(undefined, (request) =>
    request.path === "/api/settings/reranker/suggest-cutoff"
      ? {
          status: 403,
          body: { error: "Testing a pasted key requires Basic Auth on network hosts" },
        }
      : undefined
  );
  await click(after(), "Suggest");
  expect(allText(after())).toContain("Testing a pasted key requires Basic Auth on network hosts");
});

it("shows a general sentence with the code for an unknown Suggest failure code", async () => {
  await fillServer(await load());
  serve(undefined, (request) =>
    request.path === "/api/settings/reranker/suggest-cutoff"
      ? { body: { success: false, code: "reranker_brand_new" } }
      : undefined
  );
  await click(after(), "Suggest");
  const status = after().find((n) => n.props.role === "status" && n.type === "p")!;
  expect(text(status.props.children)).toContain("The reranker test failed.");
  const secondary = after().find(
    (n) => n.type === "code" && text(n.props.children) === "reranker_brand_new"
  );
  expect(secondary?.props.dir).toBe("ltr");
});

it("keeps small scientific-notation saved cutoffs valid so unrelated reranker edits can save", async () => {
  const entry = (value: unknown) => ({ value, source: "global", globalValue: value });
  const tree = await load(undefined, (request) =>
    request.method === "GET"
      ? {
          body: {
            revision: "rev-small",
            settings: {
              rerankerEnabled: entry(true),
              rerankerApiUrl: entry(SERVER),
              rerankerModel: entry("Qwen3-Reranker-0.6B"),
              rerankerTimeoutMs: entry(4000),
              rerankerMinScore: entry(0.0000001),
            },
            secrets: { rerankerApiKey: { set: false, source: null, reference: null } },
          },
        }
      : undefined
  );
  expect(field(tree, "reranker-min-score").props.value).toBe("1e-7");
  expect(field(tree, "reranker-min-score").props["aria-invalid"]).toBeUndefined();
  typeInto(tree, "reranker-timeout", "6000");
  expect(byText(after(), Button, "Save")[0]!.props.disabled).toBe(false);
  await click(after(), "Save");
  await confirm();
  const patch = requests.find((r) => r.method === "PATCH")!;
  expect(patch.body.edits.rerankerTimeoutMs).toBe(6000);
  expect(patch.body.edits.rerankerMinScore).toBe(1e-7);
});

it("displays unrounded narrow-gap suggestions without dropping separating precision", async () => {
  await fillServer(await load());
  serve(undefined, (request) =>
    request.path === "/api/settings/reranker/suggest-cutoff"
      ? { body: { success: true, lowestMatch: 0.508, highestNonMatch: 0.506, suggested: 0.507 } }
      : undefined
  );
  await click(after(), "Suggest");
  const done = after();
  expect(allText(done)).toContain("0.508");
  expect(allText(done)).toContain("0.506");
  expect(allText(done)).toContain("0.507");
  await click(done, "Use this value");
  expect(field(after(), "reranker-min-score").props.value).toBe("0.507");
});

it("clears the cutoff suggestion when the connection or model changes while keeping it on cutoff edits", async () => {
  await fillServer(await load());
  serve(undefined, (request) =>
    request.path === "/api/settings/reranker/suggest-cutoff"
      ? { body: { success: true, lowestMatch: 0.68, highestNonMatch: 0.24, suggested: 0.46 } }
      : undefined
  );
  await click(after(), "Suggest");
  expect(byText(after(), Button, "Use this value")).toHaveLength(1);

  typeInto(after(), "reranker-min-score", "0.45");
  expect(byText(after(), Button, "Use this value")).toHaveLength(1);

  typeInto(after(), "reranker-model", "other-model");
  expect(byText(after(), Button, "Use this value")).toHaveLength(0);
  expect(allText(after())).not.toContain("Lowest matching score");
});
