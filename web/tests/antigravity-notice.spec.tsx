import { beforeEach, expect, it } from "bun:test";
import {
  allText,
  byText,
  byType,
  installFetch,
  installReact,
  resetRender,
  settle,
  type Node,
  type Request,
} from "./space-kit.tsx";

installReact();

const { AntigravityNotice } = await import("../src/lib/components/memory/AntigravityNotice.tsx");
const { Button } = await import("../src/lib/components/ui/button.tsx");
const { Callout } = await import("../src/lib/components/skills/Callout.tsx");
const { setLanguage } = await import("../src/lib/i18n/index.ts");

const own = [AntigravityNotice];
const LINES = [
  "OMMS is set up for Antigravity.",
  "Capture needs the external API. Set it in the web app.",
];

/** What the server holds: the notice lines until a dismiss, then null. */
let lines: string[] | null;
let failRead: boolean;
let failDismiss: boolean;
let requests: Request[];

beforeEach(() => {
  resetRender();
  setLanguage("en");
  lines = [...LINES];
  failRead = false;
  failDismiss = false;
  requests = installFetch((request) => {
    if (request.path === "/api/antigravity/notices" && request.method === "GET") {
      if (failRead) return { status: 500, body: { error: "Notice store cannot be read." } };
      return { body: { firstRun: lines } };
    }
    if (request.path === "/api/antigravity/notices/dismiss" && request.method === "POST") {
      if (failDismiss) return { status: 500, body: { error: "Notice store cannot be written." } };
      lines = null;
      return { body: { ok: true } };
    }
    return { status: 404, body: { error: "Not found" } };
  });
});

const dismissOf = (tree: Node[]) => byText(tree, Button, "Dismiss")[0];

it("shows the first-run lines in a callout with a Dismiss button", async () => {
  const tree = await settle(<AntigravityNotice />, own);
  const text = allText(tree);
  for (const line of LINES) expect(text).toContain(line);
  // The shared callout, so it reads as a note in the page's info colour.
  expect(byType(tree, Callout).map((node) => node.props.tone)).toEqual(["info"]);
  expect(dismissOf(tree)).toBeTruthy();
  // The read sends the web app token, as every other web call does.
  expect(requests[0]).toMatchObject({ method: "GET", path: "/api/antigravity/notices" });
});

it("hides the notice after a successful dismiss", async () => {
  let tree = await settle(<AntigravityNotice />, own);
  dismissOf(tree)!.props.onClick();
  tree = await settle(<AntigravityNotice />, own);
  const posts = requests.filter((request) => request.method === "POST");
  expect(posts).toHaveLength(1);
  expect(posts[0]!.path).toBe("/api/antigravity/notices/dismiss");
  expect(posts[0]!.body).toBeUndefined();
  expect(allText(tree)).not.toContain(LINES[0]);
  expect(dismissOf(tree)).toBeUndefined();
});

it("keeps the notice and says why when the dismiss fails", async () => {
  failDismiss = true;
  let tree = await settle(<AntigravityNotice />, own);
  dismissOf(tree)!.props.onClick();
  tree = await settle(<AntigravityNotice />, own);
  expect(allText(tree)).toContain(LINES[0]);
  expect(allText(tree)).toContain("Notice store cannot be written.");
  expect(tree.some((node) => node.props.role === "alert")).toBe(true);
  expect(dismissOf(tree)).toBeTruthy();
});

it("shows nothing once the notice is dismissed", async () => {
  lines = null;
  const tree = await settle(<AntigravityNotice />, own);
  expect(tree).toHaveLength(0);
});

it("shows nothing when the read fails", async () => {
  failRead = true;
  const tree = await settle(<AntigravityNotice />, own);
  expect(tree).toHaveLength(0);
});

it("translates its heading and button", async () => {
  setLanguage("ar");
  const tree = await settle(<AntigravityNotice />, own);
  expect(byText(tree, Button, "Dismiss")).toHaveLength(0);
  expect(allText(tree)).not.toContain("First-run notice");
});
