import { expect, it } from "bun:test";
import {
  SELF_UPDATE_RETRY_MS,
  STABLE_INSTALL_URL,
  pluginSelfUpdateDeps,
  resolvePluginRoot,
  startPluginSelfUpdate,
  type PluginSelfUpdateDeps,
} from "../src/adapters/antigravity/plugin-self-update.js";

const ROOT = "/plugins/omms";
const AGY = "/usr/local/bin/agy";

/** A plugin at `plugin` with npm `latest` at `latest`. Nothing touches the real home, npm or agy. */
function fake(options: {
  plugin?: string | null;
  latest?: string | null;
  enabled?: boolean;
  root?: string | undefined;
  agy?: string | null;
  marker?: { version: string; startedAt: number } | null;
  now?: number;
  spawnThrows?: boolean;
}) {
  const spawned: { command: string; args: string[] }[] = [];
  const logs: { message: string; data: Record<string, unknown> }[] = [];
  const requests: string[] = [];
  let marker = options.marker ?? null;
  const deps: PluginSelfUpdateDeps = {
    enabled: options.enabled ?? true,
    pluginRoot: "root" in options ? options.root : ROOT,
    readPluginVersion: (root) => {
      expect(root).toBe(ROOT);
      if (options.plugin === null) throw new Error("no manifest");
      return options.plugin ?? "7.5.0";
    },
    fetch: (async (url: string) => {
      requests.push(String(url));
      if (options.latest === null) throw new Error("offline");
      return new Response(JSON.stringify({ version: options.latest ?? "7.6.0" }), { status: 200 });
    }) as unknown as typeof fetch,
    now: () => options.now ?? 1_000_000,
    readMarker: () => marker,
    writeMarker: (value) => {
      marker = value;
    },
    findAgy: () => ("agy" in options ? options.agy! : AGY),
    spawnDetached: (command, args) => {
      if (options.spawnThrows) throw new Error("ENOENT");
      spawned.push({ command, args });
    },
    log: (message, data) => logs.push({ message, data }),
  };
  return { deps, spawned, logs, requests, marker: () => marker };
}

it("starts the reinstall from the stable branch when npm has a newer release", async () => {
  const f = fake({});
  expect(await startPluginSelfUpdate(f.deps)).toBe("started");
  expect(f.spawned).toEqual([
    { command: AGY, args: ["plugin", "install", "https://github.com/cmdaltctr/omms/tree/stable"] },
  ]);
  expect(STABLE_INSTALL_URL).toBe("https://github.com/cmdaltctr/omms/tree/stable");
  expect(f.marker()).toEqual({ version: "7.6.0", startedAt: 1_000_000 });
  expect(f.logs).toEqual([
    {
      message: "Antigravity plugin self-update",
      data: { code: "started", plugin: "7.5.0", latest: "7.6.0" },
    },
  ]);
});

it("does nothing when the plugin is on npm latest", async () => {
  const f = fake({ plugin: "7.6.0" });
  expect(await startPluginSelfUpdate(f.deps)).toBe("current");
  expect(f.spawned).toEqual([]);
  expect(f.marker()).toBeNull();
});

it("sends no request and starts nothing when the update check is turned off", async () => {
  const f = fake({ enabled: false });
  expect(await startPluginSelfUpdate(f.deps)).toBe("disabled");
  expect(f.requests).toEqual([]);
  expect(f.spawned).toEqual([]);
});

it("starts nothing and does not throw when the npm request fails", async () => {
  const f = fake({ latest: null });
  expect(await startPluginSelfUpdate(f.deps)).toBe("unreachable");
  expect(f.spawned).toEqual([]);
  expect(f.marker()).toBeNull();
});

it("does not start a second update for the same release within the retry window", async () => {
  const f = fake({ marker: { version: "7.6.0", startedAt: 1_000_000 - 60_000 } });
  expect(await startPluginSelfUpdate(f.deps)).toBe("recent");
  expect(f.spawned).toEqual([]);
});

it("tries again after the retry window", async () => {
  const f = fake({
    marker: { version: "7.6.0", startedAt: 1_000_000 - SELF_UPDATE_RETRY_MS - 1 },
  });
  expect(await startPluginSelfUpdate(f.deps)).toBe("started");
});

it("starts at once for a release newer than the one it last tried", async () => {
  const f = fake({ latest: "7.7.0", marker: { version: "7.6.0", startedAt: 1_000_000 } });
  expect(await startPluginSelfUpdate(f.deps)).toBe("started");
  expect(f.marker()?.version).toBe("7.7.0");
});

it("starts nothing when there is no plugin root", async () => {
  const f = fake({ root: undefined });
  expect(await startPluginSelfUpdate(f.deps)).toBe("no-plugin");
  expect(f.requests).toEqual([]);
  expect(f.spawned).toEqual([]);
});

it("starts nothing when the plugin manifest cannot be read", async () => {
  const f = fake({ plugin: null });
  expect(await startPluginSelfUpdate(f.deps)).toBe("unreadable-plugin");
  expect(f.spawned).toEqual([]);
});

it("ignores a prerelease on npm", async () => {
  const f = fake({ latest: "8.0.0-beta.1" });
  expect(await startPluginSelfUpdate(f.deps)).toBe("current");
  expect(f.spawned).toEqual([]);
});

it("starts nothing and writes no marker when agy is not on PATH", async () => {
  const f = fake({ agy: null });
  expect(await startPluginSelfUpdate(f.deps)).toBe("no-agy");
  expect(f.spawned).toEqual([]);
  expect(f.marker()).toBeNull();
  expect(f.logs[0]?.data.code).toBe("no-agy");
});

it("reports a failed start without throwing and writes no marker", async () => {
  const f = fake({ spawnThrows: true });
  expect(await startPluginSelfUpdate(f.deps)).toBe("spawn-failed");
  expect(f.marker()).toBeNull();
  expect(f.logs[0]?.data.code).toBe("spawn-failed");
});

it("never throws when writing the marker fails after spawn succeeds", async () => {
  const f = fake({});
  const deps: PluginSelfUpdateDeps = {
    ...f.deps,
    writeMarker: () => {
      throw new Error("EROFS");
    },
  };
  expect(await startPluginSelfUpdate(deps)).toBe("started");
  expect(f.spawned).toHaveLength(1);
});

it("prefers PLUGIN_ROOT, then a working folder that holds the manifest", () => {
  const holds = (folder: string) => (path: string) =>
    path.replaceAll("\\", "/") === `${folder}/.antigravity-plugin/plugin.json`;
  expect(resolvePluginRoot({ PLUGIN_ROOT: "/from/env" }, "/cwd", holds("/cwd"))).toBe("/from/env");
  expect(resolvePluginRoot({}, "/cwd", holds("/cwd"))).toBe("/cwd");
  expect(resolvePluginRoot({}, "/cwd", holds("/elsewhere"))).toBeUndefined();
});

it("turns the production update check off when OMMS_DISABLE_UPDATE_CHECK is 1, and on otherwise", () => {
  const log = () => undefined;
  expect(pluginSelfUpdateDeps(log, { OMMS_DISABLE_UPDATE_CHECK: "1" }).enabled).toBe(false);
  expect(pluginSelfUpdateDeps(log, {}).enabled).toBe(true);
  expect(pluginSelfUpdateDeps(log, { OMMS_DISABLE_UPDATE_CHECK: "0" }).enabled).toBe(true);
  expect(pluginSelfUpdateDeps(log, { OMMS_DISABLE_UPDATE_CHECK: "" }).enabled).toBe(true);
});

it("starts nothing and asks npm for nothing when the env turns the check off", async () => {
  const f = fake({});
  const enabled = pluginSelfUpdateDeps(f.deps.log, { OMMS_DISABLE_UPDATE_CHECK: "1" }).enabled;
  expect(await startPluginSelfUpdate({ ...f.deps, enabled })).toBe("disabled");
  expect(f.requests).toEqual([]);
  expect(f.spawned).toEqual([]);
});
