import { afterAll, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parse as parseJsonc } from "jsonc-parser";
import * as configModule from "../src/config.js";
import { readGlobalConfigRevision, writeGlobalConfigKeys } from "../src/config-writer.js";
import { PAGE_KEYS } from "../src/services/settings-editable-keys.js";
import { getSettingsSnapshot } from "../src/services/settings-snapshot.js";
import {
  isAppPath,
  pathForView,
  resolveAppPath,
  ROUTES,
  viewFromPath,
} from "../web/src/lib/routes.js";
import { SETTINGS_CATALOGUE } from "../web/src/lib/settings-catalogue.js";
import { settingsCatalogueText } from "../web/src/lib/i18n/settings-catalogue.js";
import { searchSettings } from "../web/src/lib/settings-search.js";
import { visibleSettingsSections } from "../web/src/lib/settings-sections.js";
import { cardText } from "../web/src/lib/i18n/settings-cards.js";
import { translations } from "../web/src/lib/i18n/translations.js";
import { runBunTest, TEST_PARENT_TIMEOUT_MS } from "./test-process.js";

const scratch = mkdtempSync(join(tmpdir(), "omms-up-view-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const rootDir = resolve(import.meta.dir, "..");
const readRepoFile = (rel: string) => readFileSync(join(rootDir, rel), "utf8");

describe("PreferencesView routing and translations (7.3)", () => {
  it("registers /user-preferences in routes.ts", () => {
    expect((ROUTES as Record<string, string>).preferences).toBe("/user-preferences");
    expect(isAppPath("/user-preferences")).toBe(true);
    expect(resolveAppPath("/user-preferences")).toBe("/user-preferences");
    expect(viewFromPath("/user-preferences" as never)).toBe("preferences" as never);
    expect(pathForView("preferences" as never)).toBe("/user-preferences");
  });

  it("provides English, Chinese and Arabic translations for PreferencesView", () => {
    const requiredKeys = [
      "tab-preferences",
      "nav-preferences",
      "up-section-confirmed",
      "up-section-candidates",
      "up-section-retired",
      "up-btn-add",
      "up-btn-confirm",
      "up-btn-retire",
      "up-btn-restore",
      "up-error-invalid-text",
      "up-error-private-content",
      "up-error-not-found",
      "up-error-invalid-state",
      "up-error-space-mismatch",
      "up-error-lock-timeout",
      "up-error-request-failed",
      "up-disabled-saving",
      "up-status-refreshed",
      "up-action-add",
      "up-action-edit",
      "up-action-confirm",
      "up-action-retire",
      "up-action-restore",
      "up-evidence-title",
    ];
    for (const lang of ["en", "zh", "ar"] as const) {
      const table = translations[lang] as Record<string, string>;
      for (const key of requiredKeys) {
        expect(Boolean(table[key]), `${lang}.${key}`).toBe(true);
      }
    }
    expect(cardText("{count} sessions", "ar", { count: 2 })).toBe("جلستان");
  });

  it("keeps App.tsx, ProfileView.tsx and PreferencesView.tsx within the 500-line ceiling", () => {
    for (const rel of [
      "web/src/App.tsx",
      "web/src/lib/components/explorer/ProfileView.tsx",
      "web/src/lib/components/explorer/PreferencesView.tsx",
      "web/src/lib/components/explorer/PreferenceParts.tsx",
    ]) {
      const lines = readRepoFile(rel).split("\n").length;
      expect(lines, `${rel} line count`).toBeLessThanOrEqual(500);
    }
  });

  it(
    "renders the three groups, support counts, evidence dialog and six actions in PreferencesView",
    async () => {
      const reactUrl = pathToFileURL(join(rootDir, "web/node_modules/react/index.js")).href;
      const spaceKitUrl = pathToFileURL(join(rootDir, "web/tests/space-kit.tsx")).href;
      const prefViewUrl = pathToFileURL(
        join(rootDir, "web/src/lib/components/explorer/PreferencesView.tsx")
      ).href;
      const keywordBadgeUrl = pathToFileURL(
        join(rootDir, "web/src/lib/components/explorer/KeywordBadge.tsx")
      ).href;
      const profileViewUrl = pathToFileURL(
        join(rootDir, "web/src/lib/components/explorer/ProfileView.tsx")
      ).href;
      const buttonUrl = pathToFileURL(join(rootDir, "web/src/lib/components/ui/button.tsx")).href;
      const badgeUrl = pathToFileURL(join(rootDir, "web/src/lib/components/ui/badge.tsx")).href;
      const textareaUrl = pathToFileURL(
        join(rootDir, "web/src/lib/components/ui/textarea.tsx")
      ).href;
      const tooltipUrl = pathToFileURL(join(rootDir, "web/src/lib/components/ui/tooltip.tsx")).href;
      const dialogUrl = pathToFileURL(join(rootDir, "web/src/lib/components/ui/dialog.tsx")).href;
      const i18nUrl = pathToFileURL(join(rootDir, "web/src/lib/i18n/index.ts")).href;

      const harness = join(scratch, "render-preferences-view.spec.ts");
      writeFileSync(
        harness,
        `import { expect, it } from "bun:test";
import { createElement as h } from ${JSON.stringify(reactUrl)};
import { installFetch, installReact, render, resetRender, settle, allText, byType, text } from ${JSON.stringify(spaceKitUrl)};

installReact();

const prefMod = await import(${JSON.stringify(prefViewUrl)});
const { keywordHue } = await import(${JSON.stringify(keywordBadgeUrl)});
const profileMod = await import(${JSON.stringify(profileViewUrl)});
const { Button } = await import(${JSON.stringify(buttonUrl)});
const { Badge } = await import(${JSON.stringify(badgeUrl)});
const { Textarea } = await import(${JSON.stringify(textareaUrl)});
const { Tooltip } = await import(${JSON.stringify(tooltipUrl)});
const D = await import(${JSON.stringify(dialogUrl)});
const { setLanguage } = await import(${JSON.stringify(i18nUrl)});

const { PreferencesView, PreferencesViewOwnComponents } = prefMod;
const own = PreferencesViewOwnComponents ?? [PreferencesView];

it("drives PreferencesView and ProfileView switcher", async () => {
  let items = [
    {
      id: "p1",
      text: "Use British spelling in docs",
      state: "confirmed",
      support: 2,
      evidence: [
        {
          at: "2026-12-10T10:00:00.000Z",
          itemId: "p1",
          kind: "support",
          sessionId: "sess-alpha",
          projectPath: "/Users/dev/repo-one",
          changedFiles: ["README.md"],
          text: "Use British spelling in docs",
        },
      ],
    },
    {
      id: "p2",
      text: "Add Tested with line to commits",
      state: "candidate",
      support: 1,
      evidence: [],
    },
    {
      id: "p3",
      text: "Prefer tabs in YAML",
      state: "retired",
      support: 1,
      restoreState: "confirmed",
      evidence: [],
    },
  ];

  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  installFetch((req) => {
    calls.push({ method: req.method, path: req.path, body: req.body });
    if (req.method === "GET" && req.path === "/api/user-preferences") {
      return {
        body: {
          success: true,
          data: {
            path: "/tmp/space/user-preferences.md",
            spaceId: "default",
            exists: true,
            settings: {
              userPreferences: true,
              userPreferencesConfirmSessions: 2,
              userPreferencesTokenBudget: 400,
              userPreferencesGuard: "full",
            },
            items,
          },
        },
      };
    }
    if (req.method === "POST" && req.path === "/api/user-preferences/items") {
      const added = { id: "p4", text: req.body.text, state: "confirmed", support: 0, evidence: [] };
      items = [...items, added];
      return { body: { success: true, data: { item: added } } };
    }
    const match = /^\\/api\\/user-preferences\\/items\\/([^/]+)$/.exec(req.path);
    if (match && req.method === "PATCH") {
      const id = match[1];
      items = items.map((it) => {
        if (it.id !== id) return it;
        if (req.body.action === "edit") return { ...it, text: req.body.text };
        if (req.body.action === "confirm") return { ...it, state: "confirmed" };
        if (req.body.action === "retire") return { ...it, state: "retired" };
        if (req.body.action === "restore") return { ...it, state: it.restoreState ?? "confirmed" };
        return it;
      });
      return { body: { success: true, data: { item: items.find((i) => i.id === id) } } };
    }
    if (match && req.method === "DELETE") {
      const id = match[1];
      items = items.filter((it) => it.id !== id);
      return { body: { success: true, data: { deleted: id } } };
    }
    return { status: 404, body: { success: false, error: "Not found" } };
  });

  const findBtn = (tree: any[], label: string) =>
    byType(tree, Button).find(
      (n) => text(n.props.children).includes(label) || n.props.title === label || n.props["aria-label"] === label
    )!;

  let tree = await settle(h(PreferencesView), own);
  const initialText = allText(tree);
  for (const expected of [
    "Confirmed",
    "Candidates",
    "Retired",
    "Use British spelling in docs",
    "Support: 2 sessions",
    "Add Tested with line to commits",
    "Support: 1 session",
    "Prefer tabs in YAML",
  ]) {
    expect(initialText).toContain(expected);
  }
  const badges = byType(tree, Badge);
  expect(badges.length).toBeGreaterThanOrEqual(3);
  expect(badges.every((b) => String(b.props.style?.["--category-hue"] ?? "").length > 0)).toBe(true);

  const pillTree = render(h(PreferencesView), [...own, Badge]);
  const badgeSpans = pillTree.filter((n) => n.type === "span" && n.props["data-slot"] === "badge");
  for (const stateLabel of ["Confirmed", "Candidate", "Retired"] as const) {
    const pill = badgeSpans.find((n) => text(n.props.children) === stateLabel)!;
    expect(pill, stateLabel).toBeDefined();
    expect(pill.props.style?.["--category-hue"]).toBe(String(keywordHue(stateLabel)));
    expect(pill.props.className).toContain("bg-transparent");
    expect(pill.props.className).toContain("border-current");
    expect(pill.props.className).toContain("text-[oklch(0.42_0.13_var(--category-hue))]");
    expect(pill.props.className).toContain("dark:text-[oklch(0.8_0.13_var(--category-hue))]");
    expect(pill.props.className).not.toContain("text-foreground");
    expect(pill.props.className).not.toContain("border-border");
  }
  expect(
    new Set([keywordHue("Confirmed"), keywordHue("Candidate"), keywordHue("Retired")]).size
  ).toBe(3);

  const closedDialogTree = (nodes: any[]) => {
    const dlg = byType(nodes, D.Dialog)[0]!;
    expect(dlg.props.open).toBe(false);
    return dlg.props.children ? render(dlg.props.children, own) : [];
  };

  // Open Evidence dialog for p1, then close it and check content stays stable during exit animation
  findBtn(tree, "Evidence (1)").props.onClick();
  tree = await settle(h(PreferencesView), own);
  const evText = allText(tree);
  expect(evText).toContain("sess-alpha");
  expect(evText).toContain("/Users/dev/repo-one");
  expect(evText).toContain("Use British spelling in docs");
  byType(tree, D.Dialog)[0]!.props.onOpenChange(false);
  tree = await settle(h(PreferencesView), own);
  const evClosing = closedDialogTree(tree);
  expect(text(byType(evClosing, D.DialogTitle)[0]!.props.children)).toBe("Preference evidence");
  expect(allText(evClosing)).toContain("sess-alpha");
  expect(byType(evClosing, Textarea)).toHaveLength(0);

  // Open Add dialog, type a draft, cancel -> content stays Add (with draft) during exit animation
  findBtn(tree, "Add preference").props.onClick();
  tree = await settle(h(PreferencesView), own);
  byType(tree, Textarea)[0]!.props.onChange({ target: { value: "Draft while closing" } });
  tree = await settle(h(PreferencesView), own);
  findBtn(tree, "Cancel").props.onClick();
  tree = await settle(h(PreferencesView), own);
  const addCancelClosing = closedDialogTree(tree);
  expect(text(byType(addCancelClosing, D.DialogTitle)[0]!.props.children)).toBe(
    "Add confirmed preference"
  );
  expect(byType(addCancelClosing, Textarea)[0]!.props.value).toBe("Draft while closing");

  // Add preference (re-open resets draft; multiline refused first, then single-line succeeds)
  findBtn(tree, "Add preference").props.onClick();
  tree = await settle(h(PreferencesView), own);
  expect(byType(tree, Textarea)[0]!.props.value).toBe("");
  byType(tree, Textarea)[0]!.props.onChange({ target: { value: "Line 1\\nLine 2" } });
  tree = await settle(h(PreferencesView), own);
  const postCountBefore = calls.filter((c) => c.method === "POST").length;
  await findBtn(tree, "Save").props.onClick({ preventDefault() {} });
  tree = await settle(h(PreferencesView), own);
  expect(calls.filter((c) => c.method === "POST").length).toBe(postCountBefore);

  byType(tree, Textarea)[0]!.props.onChange({ target: { value: "Keep commit subjects under 72 chars" } });
  tree = await settle(h(PreferencesView), own);
  await findBtn(tree, "Save").props.onClick({ preventDefault() {} });
  tree = await settle(h(PreferencesView), own);
  const addSaveClosing = closedDialogTree(tree);
  expect(text(byType(addSaveClosing, D.DialogTitle)[0]!.props.children)).toBe(
    "Add confirmed preference"
  );
  expect(byType(addSaveClosing, Textarea)[0]!.props.value).toBe(
    "Keep commit subjects under 72 chars"
  );

  // Edit p1
  byType(tree, Button).find((n) => n.props["data-action"] === "edit-p1")!.props.onClick();
  tree = await settle(h(PreferencesView), own);
  byType(tree, Textarea)[0]!.props.onChange({ target: { value: "Use British English spelling in docs" } });
  tree = await settle(h(PreferencesView), own);
  await findBtn(tree, "Save").props.onClick({ preventDefault() {} });
  tree = await settle(h(PreferencesView), own);

  // Confirm p2, Retire p1, Restore p3, Delete p2
  byType(tree, Button).find((n) => n.props["data-action"] === "confirm-p2")!.props.onClick();
  tree = await settle(h(PreferencesView), own);
  byType(tree, Button).find((n) => n.props["data-action"] === "retire-p1")!.props.onClick();
  tree = await settle(h(PreferencesView), own);
  byType(tree, Button).find((n) => n.props["data-action"] === "restore-p3")!.props.onClick();
  tree = await settle(h(PreferencesView), own);
  byType(tree, Button).find((n) => n.props["data-action"] === "delete-p2")!.props.onClick();
  tree = await settle(h(PreferencesView), own);
  await byType(tree, Button).find((n) => n.props["data-action"] === "confirm-delete")!.props.onClick();
  tree = await settle(h(PreferencesView), own);
  const delClosing = closedDialogTree(tree);
  expect(text(byType(delClosing, D.DialogTitle)[0]!.props.children)).toBe("Delete preference?");
  expect(allText(delClosing)).toContain("Add Tested with line to commits");
  expect(byType(delClosing, Textarea)).toHaveLength(0);
  expect(byType(delClosing, Button).some((n) => n.props["data-action"] === "confirm-delete")).toBe(
    true
  );

  expect(calls.filter((c) => c.method !== "GET")).toEqual([
    { method: "POST", path: "/api/user-preferences/items", body: { text: "Keep commit subjects under 72 chars", spaceId: "default" } },
    { method: "PATCH", path: "/api/user-preferences/items/p1", body: { action: "edit", text: "Use British English spelling in docs", spaceId: "default" } },
    { method: "PATCH", path: "/api/user-preferences/items/p2", body: { action: "confirm", spaceId: "default" } },
    { method: "PATCH", path: "/api/user-preferences/items/p1", body: { action: "retire", spaceId: "default" } },
    { method: "PATCH", path: "/api/user-preferences/items/p3", body: { action: "restore", spaceId: "default" } },
    { method: "DELETE", path: "/api/user-preferences/items/p2", body: { spaceId: "default" } },
  ]);

  // ProfileView switcher renders even when profile does not exist
  resetRender();
  const pTree = await settle(
    h(profileMod.ProfileView, { profile: { exists: false, userId: "u" } }),
    [profileMod.ProfileView, ...(profileMod.ProfileViewOwnComponents ?? [])]
  );
  expect(allText(pTree)).toContain("User preferences");
});

it("handles load failure, in-dialog saving and errors, reload errors, and zh/ar translations (UP-G7-04, UP-G7-05)", async () => {
  try {
    setLanguage("en");
    resetRender();

    // 1. Initial load failure shows the error alert without fake empty sections
    installFetch(() => ({ status: 500, body: { success: false, error: "Disk unavailable" } }));
    let tree = await settle(h(PreferencesView), own);
    const failedLoadText = allText(tree);
    expect(failedLoadText).toContain("Disk unavailable");
    expect(failedLoadText).not.toContain("No confirmed rules yet");
    expect(failedLoadText).not.toContain("No candidate rules waiting for confirmation.");
    expect(failedLoadText).not.toContain("No retired rules.");

    // 2. Modal saving state and server errors render inside DialogContent, and reload failure is not overwritten
    resetRender();
    let failNextGet = false;
    let releasePost: (() => void) | null = null;
    installFetch((req) => {
      if (req.method === "GET" && req.path === "/api/user-preferences") {
        if (failNextGet) {
          return { status: 500, body: { success: false, error: "Reload failed after confirm" } };
        }
        return {
          body: {
            success: true,
            data: {
              path: "/tmp/space/user-preferences.md",
              spaceId: "default",
              exists: true,
              settings: {
                userPreferences: true,
                userPreferencesConfirmSessions: 2,
                userPreferencesTokenBudget: 400,
                userPreferencesGuard: "full",
              },
              items: [
                {
                  id: "p1",
                  text: "Rule one",
                  state: "candidate",
                  support: 1,
                  evidence: [
                    {
                      at: "2026-12-12T10:00:00.000Z",
                      itemId: "p1",
                      kind: "manual",
                      action: "retire",
                      sessionId: "",
                      projectPath: "",
                      changedFiles: [],
                      text: "Rule one",
                    },
                  ],
                },
              ],
            },
          },
        };
      }
      if (req.method === "POST" && req.path === "/api/user-preferences/items") {
        return new Promise((resolve) => {
          releasePost = () =>
            resolve({ status: 400, body: { success: false, error: "Preference text is entirely private." } });
        });
      }
      if (req.method === "PATCH" && req.path === "/api/user-preferences/items/p1") {
        if (req.body.action === "edit") {
          return { status: 404, body: { success: false, error: "Preference item not found." } };
        }
        if (req.body.action === "confirm") {
          failNextGet = true;
          return { body: { success: true, data: { item: { id: "p1", text: "Rule one", state: "confirmed", support: 1, evidence: [] } } } };
        }
      }
      if (req.method === "DELETE") {
        return { status: 200, body: { success: false } };
      }
      return { status: 404, body: { success: false, error: "Not found" } };
    });

    const findBtn = (nodes: any[], label: string) =>
      byType(nodes, Button).find(
        (n) => text(n.props.children).includes(label) || n.props.title === label || n.props["aria-label"] === label
      )!;

    tree = await settle(h(PreferencesView), own);

    // Open Add dialog, start POST (stays pending), check Saving… inside DialogContent
    findBtn(tree, "Add preference").props.onClick();
    tree = await settle(h(PreferencesView), own);
    byType(tree, Textarea)[0]!.props.onChange({ target: { value: "Valid looking draft" } });
    tree = await settle(h(PreferencesView), own);
    const savePromise = findBtn(tree, "Save").props.onClick({ preventDefault() {} });
    await new Promise((r) => setTimeout(r, 0));
    const inFlightTree = render(h(PreferencesView), own);
    const inFlightDialogText = text(byType(inFlightTree, D.DialogContent)[0]!.props.children);
    expect(inFlightDialogText).toContain("Saving…");

    // Release POST with 400 error -> dialog stays open and shows error inside DialogContent
    releasePost!();
    await savePromise;
    tree = await settle(h(PreferencesView), own);
    expect(byType(tree, D.Dialog)[0]!.props.open).toBe(true);
    expect(text(byType(tree, D.DialogContent)[0]!.props.children)).toContain(
      "Preference text is entirely private."
    );

    // Close Add dialog, open Edit dialog for p1 -> 404 shown inside DialogContent
    findBtn(tree, "Cancel").props.onClick();
    tree = await settle(h(PreferencesView), own);
    byType(tree, Button).find((n) => n.props["data-action"] === "edit-p1")!.props.onClick();
    tree = await settle(h(PreferencesView), own);
    // Previous modal error was cleared when opening the new dialog
    expect(text(byType(tree, D.DialogContent)[0]!.props.children)).not.toContain(
      "Preference text is entirely private."
    );
    await findBtn(tree, "Save").props.onClick({ preventDefault() {} });
    tree = await settle(h(PreferencesView), own);
    expect(byType(tree, D.Dialog)[0]!.props.open).toBe(true);
    expect(text(byType(tree, D.DialogContent)[0]!.props.children)).toContain(
      "Preference item not found."
    );
    findBtn(tree, "Cancel").props.onClick();
    tree = await settle(h(PreferencesView), own);

    // Confirm p1 succeeds, follow-up GET fails -> reload error preserved, not overwritten by ok notice
    byType(tree, Button).find((n) => n.props["data-action"] === "confirm-p1")!.props.onClick();
    tree = await settle(h(PreferencesView), own);
    const afterFailedReload = allText(tree);
    expect(afterFailedReload).toContain("Reload failed after confirm");
    expect(afterFailedReload).not.toContain("Preference confirmed.");
    failNextGet = false;

    // 3. UP-G7-05: Chinese and Arabic translate entry.action and empty-error fallback
    setLanguage("zh");
    byType(tree, Button).find((n) => n.props["data-evidence-key"] === "p1")!.props.onClick();
    tree = await settle(h(PreferencesView), own);
    expect(byType(tree, Badge).map((b) => text(b.props.children))).toContain("手动 · 停用");
    expect(allText(tree)).not.toContain("retire");

    setLanguage("ar");
    tree = await settle(h(PreferencesView), own);
    expect(byType(tree, Badge).map((b) => text(b.props.children))).toContain("يدوي · إيقاف");
    expect(allText(tree)).not.toContain("retire");

    // Delete failure with no error message falls back to translated up-error-request-failed inside DialogContent
    setLanguage("zh");
    byType(tree, Button).find((n) => n.props["data-action"] === "delete-p1")!.props.onClick();
    tree = await settle(h(PreferencesView), own);
    await byType(tree, Button).find((n) => n.props["data-action"] === "confirm-delete")!.props.onClick();
    tree = await settle(h(PreferencesView), own);
    const zhDeleteDialog = text(byType(tree, D.DialogContent)[0]!.props.children);
    expect(zhDeleteDialog).toContain("请求失败");
    expect(zhDeleteDialog).not.toContain("Request failed");
  } finally {
    setLanguage("en");
  }
});

it("announces refresh progress, localises error codes, explains disabled card actions, and reloads on space-mismatch", async () => {
  try {
    setLanguage("en");
    resetRender();

    let activeSpace = "work";
    let releaseGet: (() => void) | null = null;
    let holdGet = false;
    let releasePatch: (() => void) | null = null;

    installFetch((req) => {
      if (req.method === "GET" && req.path === "/api/user-preferences") {
        const reply = {
          body: {
            success: true,
            data: {
              path: \`/tmp/\${activeSpace}/user-preferences.md\`,
              spaceId: activeSpace,
              exists: true,
              settings: {
                userPreferences: true,
                userPreferencesConfirmSessions: 2,
                userPreferencesTokenBudget: 400,
                userPreferencesGuard: "full",
              },
              items: [
                {
                  id: "p1",
                  text: activeSpace === "work" ? "Work rule p1" : "Personal rule p1",
                  state: "candidate",
                  support: 1,
                  evidence: [],
                },
              ],
            },
          },
        };
        if (holdGet) {
          return new Promise((resolve) => {
            releaseGet = () => resolve(reply);
          });
        }
        return reply;
      }
      if (req.method === "POST" && req.path === "/api/user-preferences/items") {
        return {
          status: 400,
          body: {
            success: false,
            code: "private-content",
            error: "Preference text is entirely private.",
          },
        };
      }
      if (req.method === "PATCH" && req.path === "/api/user-preferences/items/p1") {
        return new Promise((resolve) => {
          releasePatch = () =>
            resolve({
              body: {
                success: true,
                data: {
                  item: { id: "p1", text: "Work rule p1", state: "confirmed", support: 1, evidence: [] },
                },
              },
            });
        });
      }
      if (req.method === "DELETE" && req.path === "/api/user-preferences/items/p1") {
        if (req.body?.spaceId !== activeSpace) {
          return {
            status: 409,
            body: {
              success: false,
              code: "space-mismatch",
              error: "Active memory space changed. Reload user preferences and try again.",
            },
          };
        }
        return { body: { success: true, data: { deleted: "p1" } } };
      }
      return { status: 404, body: { success: false, error: "Not found" } };
    });

    const findBtn = (nodes: any[], label: string) =>
      byType(nodes, Button).find(
        (n) => text(n.props.children).includes(label) || n.props.title === label || n.props["aria-label"] === label
      )!;

    let tree = await settle(h(PreferencesView), own);
    expect(allText(tree)).toContain("Work rule p1");

    // 1. Refresh on an already loaded list announces loading with role="status", then completion
    holdGet = true;
    findBtn(tree, "Refresh").props.onClick();
    await new Promise((r) => setTimeout(r, 0));
    const refreshingTree = render(h(PreferencesView), own);
    const statusLines = refreshingTree.filter((n) => n.props?.role === "status");
    expect(statusLines.some((n) => text(n.props.children).includes("Loading user preferences"))).toBe(
      true
    );
    holdGet = false;
    releaseGet!();
    tree = await settle(h(PreferencesView), own);
    expect(
      tree.some((n) => n.props?.role === "status" && text(n.props.children).includes("refreshed"))
    ).toBe(true);

    // 2. While a card action is saving, disabled PrefCard buttons have Tooltip + focusable span + aria-describedby
    const patchPromise = byType(tree, Button)
      .find((n) => n.props["data-action"] === "confirm-p1")!
      .props.onClick();
    await new Promise((r) => setTimeout(r, 0));
    const busyTree = render(h(PreferencesView), own);
    for (const actionKey of ["edit-p1", "delete-p1", "confirm-p1", "retire-p1"]) {
      const btn = byType(busyTree, Button).find((n) => n.props["data-action"] === actionKey)!;
      expect(btn.props.disabled, actionKey).toBe(true);
      const reasonId = btn.props["aria-describedby"];
      expect(Boolean(reasonId), \`\${actionKey} aria-describedby\`).toBe(true);
      const reasonNode = busyTree.find((n) => n.props?.id === reasonId);
      expect(text(reasonNode?.props.children)).toContain("Wait for the current change to finish.");
    }
    const cardTooltips = byType(busyTree, Tooltip).filter((n) =>
      String(n.props.content).includes("Wait for the current change to finish.")
    );
    expect(cardTooltips.length).toBeGreaterThanOrEqual(4);
    expect(cardTooltips.every((tp) => tp.props.children?.props?.tabIndex === 0)).toBe(true);
    releasePatch!();
    await patchPromise;
    tree = await settle(h(PreferencesView), own);

    // 3. Error codes (e.g. private-content) localise in Chinese and Arabic instead of printing English res.error
    setLanguage("zh");
    tree = await settle(h(PreferencesView), own);
    byType(tree, Button)[2]!.props.onClick(); // Add preference
    tree = await settle(h(PreferencesView), own);
    byType(tree, Textarea)[0]!.props.onChange({ target: { value: "<private>secret</private>" } });
    tree = await settle(h(PreferencesView), own);
    const dlgButtons = byType(byType(tree, D.DialogContent), Button);
    const saveInZh = byType(tree, Button).filter((n) => text(n.props.children).includes("保存"))[0]!;
    await saveInZh.props.onClick({ preventDefault() {} });
    tree = await settle(h(PreferencesView), own);
    const zhDialogText = text(byType(tree, D.DialogContent)[0]!.props.children);
    expect(zhDialogText).toContain("私密");
    expect(zhDialogText).not.toContain("Preference text is entirely private.");
    void dlgButtons;

    setLanguage("ar");
    tree = await settle(h(PreferencesView), own);
    const arDialogText = text(byType(tree, D.DialogContent)[0]!.props.children);
    expect(arDialogText).toContain("خاص");
    expect(arDialogText).not.toContain("Preference text is entirely private.");
    byType(tree, D.Dialog)[0]!.props.onOpenChange(false);

    // 4. Stale delete after an external space switch (409 space-mismatch) closes the modal, reloads the active space, and alerts
    setLanguage("en");
    tree = await settle(h(PreferencesView), own);
    activeSpace = "personal";
    byType(tree, Button).find((n) => n.props["data-action"] === "delete-p1")!.props.onClick();
    tree = await settle(h(PreferencesView), own);
    await byType(tree, Button).find((n) => n.props["data-action"] === "confirm-delete")!.props.onClick();
    tree = await settle(h(PreferencesView), own);
    expect(byType(tree, D.Dialog)[0]!.props.open).toBe(false);
    expect(allText(tree)).toContain("Personal rule p1");
    expect(allText(tree)).not.toContain("Work rule p1");
    expect(
      tree.some((n) => n.props?.role === "alert" && text(n.props.children).toLowerCase().includes("space"))
    ).toBe(true);
  } finally {
    setLanguage("en");
  }
});

it("gives disabled dialog buttons focusable tooltips and aria-describedby reasons while saving (4911480641)", async () => {
  setLanguage("en");
  resetRender();

  let releasePost: (() => void) | null = null;
  let releaseDelete: (() => void) | null = null;

  installFetch((req) => {
    if (req.method === "GET" && req.path === "/api/user-preferences") {
      return {
        body: {
          success: true,
          data: {
            path: "/tmp/space/user-preferences.md",
            spaceId: "default",
            exists: true,
            settings: {
              userPreferences: true,
              userPreferencesConfirmSessions: 2,
              userPreferencesTokenBudget: 400,
              userPreferencesGuard: "full",
            },
            items: [{ id: "p1", text: "Rule one", state: "confirmed", support: 2, evidence: [] }],
          },
        },
      };
    }
    if (req.method === "POST" && req.path === "/api/user-preferences/items") {
      return new Promise((resolve) => {
        releasePost = () =>
          resolve({
            body: {
              success: true,
              data: { item: { id: "p2", text: "New rule", state: "confirmed", support: 0, evidence: [] } },
            },
          });
      });
    }
    if (req.method === "DELETE" && req.path === "/api/user-preferences/items/p1") {
      return new Promise((resolve) => {
        releaseDelete = () => resolve({ body: { success: true, data: { deleted: "p1" } } });
      });
    }
    return { status: 404, body: { success: false, error: "Not found" } };
  });

  const findBtn = (nodes: any[], label: string) =>
    byType(nodes, Button).find(
      (n) => text(n.props.children).includes(label) || n.props.title === label || n.props["aria-label"] === label
    )!;

  let tree = await settle(h(PreferencesView), own);

  // 1. Add dialog in flight: both Cancel and Save inside DialogFooter have Tooltip + focusable span + aria-describedby
  findBtn(tree, "Add preference").props.onClick();
  tree = await settle(h(PreferencesView), own);
  byType(tree, Textarea)[0]!.props.onChange({ target: { value: "New rule" } });
  tree = await settle(h(PreferencesView), own);
  const postPromise = findBtn(tree, "Save").props.onClick({ preventDefault() {} });
  await new Promise((r) => setTimeout(r, 0));

  const busyAddTree = render(h(PreferencesView), own);
  const addFooter = byType(busyAddTree, D.DialogFooter)[0]!;
  const addFooterTree = render(addFooter.props.children, own);
  for (const label of ["Cancel", "Save"]) {
    const btn = findBtn(addFooterTree, label);
    expect(btn.props.disabled, \`Add \${label} disabled\`).toBe(true);
    const reasonId = btn.props["aria-describedby"];
    expect(Boolean(reasonId), \`Add \${label} aria-describedby\`).toBe(true);
    const reasonNode = addFooterTree.find((n) => n.props?.id === reasonId);
    expect(text(reasonNode?.props.children)).toContain("Wait for the current change to finish.");
  }
  const addTooltips = byType(addFooterTree, Tooltip).filter((tp) =>
    String(tp.props.content).includes("Wait for the current change to finish.")
  );
  expect(addTooltips).toHaveLength(2);
  expect(addTooltips.every((tp) => tp.props.children?.props?.tabIndex === 0)).toBe(true);

  releasePost!();
  await postPromise;
  tree = await settle(h(PreferencesView), own);

  // 2. Delete dialog in flight: both Cancel and Delete inside DialogFooter have Tooltip + focusable span + aria-describedby
  byType(tree, Button).find((n) => n.props["data-action"] === "delete-p1")!.props.onClick();
  tree = await settle(h(PreferencesView), own);
  const deletePromise = byType(tree, Button)
    .find((n) => n.props["data-action"] === "confirm-delete")!
    .props.onClick();
  await new Promise((r) => setTimeout(r, 0));

  const busyDelTree = render(h(PreferencesView), own);
  const delFooter = byType(busyDelTree, D.DialogFooter)[0]!;
  const delFooterTree = render(delFooter.props.children, own);
  for (const label of ["Cancel", "Delete"]) {
    const btn = findBtn(delFooterTree, label);
    expect(btn.props.disabled, \`Delete \${label} disabled\`).toBe(true);
    const reasonId = btn.props["aria-describedby"];
    expect(Boolean(reasonId), \`Delete \${label} aria-describedby\`).toBe(true);
    const reasonNode = delFooterTree.find((n) => n.props?.id === reasonId);
    expect(text(reasonNode?.props.children)).toContain("Wait for the current change to finish.");
  }
  const delTooltips = byType(delFooterTree, Tooltip).filter((tp) =>
    String(tp.props.content).includes("Wait for the current change to finish.")
  );
  expect(delTooltips).toHaveLength(2);
  expect(delTooltips.every((tp) => tp.props.children?.props?.tabIndex === 0)).toBe(true);

  releaseDelete!();
  await deletePromise;
  await settle(h(PreferencesView), own);
});

it("preserves the reload error and clears stale items when reload after space-mismatch fails (4911481051)", async () => {
  setLanguage("en");
  resetRender();

  let failReload = false;
  installFetch((req) => {
    if (req.method === "GET" && req.path === "/api/user-preferences") {
      if (failReload) {
        return { status: 500, body: { success: false, error: "Reload of personal space failed" } };
      }
      return {
        body: {
          success: true,
          data: {
            path: "/tmp/work/user-preferences.md",
            spaceId: "work",
            exists: true,
            settings: {
              userPreferences: true,
              userPreferencesConfirmSessions: 2,
              userPreferencesTokenBudget: 400,
              userPreferencesGuard: "full",
            },
            items: [{ id: "p1", text: "Work rule p1", state: "candidate", support: 1, evidence: [] }],
          },
        },
      };
    }
    if (req.method === "PATCH" && req.path === "/api/user-preferences/items/p1") {
      failReload = true;
      return {
        status: 409,
        body: {
          success: false,
          code: "space-mismatch",
          error: "Active memory space changed. Reload user preferences and try again.",
        },
      };
    }
    return { status: 404, body: { success: false, error: "Not found" } };
  });

  let tree = await settle(h(PreferencesView), own);
  expect(allText(tree)).toContain("Work rule p1");

  byType(tree, Button).find((n) => n.props["data-action"] === "confirm-p1")!.props.onClick();
  tree = await settle(h(PreferencesView), own);

  const pageText = allText(tree);
  expect(pageText).toContain("Reload of personal space failed");
  expect(pageText).not.toContain("Reloaded the current space");
  expect(pageText).not.toContain("Work rule p1");
  expect(pageText).not.toContain("/tmp/work/user-preferences.md");
});
`,
        "utf8"
      );

      const webDir = join(rootDir, "web");
      const { exitCode, output } = await runBunTest(
        [`--tsconfig-override=${join(webDir, "tsconfig.app.json")}`, harness],
        { cwd: webDir }
      );
      expect(exitCode, output).toBe(0);
    },
    TEST_PARENT_TIMEOUT_MS
  );
});

describe("User preferences settings catalogue, writer and card (7.4)", () => {
  it("lists all four keys in PAGE_KEYS, Settings search and visibleSettingsSections even with < 2 profiles", () => {
    for (const key of [
      "userPreferences",
      "userPreferencesConfirmSessions",
      "userPreferencesTokenBudget",
      "userPreferencesGuard",
    ]) {
      expect(PAGE_KEYS.has(key), key).toBe(true);
    }

    for (const profileCount of [undefined, 0, 1, 2]) {
      const ids = visibleSettingsSections(profileCount).map((section) => section.id as string);
      expect(ids, `profileCount=${String(profileCount)}`).toContain(
        "settings-section-user-preferences"
      );
    }

    const matches = searchSettings("preferences", SETTINGS_CATALOGUE, "en");
    expect(matches.some((entry) => entry.anchor === "settings-section-user-preferences")).toBe(
      true
    );

    const cardSource = readRepoFile("web/src/lib/components/settings/UserPreferencesSection.tsx");
    expect(cardSource.split("\n").length).toBeLessThanOrEqual(500);
    const cjk = /[一-鿿]/;
    const arabic = /[؀-ۿ]/;
    for (const match of cardSource.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) {
      const msg = match[1]!.replace(/\\"/g, '"');
      const pair = (settingsCatalogueText as Record<string, readonly [string, string]>)[msg];
      expect(Boolean(pair && cjk.test(pair[0]) && arabic.test(pair[1])), msg).toBe(true);
    }
  });

  it("enforces global-only, off-only project rules, and tolerant globalValue in getSettingsSnapshot (UP-G7-03)", () => {
    const globalPath = configModule.getGlobalConfigWritePath();
    try {
      rmSync(globalPath, { force: true });
      const projOff = join(scratch, "proj-off");
      mkdirSync(join(projOff, ".opencode"), { recursive: true });
      writeFileSync(
        join(projOff, ".opencode", "omms.jsonc"),
        JSON.stringify({
          userPreferences: false,
          userPreferencesConfirmSessions: 7,
          userPreferencesTokenBudget: 900,
          userPreferencesGuard: "strip",
        }),
        "utf8"
      );
      configModule.initConfig(projOff);
      const snapOff = getSettingsSnapshot(projOff, configModule);
      const sOff = snapOff.settings as Record<
        string,
        { value: unknown; source: string; globalValue: unknown }
      >;
      expect(sOff.userPreferences).toMatchObject({
        value: false,
        source: "project",
        globalValue: true,
      });
      expect(sOff.userPreferencesConfirmSessions).toMatchObject({
        value: 2,
        source: "default",
        globalValue: 2,
      });
      expect(sOff.userPreferencesTokenBudget).toMatchObject({
        value: 400,
        source: "default",
        globalValue: 400,
      });
      expect(sOff.userPreferencesGuard).toMatchObject({
        value: "full",
        source: "default",
        globalValue: "full",
      });

      // Global userPreferences: false cannot be turned on by a project config
      mkdirSync(join(globalPath, ".."), { recursive: true });
      writeFileSync(globalPath, JSON.stringify({ userPreferences: false }), "utf8");
      const projOn = join(scratch, "proj-on");
      mkdirSync(join(projOn, ".opencode"), { recursive: true });
      writeFileSync(
        join(projOn, ".opencode", "omms.jsonc"),
        JSON.stringify({ userPreferences: true }),
        "utf8"
      );
      configModule.initConfig(projOn);
      const snapOn = getSettingsSnapshot(projOn, configModule);
      const sOn = snapOn.settings as Record<
        string,
        { value: unknown; source: string; globalValue: unknown }
      >;
      expect(sOn.userPreferences).toMatchObject({
        value: false,
        source: "global",
        globalValue: false,
      });

      // Invalid global values fall back tolerantly to defaults instead of leaking raw values
      const projClean = join(scratch, "proj-clean");
      mkdirSync(projClean, { recursive: true });
      writeFileSync(
        globalPath,
        JSON.stringify({
          userPreferences: "yes",
          userPreferencesConfirmSessions: 1,
          userPreferencesTokenBudget: "bad",
          userPreferencesGuard: "off",
        }),
        "utf8"
      );
      configModule.initConfig(projClean);
      const snapInvalid = getSettingsSnapshot(projClean, configModule);
      const sInvalid = snapInvalid.settings as Record<
        string,
        { value: unknown; source: string; globalValue: unknown }
      >;
      expect(sInvalid.userPreferences).toMatchObject({ value: true, globalValue: true });
      expect(sInvalid.userPreferencesConfirmSessions).toMatchObject({ value: 2, globalValue: 2 });
      expect(sInvalid.userPreferencesTokenBudget).toMatchObject({ value: 400, globalValue: 400 });
      expect(sInvalid.userPreferencesGuard).toMatchObject({ value: "full", globalValue: "full" });
    } finally {
      rmSync(globalPath, { force: true });
      configModule.initConfig(scratch);
    }
  });

  it("accepts a valid value and rejects an invalid value for each of the four keys in writeGlobalConfigKeys", async () => {
    const rev0 = readGlobalConfigRevision();

    await expect(writeGlobalConfigKeys({ userPreferences: "yes" }, rev0)).rejects.toThrow(
      /Invalid userPreferences setting: accepted true, false/
    );
    await expect(
      writeGlobalConfigKeys({ userPreferencesConfirmSessions: 1 }, rev0)
    ).rejects.toThrow(
      /Invalid userPreferencesConfirmSessions setting: accepted whole numbers from 2 to 10/
    );
    await expect(writeGlobalConfigKeys({ userPreferencesTokenBudget: 99 }, rev0)).rejects.toThrow(
      /Invalid userPreferencesTokenBudget setting: accepted whole numbers from 100 to 2000/
    );
    await expect(writeGlobalConfigKeys({ userPreferencesGuard: "off" }, rev0)).rejects.toThrow(
      /Invalid userPreferencesGuard setting: accepted full, strip/
    );

    const r1 = await writeGlobalConfigKeys({ userPreferences: false }, rev0);
    const r2 = await writeGlobalConfigKeys({ userPreferencesConfirmSessions: 4 }, r1.revision);
    const r3 = await writeGlobalConfigKeys({ userPreferencesTokenBudget: 600 }, r2.revision);
    const r4 = await writeGlobalConfigKeys({ userPreferencesGuard: "strip" }, r3.revision);
    expect(r4.revision).not.toBe(rev0);

    const writtenPath = configModule.getGlobalConfigWritePath();
    const written = parseJsonc(readFileSync(writtenPath, "utf8")) as Record<string, unknown>;
    expect(written.userPreferences).toBe(false);
    expect(written.userPreferencesConfirmSessions).toBe(4);
    expect(written.userPreferencesTokenBudget).toBe(600);
    expect(written.userPreferencesGuard).toBe("strip");
  });

  it(
    "renders UserPreferencesSection, refuses out-of-range input, shows guard limits and saves via confirm dialog",
    async () => {
      const reactUrl = pathToFileURL(join(rootDir, "web/node_modules/react/index.js")).href;
      const spaceKitUrl = pathToFileURL(join(rootDir, "web/tests/space-kit.tsx")).href;
      const sectionUrl = pathToFileURL(
        join(rootDir, "web/src/lib/components/settings/UserPreferencesSection.tsx")
      ).href;
      const settingRowUrl = pathToFileURL(
        join(rootDir, "web/src/lib/components/settings/SettingRow.tsx")
      ).href;
      const confirmDialogUrl = pathToFileURL(
        join(rootDir, "web/src/lib/components/settings/SettingsConfirmDialog.tsx")
      ).href;
      const changeListUrl = pathToFileURL(
        join(rootDir, "web/src/lib/components/settings/SettingsChangeList.tsx")
      ).href;
      const calloutUrl = pathToFileURL(
        join(rootDir, "web/src/lib/components/skills/Callout.tsx")
      ).href;
      const buttonUrl = pathToFileURL(join(rootDir, "web/src/lib/components/ui/button.tsx")).href;
      const inputUrl = pathToFileURL(join(rootDir, "web/src/lib/components/ui/input.tsx")).href;
      const switchUrl = pathToFileURL(join(rootDir, "web/src/lib/components/ui/switch.tsx")).href;
      const sectionTooltipUrl = pathToFileURL(
        join(rootDir, "web/src/lib/components/ui/tooltip.tsx")
      ).href;
      const sectionDialogUrl = pathToFileURL(
        join(rootDir, "web/src/lib/components/ui/dialog.tsx")
      ).href;
      const settingsApiUrl = pathToFileURL(join(rootDir, "web/src/lib/settings-api.ts")).href;
      const sectionI18nUrl = pathToFileURL(join(rootDir, "web/src/lib/i18n/index.ts")).href;

      const harness = join(scratch, "render-user-preferences-section.spec.ts");
      writeFileSync(
        harness,
        `import { expect, it } from "bun:test";
import { createElement as h } from ${JSON.stringify(reactUrl)};
import { installFetch, installReact, resetRender, settle, allText, byType, text } from ${JSON.stringify(spaceKitUrl)};

installReact();

const { UserPreferencesSection } = await import(${JSON.stringify(sectionUrl)});
const { SettingRow } = await import(${JSON.stringify(settingRowUrl)});
const { SettingsConfirmDialog } = await import(${JSON.stringify(confirmDialogUrl)});
const { SettingsChangeList } = await import(${JSON.stringify(changeListUrl)});
const { Callout } = await import(${JSON.stringify(calloutUrl)});
const { Button } = await import(${JSON.stringify(buttonUrl)});
const { Input } = await import(${JSON.stringify(inputUrl)});
const { Switch } = await import(${JSON.stringify(switchUrl)});
const { Tooltip } = await import(${JSON.stringify(sectionTooltipUrl)});
const D = await import(${JSON.stringify(sectionDialogUrl)});
const { setLanguage } = await import(${JSON.stringify(sectionI18nUrl)});

const own = [UserPreferencesSection, SettingRow, SettingsConfirmDialog, SettingsChangeList, Callout];

it("validates range, shows guard limits and saves through confirm-before-save", async () => {
  let revision = "rev-1";
  let saved = {
    userPreferences: true,
    userPreferencesConfirmSessions: 2,
    userPreferencesTokenBudget: 400,
    userPreferencesGuard: "full",
  };
  const patches: Array<unknown> = [];

  let readOnlyFlag = false;
  installFetch((req) => {
    if (req.method === "GET" && req.path === "/api/settings") {
      return {
        body: {
          revision,
          readOnly: readOnlyFlag,
          settings: Object.fromEntries(
            Object.entries(saved).map(([k, v]) => [k, { value: v, source: "global", globalValue: v }])
          ),
        },
      };
    }
    if (req.method === "PATCH" && req.path === "/api/settings") {
      patches.push(req.body);
      saved = { ...saved, ...(req.body.edits ?? {}) };
      revision = "rev-2";
      return { body: { revision, migratedLegacy: false } };
    }
    return { status: 404, body: { error: "Not found" } };
  });

  let tree = await settle(h(UserPreferencesSection), own);
  const rendered = allText(tree);
  expect(rendered).toContain("User preferences");
  expect(rendered.toLowerCase()).toContain("english");
  expect(rendered.toLowerCase()).toContain("offline");
  expect(rendered.toLowerCase()).toContain("project");

  // Unchanged Save button is disabled with Tooltip + focusable span + aria-describedby reason
  const initialSaveBtn = byType(tree, Button).find((n) => text(n.props.children) === "Save")!;
  expect(initialSaveBtn.props.disabled).toBe(true);
  expect(initialSaveBtn.props["aria-describedby"]).toBe("up-settings-save-reason");
  expect(
    text(tree.find((n) => n.props?.id === "up-settings-save-reason")?.props.children)
  ).toBe("Change a setting to turn on Save.");
  expect(
    byType(tree, Tooltip).some(
      (tp) =>
        tp.props.content === "Change a setting to turn on Save." &&
        tp.props.children?.props?.tabIndex === 0
    )
  ).toBe(true);

  // Out-of-range confirmSessions = 1 refuses Save, names range 2 to 10, and exposes reason on Save Tooltip + aria-describedby
  const confirmInput = byType(tree, Input).find((n) => n.props.id === "up-setting-userPreferencesConfirmSessions")!;
  confirmInput.props.onChange({ target: { value: "1" } });
  tree = await settle(h(UserPreferencesSection), own);
  expect(allText(tree)).toMatch(/2.*10/);
  const saveBtnWhenInvalid = byType(tree, Button).find((n) => text(n.props.children) === "Save")!;
  expect(saveBtnWhenInvalid.props.disabled).toBe(true);
  expect(saveBtnWhenInvalid.props["aria-describedby"]).toBe("up-settings-save-reason");
  expect(
    text(tree.find((n) => n.props?.id === "up-settings-save-reason")?.props.children)
  ).toBe("Use a whole number from 2 to 10.");
  expect(
    byType(tree, Tooltip).some(
      (tp) =>
        tp.props.content === "Use a whole number from 2 to 10." &&
        tp.props.children?.props?.tabIndex === 0
    )
  ).toBe(true);
  saveBtnWhenInvalid.props.onClick?.();
  expect(patches).toHaveLength(0);

  // Restore confirmSessions to 2 and change tokenBudget to 600
  byType(tree, Input)
    .find((n) => n.props.id === "up-setting-userPreferencesConfirmSessions")!
    .props.onChange({ target: { value: "2" } });
  tree = await settle(h(UserPreferencesSection), own);
  byType(tree, Input)
    .find((n) => n.props.id === "up-setting-userPreferencesTokenBudget")!
    .props.onChange({ target: { value: "600" } });
  tree = await settle(h(UserPreferencesSection), own);

  const saveBtn = byType(tree, Button).find((n) => text(n.props.children) === "Save")!;
  expect(saveBtn.props.disabled).toBe(false);
  saveBtn.props.onClick();
  tree = await settle(h(UserPreferencesSection), own);

  // Confirm dialog lists the change before saving
  expect(allText(tree)).toContain("600");
  expect(patches).toHaveLength(0);

  const dialogButtons = byType(tree, Button).filter((n) => text(n.props.children) === "Save");
  await dialogButtons[dialogButtons.length - 1]!.props.onClick();
  tree = await settle(h(UserPreferencesSection), own);

  expect(patches).toEqual([
    { revision: "rev-1", edits: { userPreferencesTokenBudget: 600 } },
  ]);

  // Turn userPreferences off and verify confirm dialog lists the change before writing
  byType(tree, Switch)[0]!.props.onCheckedChange(false);
  tree = await settle(h(UserPreferencesSection), own);
  byType(tree, Button).find((n) => text(n.props.children) === "Save")!.props.onClick();
  tree = await settle(h(UserPreferencesSection), own);
  expect(allText(tree)).toContain("Off");

  // Read-only snapshot also disables Save with focusable Tooltip + aria-describedby reason
  readOnlyFlag = true;
  const { reloadSettingsSnapshot } = await import(${JSON.stringify(settingsApiUrl)});
  await reloadSettingsSnapshot();
  tree = await settle(h(UserPreferencesSection), own);
  const roSaveBtn = byType(tree, Button).find((n) => text(n.props.children) === "Save")!;
  expect(roSaveBtn.props.disabled).toBe(true);
  expect(roSaveBtn.props["aria-describedby"]).toBe("up-settings-save-reason");
  expect(
    byType(tree, Tooltip).some(
      (tp) =>
        tp.props.content === "Saving is turned off until the file is fixed." &&
        tp.props.children?.props?.tabIndex === 0
    )
  ).toBe(true);
});

it("localises settings save and load errors in Chinese and Arabic in both the dialog and the card (4911480863)", async () => {
  try {
    setLanguage("zh");
    resetRender();

    let patchError = "Config changed. Reload settings and save again.";
    let patchStatus = 409;
    const saved = {
      userPreferences: true,
      userPreferencesConfirmSessions: 2,
      userPreferencesTokenBudget: 400,
      userPreferencesGuard: "full",
    };
    installFetch((req) => {
      if (req.method === "GET" && req.path === "/api/settings") {
        return {
          body: {
            revision: "rev-1",
            readOnly: false,
            settings: Object.fromEntries(
              Object.entries(saved).map(([k, v]) => [k, { value: v, source: "global", globalValue: v }])
            ),
          },
        };
      }
      if (req.method === "PATCH" && req.path === "/api/settings") {
        return { status: patchStatus, body: { error: patchError } };
      }
      return { status: 404, body: { error: "Not found" } };
    });

    const { reloadSettingsSnapshot } = await import(${JSON.stringify(settingsApiUrl)});
    await reloadSettingsSnapshot();

    // 1. Revision conflict in Chinese translates in BOTH SettingsConfirmDialog and the card alert
    let tree = await settle(h(UserPreferencesSection), own);
    byType(tree, Input)
      .find((n) => n.props.id === "up-setting-userPreferencesTokenBudget")!
      .props.onChange({ target: { value: "600" } });
    tree = await settle(h(UserPreferencesSection), own);

    byType(tree, Button).find((n) => text(n.props.children) === "保存")!.props.onClick();
    tree = await settle(h(UserPreferencesSection), own);
    const zhSaveBtns = byType(tree, Button).filter((n) => text(n.props.children) === "保存");
    await zhSaveBtns[zhSaveBtns.length - 1]!.props.onClick();
    tree = await settle(h(UserPreferencesSection), own);

    const zhDialogText = text(byType(tree, D.DialogContent)[0]!.props.children);
    expect(zhDialogText).toContain("设置文件已更改。请重新加载设置后再次保存。");
    expect(zhDialogText).not.toContain("Config changed");
    const zhCardAlerts = tree
      .filter((n) => n.props?.role === "alert")
      .map((n) => text(n.props.children));
    expect(zhCardAlerts).toContain("设置文件已更改。请重新加载设置后再次保存。");
    expect(allText(tree)).not.toContain("Config changed");

    // Close dialog, switch to Arabic, and verify revision conflict + unmapped server error in Arabic
    byType(tree, Button).find((n) => text(n.props.children) === "取消")!.props.onClick();
    setLanguage("ar");
    tree = await settle(h(UserPreferencesSection), own);
    // Card alert retranslates automatically after language switch
    expect(allText(tree)).toContain("تغيّر ملف الإعدادات. أعد تحميل الإعدادات ثم احفظ مجدداً.");
    expect(allText(tree)).not.toContain("Config changed");

    byType(tree, Button).find((n) => text(n.props.children) === "حفظ")!.props.onClick();
    tree = await settle(h(UserPreferencesSection), own);
    const arSaveBtns = byType(tree, Button).filter((n) => text(n.props.children) === "حفظ");
    await arSaveBtns[arSaveBtns.length - 1]!.props.onClick();
    tree = await settle(h(UserPreferencesSection), own);
    const arDialogText = text(byType(tree, D.DialogContent)[0]!.props.children);
    expect(arDialogText).toContain("تغيّر ملف الإعدادات. أعد تحميل الإعدادات ثم احفظ مجدداً.");
    expect(arDialogText).not.toContain("Config changed");

    // Unmapped server error in Arabic falls back to translated Arabic error instead of raw English
    byType(tree, Button).find((n) => text(n.props.children) === "إلغاء")!.props.onClick();
    tree = await settle(h(UserPreferencesSection), own);
    patchStatus = 500;
    patchError = "Unexpected disk write failure";
    byType(tree, Button).find((n) => text(n.props.children) === "حفظ")!.props.onClick();
    tree = await settle(h(UserPreferencesSection), own);
    const arSaveBtns2 = byType(tree, Button).filter((n) => text(n.props.children) === "حفظ");
    await arSaveBtns2[arSaveBtns2.length - 1]!.props.onClick();
    tree = await settle(h(UserPreferencesSection), own);
    expect(allText(tree)).not.toContain("Unexpected disk write failure");
    expect(text(byType(tree, D.DialogContent)[0]!.props.children)).toContain(
      "تعذّر حفظ إعدادات تفضيلات المستخدم"
    );
  } finally {
    setLanguage("en");
  }
});
`,
        "utf8"
      );

      const webDir = join(rootDir, "web");
      const { exitCode, output } = await runBunTest(
        [`--tsconfig-override=${join(webDir, "tsconfig.app.json")}`, harness],
        { cwd: webDir }
      );
      expect(exitCode, output).toBe(0);
    },
    TEST_PARENT_TIMEOUT_MS
  );
});
