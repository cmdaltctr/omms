import { beforeEach, describe, expect, it } from "bun:test";
import {
  allText,
  byText,
  byType,
  installFetch,
  installReact,
  resetRender,
  settle,
  text,
  type Request,
} from "./space-kit.tsx";

installReact();

const { AutoArchiveDialog } = await import("../src/lib/components/skills/AutoArchiveDialog.tsx");
const { BulkWait, BulkSkillRows, BulkSkipped, BulkConfirmButton } =
  await import("../src/lib/components/skills/BulkArchiveParts.tsx");
const { AutoArchiveGroupCard } =
  await import("../src/lib/components/skills/AutoArchiveGroupCard.tsx");
const { BulkResultSummary } = await import("../src/lib/components/skills/BulkResultSummary.tsx");
const { DisabledHint } = await import("../src/lib/components/skills/DisabledHint.tsx");
const { Callout } = await import("../src/lib/components/skills/Callout.tsx");
const { Button } = await import("../src/lib/components/ui/button.tsx");
const { Input } = await import("../src/lib/components/ui/input.tsx");
const { Tooltip } = await import("../src/lib/components/ui/tooltip.tsx");

const own = [
  BulkWait,
  BulkSkillRows,
  BulkSkipped,
  BulkConfirmButton,
  AutoArchiveGroupCard,
  AutoArchiveDialog,
  BulkResultSummary,
  DisabledHint,
  Callout,
  Button,
  Input,
  Tooltip,
];

const home = "/home/u/.agents/skills";
const skill = (name: string, group?: string) => ({
  name,
  path: `${home}/${name}/SKILL.md`,
  target: `~/.agents/skills/archived/${group ? `${group}/` : ""}${name}`,
});
const cf = [skill("cloudflare-one", "cloudflare"), skill("cloudflare-workers", "cloudflare")];
const gh = [skill("github-a", "github"), skill("github-b", "github")];
const solo = skill("s-solo");
const preview = (extra: Record<string, unknown> = {}) => ({
  method: "similarity",
  groups: [
    { name: "cloudflare", skills: cf },
    { name: "github", skills: gh },
  ],
  flat: [solo],
  locked: 0,
  refused: [],
  ...extra,
});

let confirmReply: () => unknown;
let previewReply: (req: Request) => unknown;
function server() {
  return installFetch((req) => {
    if (req.path !== "/api/skills/auto-archive") return { status: 404, body: { success: false } };
    if (req.body?.confirm) return confirmReply() as never;
    return previewReply(req) as never;
  });
}
const ok = (data: unknown, code = "preview") => ({ body: { success: true, code, data } });

beforeEach(() => {
  resetRender();
  direction = "ltr";
  previewReply = (req) => ok(req.body.method === "name" ? preview({ method: "name" }) : preview());
  confirmReply = () =>
    ok(
      {
        archived: 5,
        results: [...cf, ...gh, solo].map((s) => ({
          name: s.name,
          path: s.path,
          code: "archived",
          ...(s.target.includes("cloudflare/") ? { group: "cloudflare" } : {}),
        })),
      },
      "archived"
    );
});

const scope = { query: "", range: { bucket: "day" as const, month: null } };
const dialog = (onDone = () => {}) => (
  <AutoArchiveDialog scope={scope} onDone={onDone} onClose={() => {}} />
);
type Tree = Awaited<ReturnType<typeof settle>>;
const nameInput = (tree: Tree, group: string) =>
  byType(tree, "input").find((n) => n.props["aria-label"] === `Name of group ${group}`)!;
const type = (node: { props: Record<string, unknown> }, value: string) =>
  (node.props.onChange as (e: { target: { value: string } }) => void)({ target: { value } });
const confirmBtn = (tree: Tree) =>
  byType(tree, "button").find((b) => /^Archive \d+ skills?$/.test(String(b.props.children)))!;
const removeBtn = (tree: Tree, group: string) =>
  byType(tree, "button").find((b) => b.props["aria-label"] === `Remove group ${group}`)!;
let direction = "ltr";
Object.assign(globalThis, { getComputedStyle: () => ({ direction }) });
const press = (tree: Tree, key: string) =>
  (tree.find((n) => n.props.role === "radiogroup")!.props.onKeyDown as (e: unknown) => void)({
    key,
    preventDefault: () => {},
    currentTarget: {},
  });
const radio = (tree: Tree, label: string) =>
  byType(tree, "button").find(
    (b) => b.props.role === "radio" && String(b.props.children) === label
  )!;

describe("AutoArchiveDialog preview", () => {
  it("starts By similarity, lists each group with a name field and a Remove button, then the flat list", async () => {
    const requests = server();
    const tree = await settle(dialog(), own);
    expect(requests[0]!.body).toEqual({ days: 30, method: "similarity" });
    expect(radio(tree, "By similarity").props["aria-checked"]).toBe(true);
    expect(radio(tree, "By name").props["aria-checked"]).toBe(false);
    expect((nameInput(tree, "cloudflare").props as { value: string }).value).toBe("cloudflare");
    expect(removeBtn(tree, "github")).toBeDefined();
    const text = allText(tree);
    expect(text).toContain("cloudflare-workers");
    expect(text).toContain("~/.agents/skills/archived/cloudflare/cloudflare-workers");
    expect(text).toContain("Without a group");
    expect(text).toContain("s-solo");
    expect(byType(tree, "bdi").some((n) => allText([n]) === "cloudflare-workers")).toBe(true);
  });

  it("shows a wait line while the similarity preview is built", async () => {
    let release: () => void = () => {};
    installFetch(
      () =>
        new Promise((resolve) => {
          release = () => resolve(ok(preview()) as never);
        })
    );
    let tree = await settle(dialog(), own);
    expect(allText(tree)).toContain("Grouping skills by similarity. This can take a minute…");
    expect(tree.some((n) => n.props.role === "status")).toBe(true);
    release();
    tree = await settle(dialog(), own);
    expect(allText(tree)).not.toContain("Grouping skills by similarity.");
  });

  it("reloads the preview By name when the reader switches method", async () => {
    const requests = server();
    const el = dialog();
    let tree = await settle(el, own);
    (radio(tree, "By name").props.onClick as () => void)();
    tree = await settle(el, own);
    expect(requests.filter((r) => !r.body.confirm).map((r) => r.body.method)).toEqual([
      "similarity",
      "name",
    ]);
    expect(radio(tree, "By name").props["aria-checked"]).toBe(true);
  });

  it("falls back to By name with the reason and keeps By similarity off", async () => {
    previewReply = () =>
      ok(preview({ method: "name", fallbackReason: "The embedding model is not available." }));
    server();
    const tree = await settle(dialog(), own);
    expect(allText(tree)).toContain("The embedding model is not available.");
    expect(allText(tree)).toContain("By similarity needs the embedding model.");
    expect(radio(tree, "By similarity").props.disabled).toBe(true);
    expect(typeof radio(tree, "By similarity").props["aria-describedby"]).toBe("string");
    expect(radio(tree, "By name").props["aria-checked"]).toBe(true);
  });

  it("keeps the reader's edits when the already chosen By name is clicked after a fallback", async () => {
    previewReply = () =>
      ok(preview({ method: "name", fallbackReason: "The embedding model is not available." }));
    const requests = server();
    const el = dialog();
    let tree = await settle(el, own);
    type(nameInput(tree, "cloudflare"), "cf");
    tree = await settle(el, own);
    (radio(tree, "By name").props.onClick as () => void)();
    tree = await settle(el, own);
    expect(requests.filter((r) => !r.body.confirm)).toHaveLength(1);
    expect((nameInput(tree, "cloudflare").props as { value: string }).value).toBe("cf");
  });

  it("moves the choice with the arrow keys and keeps one tab stop on the chosen option", async () => {
    const requests = server();
    const el = dialog();
    let tree = await settle(el, own);
    expect(radio(tree, "By similarity").props.tabIndex).toBe(0);
    expect(radio(tree, "By name").props.tabIndex).toBe(-1);
    press(tree, "ArrowRight");
    tree = await settle(el, own);
    expect(requests.filter((r) => !r.body.confirm).map((r) => r.body.method)).toEqual([
      "similarity",
      "name",
    ]);
    expect(radio(tree, "By name").props["aria-checked"]).toBe(true);
    expect(radio(tree, "By name").props.tabIndex).toBe(0);
    expect(radio(tree, "By similarity").props.tabIndex).toBe(-1);
    press(tree, "ArrowUp");
    tree = await settle(el, own);
    expect(requests.filter((r) => !r.body.confirm).map((r) => r.body.method)).toEqual([
      "similarity",
      "name",
      "similarity",
    ]);
    expect(radio(tree, "By similarity").props["aria-checked"]).toBe(true);
  });

  it("runs the arrow keys right to left in Arabic, and ignores other keys", async () => {
    direction = "rtl";
    const requests = server();
    const el = dialog();
    let tree = await settle(el, own);
    press(tree, "Enter");
    tree = await settle(el, own);
    expect(requests.filter((r) => !r.body.confirm)).toHaveLength(1);
    press(tree, "ArrowLeft");
    tree = await settle(el, own);
    expect(radio(tree, "By name").props["aria-checked"]).toBe(true);
  });

  it("skips By similarity with the arrow keys while it is off", async () => {
    previewReply = () =>
      ok(preview({ method: "name", fallbackReason: "The embedding model is not available." }));
    const requests = server();
    const el = dialog();
    const tree = await settle(el, own);
    press(tree, "ArrowLeft");
    await settle(el, own);
    expect(requests.filter((r) => !r.body.confirm)).toHaveLength(1);
  });

  it("says skill learning is off and shows no groups", async () => {
    previewReply = () => ({
      status: 409,
      body: { success: false, code: "recording-off", error: "raw" },
    });
    server();
    const tree = await settle(dialog(), own);
    expect(allText(tree)).toContain(
      "Skill learning is off, so OMMS cannot tell which skills are unused."
    );
    expect(byType(tree, "input")).toHaveLength(0);
  });
});

describe("AutoArchiveDialog editing", () => {
  it("renames a group, moves its targets and sends the new name on confirm", async () => {
    const requests = server();
    const el = dialog();
    let tree = await settle(el, own);
    type(nameInput(tree, "cloudflare"), "cf");
    tree = await settle(el, own);
    expect(allText(tree)).toContain("~/.agents/skills/archived/cf/cloudflare-workers");
    (confirmBtn(tree).props.onClick as () => void)();
    await settle(el, own);
    const sent = requests.find((r) => r.body?.confirm)!.body;
    expect(sent.groups).toEqual([
      { name: "cf", skills: cf.map((s) => s.path) },
      { name: "github", skills: gh.map((s) => s.path) },
    ]);
    expect(sent.skills).toEqual([...cf, ...gh, solo].map((s) => s.path));
    expect(sent.method).toBe("similarity");
    expect(sent.confirm).toBe(true);
  });

  it.each([
    ["../x", "A group name can use only lowercase letters, numbers and dashes."],
    ["archived", "The name archived is reserved. Pick another group name."],
    ["", "Give the group a name."],
    ["a--b", "A group name cannot start or end with a dash, or hold two dashes in a row."],
  ])("refuses the name %p in words and turns Confirm off until it is fixed", async (bad, words) => {
    server();
    const el = dialog();
    let tree = await settle(el, own);
    type(nameInput(tree, "cloudflare"), bad);
    tree = await settle(el, own);
    expect(allText(tree)).toContain(words);
    expect(nameInput(tree, "cloudflare").props["aria-invalid"]).toBe(true);
    expect(confirmBtn(tree).props.disabled).toBe(true);
    expect(typeof confirmBtn(tree).props["aria-describedby"]).toBe("string");
    expect(allText(tree)).toContain("Fix the group names first.");
    type(nameInput(tree, "cloudflare"), "cf");
    tree = await settle(el, own);
    expect(confirmBtn(tree).props.disabled).toBe(false);
  });

  it("removes a group: its skills join the flat list and still go in the request", async () => {
    const requests = server();
    const el = dialog();
    let tree = await settle(el, own);
    (removeBtn(tree, "github").props.onClick as () => void)();
    tree = await settle(el, own);
    expect(removeBtn(tree, "github")).toBeUndefined();
    const text = allText(tree);
    expect(text).toContain("github-a");
    expect(text).toContain("~/.agents/skills/archived/github-a");
    (confirmBtn(tree).props.onClick as () => void)();
    await settle(el, own);
    const sent = requests.find((r) => r.body?.confirm)!.body;
    expect(sent.groups).toEqual([{ name: "cloudflare", skills: cf.map((s) => s.path) }]);
    expect(sent.skills).toEqual([...cf, ...gh, solo].map((s) => s.path));
  });
});

describe("AutoArchiveDialog result", () => {
  it("lists the group beside each skill, reloads the page once, and offers Close", async () => {
    server();
    let done = 0;
    const el = dialog(() => (done += 1));
    let tree = await settle(el, own);
    (confirmBtn(tree).props.onClick as () => void)();
    await settle(el, own);
    tree = await settle(el, own);
    const text = allText(tree);
    expect(text).toContain("Archived 5 of 5 skills.");
    expect(text).toContain("In group cloudflare");
    expect(text).toContain("Without a group");
    expect(done).toBe(1);
    expect(byText(tree, "button", "Close").length).toBeGreaterThan(0);
  });

  it("keeps the preview and says why when the server refuses a group name", async () => {
    confirmReply = () => ({
      status: 400,
      body: { success: false, code: "group-is-skill", error: "raw" },
    });
    server();
    let done = 0;
    const el = dialog(() => (done += 1));
    let tree = await settle(el, own);
    (confirmBtn(tree).props.onClick as () => void)();
    await settle(el, own);
    tree = await settle(el, own);
    expect(done).toBe(0);
    expect(allText(tree)).toContain("A skill already sits in the archive under this group name.");
    expect(confirmBtn(tree)).toBeDefined();
  });
});

describe("AutoArchiveDialog while the archive request runs", () => {
  it("gives Confirm, Cancel, the method radios and each group control a described busy reason", async () => {
    installFetch((req) => (req.body?.confirm ? new Promise(() => {}) : (ok(preview()) as never)));
    const el = dialog();
    let tree = await settle(el, own);
    (confirmBtn(tree).props.onClick as () => void)();
    tree = await settle(el, own);
    const reasonOf = (control: { props: Record<string, unknown> }) => {
      const ids = String(control.props["aria-describedby"] ?? "").split(" ");
      expect(ids[0]).toBeTruthy();
      return ids.map((id) => text(tree.find((n) => n.props.id === id)?.props.children)).join("");
    };
    const controls = [
      confirmBtn(tree),
      byText(tree, "button", "Cancel")[0]!,
      radio(tree, "By similarity"),
      radio(tree, "By name"),
      nameInput(tree, "cloudflare"),
      removeBtn(tree, "cloudflare"),
    ];
    for (const control of controls) {
      expect(control.props.disabled).toBe(true);
      expect(reasonOf(control)).toBe("Archiving…");
    }
  });
});
