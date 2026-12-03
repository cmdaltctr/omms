import { beforeEach, describe, expect, it } from "bun:test";
import {
  allText,
  byText,
  byType,
  installFetch,
  installReact,
  resetRender,
  settle,
} from "./space-kit.tsx";

installReact();

const { ArchivedSkills, RestoreSkillDialog } =
  await import("../src/lib/components/skills/ArchivedSkills.tsx");
const { SkillDeleteDialog } = await import("../src/lib/components/skills/SkillDeleteDialog.tsx");
const { HuePill } = await import("../src/lib/components/skills/HuePill.tsx");
const { Callout } = await import("../src/lib/components/skills/Callout.tsx");
const { PagedList } = await import("../src/lib/components/paged-list/index.ts");
const { Button } = await import("../src/lib/components/ui/button.tsx");
const { Input } = await import("../src/lib/components/ui/input.tsx");
const { Tooltip } = await import("../src/lib/components/ui/tooltip.tsx");

const own = [
  ArchivedSkills,
  RestoreSkillDialog,
  SkillDeleteDialog,
  HuePill,
  Callout,
  PagedList,
  Button,
  Input,
  Tooltip,
];

const entry = (name: string, group?: string) => ({
  id: `~/.agents/skills/archived/${group ? `${group}/` : ""}${name}`,
  name,
  ...(group ? { group } : {}),
  originalPath: `/home/u/.agents/skills/${name}`,
  originalDisplay: `~/.agents/skills/${name}`,
  archivePath: `/home/u/.agents/skills/archived/${group ? `${group}/` : ""}${name}`,
  archiveDisplay: `~/.agents/skills/archived/${group ? `${group}/` : ""}${name}`,
  homeFolder: "/home/u/.agents/skills",
  homeDisplay: "~/.agents/skills",
  archivedAt: Date.UTC(2026, 9, 15),
  files: 3,
  bytes: 1200,
  links: [],
  linkDisplays: [],
  byHand: false,
});

beforeEach(() => resetRender());

describe("Archived skills list with groups", () => {
  it("shows the group of a grouped entry and nothing for a flat one", async () => {
    installFetch(() => ({ body: { success: true, data: {} } }));
    const tree = await settle(
      <ArchivedSkills
        entries={[entry("cloudflare-workers", "cloudflare"), entry("s-old")]}
        onChanged={() => {}}
      />,
      own
    );
    const text = allText(tree);
    expect(text).toContain("cloudflare-workers");
    expect(text).toContain("In group cloudflare");
    expect(text.match(/In group/g)).toHaveLength(1);
  });

  it("restores a grouped entry by its full id", async () => {
    const requests = installFetch(() => ({
      body: { success: true, code: "restored", data: { entry: {} } },
    }));
    let changed = 0;
    const grouped = entry("cloudflare-workers", "cloudflare");
    const el = <ArchivedSkills entries={[grouped]} onChanged={() => (changed += 1)} />;
    let tree = await settle(el, own);
    (byText(tree, "button", "Restore")[0]!.props.onClick as () => void)();
    tree = await settle(el, own);
    const confirm = byText(tree, "button", "Restore").at(-1)!;
    (confirm.props.onClick as () => void)();
    await settle(el, own);
    expect(requests.find((r) => r.path === "/api/skills/restore")?.body).toEqual({
      id: "~/.agents/skills/archived/cloudflare/cloudflare-workers",
    });
    expect(changed).toBe(1);
  });

  it("deletes a grouped entry by its full id after the typed name matches", async () => {
    const requests = installFetch((req) =>
      req.path.startsWith("/api/skills/archive/preview")
        ? {
            body: {
              success: true,
              code: "preview",
              data: {
                preview: {
                  name: "cloudflare-workers",
                  indexedPath: null,
                  realPath: "/home/u/.agents/skills/archived/cloudflare/cloudflare-workers",
                  display: "~/.agents/skills/archived/cloudflare/cloudflare-workers",
                  homeFolder: "/home/u/.agents/skills",
                  homeDisplay: "~/.agents/skills",
                  targetDisplay: null,
                  files: 3,
                  bytes: 1,
                  links: [],
                  linkDisplays: [],
                  blocked: null,
                  blockedMessage: null,
                },
              },
            },
          }
        : { body: { success: true, code: "deleted", data: {} } }
    );
    const grouped = entry("cloudflare-workers", "cloudflare");
    const el = (
      <SkillDeleteDialog
        target={{ kind: "archived", id: grouped.id, name: grouped.name }}
        onDone={() => {}}
        onClose={() => {}}
      />
    );
    let tree = await settle(el, own);
    (byType(tree, "input")[0]!.props.onChange as (e: { target: { value: string } }) => void)({
      target: { value: "cloudflare-workers" },
    });
    tree = await settle(el, own);
    (byText(tree, "button", "Delete for good")[0]!.props.onClick as () => void)();
    await settle(el, own);
    expect(requests[0]!.path).toBe(
      `/api/skills/archive/preview?${new URLSearchParams({ id: grouped.id, action: "delete" })}`
    );
    expect(requests.find((r) => r.path === "/api/skills/delete-skill")?.body).toEqual({
      id: grouped.id,
      confirm: "cloudflare-workers",
    });
  });
});
