import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { rerankSettingsFor, rerankSettingsFrom } from "../src/services/reranker.js";

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const configUrl = pathToFileURL(join(import.meta.dir, "../src/config.js")).href;
const rerankerUrl = pathToFileURL(join(import.meta.dir, "../src/services/reranker.js")).href;

/** Child-process scenario with a temp HOME (same pattern as threshold-config.test.ts). */
async function rerankerConfigScenario(
  files: { global?: string; project?: string },
  body: string
): Promise<any> {
  const home = mkdtempSync(join(tmpdir(), "omms-reranker-cfg-"));
  tempDirs.push(home);
  const project = mkdtempSync(join(tmpdir(), "omms-reranker-proj-"));
  tempDirs.push(project);
  const globalPath = join(home, ".config", "omms", "omms.jsonc");
  const projectPath = join(project, ".opencode", "omms.jsonc");
  if (files.global !== undefined) {
    mkdirSync(join(home, ".config", "omms"), { recursive: true });
    writeFileSync(globalPath, files.global);
  }
  if (files.project !== undefined) {
    mkdirSync(join(project, ".opencode"), { recursive: true });
    writeFileSync(projectPath, files.project);
  }
  const script = `
const cfg = await import(${JSON.stringify(configUrl)});
const { rerankSettingsFrom } = await import(${JSON.stringify(rerankerUrl)});
const project = ${JSON.stringify(project)};
try {
  const result = await (async () => { ${body} })();
  console.log("RERANKER_CFG_RESULT:" + JSON.stringify(result));
} catch (error) {
  console.log("RERANKER_CFG_RESULT:" + JSON.stringify({ error: String(error) }));
}
`;
  const dir = mkdtempSync(join(tmpdir(), "omms-reranker-script-"));
  tempDirs.push(dir);
  const scriptPath = join(dir, "scenario.mjs");
  writeFileSync(scriptPath, script);
  const proc = Bun.spawn(["bun", "run", scriptPath], {
    cwd: home,
    env: { ...process.env, HOME: home, USERPROFILE: home, OMMS_SKIP_LEGACY_MIGRATION: "1" },
  });
  const text = await new Response(proc.stdout).text();
  const error = await new Response(proc.stderr).text();
  expect(await proc.exited, error).toBe(0);
  const match = text.match(/RERANKER_CFG_RESULT:(.*)$/m);
  if (!match) throw new Error(text);
  return JSON.parse(match[1]);
}

const webServerUrl = pathToFileURL(join(import.meta.dir, "../src/services/web-server.ts")).href;
const authTokenUrl = pathToFileURL(join(import.meta.dir, "../src/services/auth-token.ts")).href;
const apiTokensUrl = pathToFileURL(join(import.meta.dir, "../src/services/api-tokens.ts")).href;

/** Web-server scenario mirroring tests/memory-limits-settings.test.ts. */
async function rerankerWebScenario(
  body: string,
  options: { globalConfig?: string; projectConfig?: string } = {}
): Promise<any> {
  const home = mkdtempSync(join(tmpdir(), "omms-reranker-web-"));
  tempDirs.push(home);
  const project = join(home, "project");
  mkdirSync(join(project, ".opencode"), { recursive: true });
  if (options.projectConfig !== undefined) {
    writeFileSync(join(project, ".opencode", "omms.jsonc"), options.projectConfig);
  }
  mkdirSync(join(home, ".config", "omms"), { recursive: true });
  const configPath = join(home, ".config", "omms", "omms.jsonc");
  writeFileSync(configPath, options.globalConfig ?? "{}");
  const script = `
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { WebServer } = await import(${JSON.stringify(webServerUrl)});
    const { getOrCreateAuthToken } = await import(${JSON.stringify(authTokenUrl)});
    const token = getOrCreateAuthToken();
    (await import(${JSON.stringify(apiTokensUrl)})).importConfigApiToken("network-test-token");
    const home = ${JSON.stringify(home)};
    const configPath = ${JSON.stringify(configPath)};
    const server = new WebServer({ enabled: true, host: "127.0.0.1", port: 4747, directory: ${JSON.stringify(project)} });
    const send = (path, method = "GET", body, headers = {}) => server.handleRequest(
      new Request("http://127.0.0.1:4747" + path, { method,
        headers: { "x-omms-token": token, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }),
      "127.0.0.1"
    );
    const output = await (async () => { ${body} })();
    console.log("RESULT:" + JSON.stringify(output));
  `;
  const scriptPath = join(home, "scenario.mjs");
  writeFileSync(scriptPath, script);
  const proc = Bun.spawn(["bun", "run", scriptPath], {
    env: { ...process.env, HOME: home, USERPROFILE: home, OMMS_LOG_FILE: join(home, "omms.log") },
  });
  const text = await new Response(proc.stdout).text();
  const error = await new Response(proc.stderr).text();
  expect(await proc.exited, error).toBe(0);
  const match = text.match(/RESULT:(.*)$/m);
  if (!match) throw new Error(text);
  return JSON.parse(match[1]);
}

describe("reranker settings save and snapshot", () => {
  it("saves the five keys, refreshes the revision, and never writes the value into errors", async () => {
    const result = await rerankerWebScenario(`
      const json = { "content-type": "application/json" };
      const before = await (await send("/api/settings")).json();
      const saved = await send("/api/settings", "PATCH", { edits: {
        rerankerEnabled: true,
        rerankerApiUrl: "http://127.0.0.1:3008/v1",
        rerankerModel: "Qwen3-Reranker-0.6B",
        rerankerApiKey: "env://OMMS_RERANK_KEY",
        rerankerTimeoutMs: 6000 }, revision: before.revision }, json);
      const after = await (await send("/api/settings")).json();
      return { status: saved.status, error: await saved.json().catch(() => null),
        text: readFileSync(configPath, "utf8"),
        settings: after.settings,
        secrets: after.secrets };
    `);
    expect(result.status).toBe(200);
    expect(result.text).toContain('"rerankerEnabled": true');
    expect(result.text).toContain('"rerankerApiUrl": "http://127.0.0.1:3008/v1"');
    expect(result.text).toContain('"rerankerModel": "Qwen3-Reranker-0.6B"');
    expect(result.text).toContain('"rerankerApiKey": "env://OMMS_RERANK_KEY"');
    expect(result.text).toContain('"rerankerTimeoutMs": 6000');
    expect(result.settings.rerankerEnabled).toEqual({
      value: true,
      source: "global",
      globalValue: true,
    });
    expect(result.settings.rerankerTimeoutMs).toEqual({
      value: 6000,
      source: "global",
      globalValue: 6000,
    });
    expect(result.secrets.rerankerApiKey).toMatchObject({
      set: true,
      source: "env",
      reference: "OMMS_RERANK_KEY",
    });
  });

  it("removes a saved reranker key when the edit sends null", async () => {
    const result = await rerankerWebScenario(`
      const json = { "content-type": "application/json" };
      const before = await (await send("/api/settings")).json();
      await send("/api/settings", "PATCH", { edits: { rerankerApiKey: "env://OMMS_RERANK_KEY" }, revision: before.revision }, json);
      const again = await (await send("/api/settings")).json();
      const cleared = await send("/api/settings", "PATCH", { edits: { rerankerApiKey: null }, revision: again.revision }, json);
      return { status: cleared.status, text: readFileSync(configPath, "utf8") };
    `);
    expect(result.status).toBe(200);
    expect(result.text).not.toContain("rerankerApiKey");
  });

  it("rejects invalid reranker edits without writing", async () => {
    const seed = '{ "memoryModel": "keep" }\n';
    const result = await rerankerWebScenario(
      `
      const json = { "content-type": "application/json" };
      const rows = [];
      const invalid = [
        ["rerankerEnabled", "yes"], ["rerankerEnabled", null],
        ["rerankerApiUrl", "ftp://x"], ["rerankerApiUrl", ""],
        ["rerankerModel", " "], ["rerankerApiKey", "sk-literal"],
        ["rerankerTimeoutMs", 499], ["rerankerTimeoutMs", 30001],
        ["rerankerTimeoutMs", 2000.5], ["rerankerTimeoutMs", null], ["rerankerTimeoutMs", "2000"],
        ["rerankerApiUrl", "SECRET-BAD-URL"],
      ];
      for (const [key, value] of invalid) {
        const revision = (await (await send("/api/settings")).json()).revision;
        const response = await send("/api/settings", "PATCH",
          { edits: { [key]: value }, revision }, json);
        rows.push({ key, status: response.status, error: (await response.json()).error });
      }
      return { rows, text: readFileSync(configPath, "utf8") };
    `,
      { globalConfig: seed }
    );
    expect(result.text).toBe(seed);
    for (const row of result.rows) {
      expect(row.status, `${row.key} must be rejected`).toBe(400);
      expect(row.error).toContain(row.key);
    }
    expect(
      result.rows.find((row: { error?: string }) => row.error?.includes("SECRET-BAD"))
    ).toBeUndefined();
  });

  it("marks the reranker keys global-only: a project file value never shows", async () => {
    const result = await rerankerWebScenario(
      `
      const { initConfig } = await import(${JSON.stringify(configUrl)});
      initConfig(join(home, "project"));
      return (await (await send("/api/settings")).json()).settings;
    `,
      {
        globalConfig: JSON.stringify({ rerankerApiUrl: "http://127.0.0.1:3008/v1" }),
        projectConfig: JSON.stringify({
          rerankerApiUrl: "http://evil.example.com/v1",
          rerankerTimeoutMs: 30000,
        }),
      }
    );
    expect(result.rerankerApiUrl).toEqual({
      value: "http://127.0.0.1:3008/v1",
      source: "global",
      globalValue: "http://127.0.0.1:3008/v1",
    });
    expect(result.rerankerTimeoutMs).toEqual({
      value: 4000,
      source: "default",
      globalValue: 4000,
    });
  });

  it("saves rerankerMinScore (including 0), removes it on null, and rejects invalid values", async () => {
    const result = await rerankerWebScenario(`
      const { writeGlobalConfigKeys, readGlobalConfigRevision } = await import(
        ${JSON.stringify(pathToFileURL(join(import.meta.dir, "../src/config-writer.ts")).href)}
      );
      const json = { "content-type": "application/json" };
      const initial = await (await send("/api/settings")).json();
      const savedDecimal = await send("/api/settings", "PATCH",
        { edits: { rerankerMinScore: 0.3 }, revision: initial.revision }, json);
      const afterDecimal = await (await send("/api/settings")).json();
      const savedZero = await send("/api/settings", "PATCH",
        { edits: { rerankerMinScore: 0 }, revision: afterDecimal.revision }, json);
      const afterZero = await (await send("/api/settings")).json();

      const rejected = [];
      for (const value of ["high", "NaN", "SECRET-BAD-CUTOFF", true, {}]) {
        const current = await (await send("/api/settings")).json();
        const response = await send("/api/settings", "PATCH",
          { edits: { rerankerMinScore: value }, revision: current.revision }, json);
        rejected.push({ status: response.status, error: (await response.json()).error });
      }
      const writerRejected = [];
      for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        try {
          await writeGlobalConfigKeys({ rerankerMinScore: value }, readGlobalConfigRevision());
          writerRejected.push(null);
        } catch (error) {
          writerRejected.push(String(error));
        }
      }

      const beforeClear = await (await send("/api/settings")).json();
      const cleared = await send("/api/settings", "PATCH",
        { edits: { rerankerMinScore: null }, revision: beforeClear.revision }, json);
      const afterClear = await (await send("/api/settings")).json();
      return {
        initialSetting: initial.settings.rerankerMinScore,
        savedDecimalStatus: savedDecimal.status,
        decimalSetting: afterDecimal.settings.rerankerMinScore,
        savedZeroStatus: savedZero.status,
        zeroSetting: afterZero.settings.rerankerMinScore,
        rejected,
        writerRejected,
        clearedStatus: cleared.status,
        afterClearText: readFileSync(configPath, "utf8"),
        afterClearSetting: afterClear.settings.rerankerMinScore,
      };
    `);
    expect(result.initialSetting).toEqual({ source: "default" });
    expect(result.savedDecimalStatus).toBe(200);
    expect(result.decimalSetting).toEqual({ value: 0.3, source: "global", globalValue: 0.3 });
    expect(result.savedZeroStatus).toBe(200);
    expect(result.zeroSetting).toEqual({ value: 0, source: "global", globalValue: 0 });
    for (const row of result.rejected) {
      expect(row.status).toBe(400);
      expect(row.error).toContain("rerankerMinScore");
      expect(row.error).not.toContain("high");
      expect(row.error).not.toContain("NaN");
      expect(row.error).not.toContain("SECRET-BAD-CUTOFF");
    }
    for (const message of result.writerRejected) {
      expect(message).toContain("rerankerMinScore");
      expect(message).not.toContain("NaN");
      expect(message).not.toContain("Infinity");
    }
    expect(result.clearedStatus).toBe(200);
    expect(result.afterClearText).not.toContain("rerankerMinScore");
    expect(result.afterClearSetting).toEqual({ source: "default" });
  });

  it("ignores rerankerMinScore in a project file in /api/settings", async () => {
    const result = await rerankerWebScenario(
      `
      const { initConfig } = await import(${JSON.stringify(configUrl)});
      initConfig(join(home, "project"));
      return (await (await send("/api/settings")).json()).settings;
    `,
      {
        globalConfig: "{}\n",
        projectConfig: JSON.stringify({ rerankerMinScore: 0.9 }),
      }
    );
    expect(result.rerankerMinScore).toEqual({ source: "default" });
  });
});

describe("reranker config validation", () => {
  it("lets an override decide for one read: false never reranks", () => {
    const config = {
      rerankerEnabled: true,
      rerankerApiUrl: "http://127.0.0.1:3008/v1",
      rerankerModel: "Qwen3-Reranker-0.6B",
    };
    expect(rerankSettingsFor(config, false)).toBeUndefined();
  });

  it("lets an override decide for one read: true reranks with a set server even when the switch is off", () => {
    const config = {
      rerankerEnabled: false,
      rerankerApiUrl: "http://127.0.0.1:3008/v1",
      rerankerModel: "Qwen3-Reranker-0.6B",
      rerankerTimeoutMs: 6000,
    };
    expect(rerankSettingsFor(config, true)).toMatchObject({
      apiUrl: "http://127.0.0.1:3008/v1",
      model: "Qwen3-Reranker-0.6B",
      timeoutMs: 6000,
    });
    // An incomplete server stays off, whatever the override says.
    const noModel = { rerankerEnabled: true, rerankerApiUrl: "http://127.0.0.1:3008/v1" };
    expect(rerankSettingsFor(noModel, true)).toBeUndefined();
  });

  it("keeps the general rule when no override is given", () => {
    const config = {
      rerankerEnabled: true,
      rerankerApiUrl: "http://127.0.0.1:3008/v1",
      rerankerModel: "Qwen3-Reranker-0.6B",
    };
    expect(rerankSettingsFor(config)).toMatchObject({ apiUrl: "http://127.0.0.1:3008/v1" });
    expect(rerankSettingsFor(config, undefined)).toMatchObject({
      apiUrl: "http://127.0.0.1:3008/v1",
    });
    expect(rerankSettingsFor({ ...config, rerankerEnabled: false })).toBeUndefined();
  });

  it("accepts a complete, valid reranker block", async () => {
    const result = await rerankerConfigScenario(
      {
        global: JSON.stringify({
          rerankerEnabled: true,
          rerankerApiUrl: "http://127.0.0.1:3008/v1",
          rerankerModel: "Qwen3-Reranker-0.6B",
          rerankerApiKey: "env://OMMS_RERANK_KEY",
          rerankerTimeoutMs: 6000,
        }),
      },
      `
      cfg.initConfig(project);
      return {
        enabled: cfg.CONFIG.rerankerEnabled,
        url: cfg.CONFIG.rerankerApiUrl,
        model: cfg.CONFIG.rerankerModel,
        key: cfg.CONFIG.rerankerApiKey,
        timeout: cfg.CONFIG.rerankerTimeoutMs,
        settings: rerankSettingsFrom(cfg.CONFIG)?.timeoutMs,
      };
    `
    );
    expect(result).toEqual({
      enabled: true,
      url: "http://127.0.0.1:3008/v1",
      model: "Qwen3-Reranker-0.6B",
      key: "env://OMMS_RERANK_KEY",
      timeout: 6000,
      settings: 6000,
    });
  });

  it("defaults to off with the documented timeout and treats an incomplete setup as off", async () => {
    const result = await rerankerConfigScenario(
      { global: "{}\n" },
      `
      cfg.initConfig(project);
      return {
        enabled: cfg.CONFIG.rerankerEnabled,
        url: cfg.CONFIG.rerankerApiUrl,
        model: cfg.CONFIG.rerankerModel,
        timeout: cfg.CONFIG.rerankerTimeoutMs,
        offWhenUnset: rerankSettingsFrom(cfg.CONFIG) ?? null,
      };
    `
    );
    expect(result).toEqual({
      enabled: false,
      url: undefined,
      model: undefined,
      timeout: 4000,
      offWhenUnset: null,
    });
    const incomplete = await rerankerConfigScenario(
      { global: JSON.stringify({ rerankerEnabled: true, rerankerModel: "m" }) },
      `
      cfg.initConfig(project);
      return { treatedAsOff: rerankSettingsFrom(cfg.CONFIG) ?? null };
    `
    );
    expect(incomplete.treatedAsOff).toBeNull();
  });

  it("refuses every invalid value, naming the setting and never the value", async () => {
    const result = await rerankerConfigScenario(
      { global: "{}\n" },
      `
      const invalid = [
        ["rerankerEnabled", "yes"], ["rerankerEnabled", 1], ["rerankerEnabled", null],
        ["rerankerApiUrl", "ftp://example.com"], ["rerankerApiUrl", "not a url"],
        ["rerankerApiUrl", ""], ["rerankerApiUrl", null], ["rerankerApiUrl", 42],
        ["rerankerModel", ""], ["rerankerModel", "  "], ["rerankerModel", 7], ["rerankerModel", null],
        ["rerankerApiKey", "sk-literal-key"], ["rerankerApiKey", 5],
        ["rerankerTimeoutMs", 499], ["rerankerTimeoutMs", 30001], ["rerankerTimeoutMs", 2000.5],
        ["rerankerTimeoutMs", null], ["rerankerTimeoutMs", "2000"],
        // The values below must never reach an error message.
        ["rerankerApiUrl", "SECRET-BAD-URL"], ["rerankerApiKey", "SECRET-BAD-KEY"],
      ];
      const rows = invalid.map(([key, value]) => {
        try { cfg.validateGlobalConfig({ [key]: value }); return { key, error: null }; }
        catch (error) { return { key, error: String(error) }; }
      });
      return { rows };
    `
    );
    for (const row of result.rows) {
      expect(row.error, `${row.key} must be rejected`).not.toBeNull();
      expect(row.error).toContain(row.key);
    }
    const leaked = result.rows.find((row: { error?: string }) => row.error?.includes("SECRET-BAD"));
    expect(leaked).toBeUndefined();
  });

  it("accepts the timeout boundaries and both URL schemes", async () => {
    const result = await rerankerConfigScenario(
      { global: "{}\n" },
      `
      const valid = [
        { rerankerTimeoutMs: 500 }, { rerankerTimeoutMs: 30000 }, { rerankerTimeoutMs: 2000 },
        { rerankerApiUrl: "http://127.0.0.1:3008/v1" },
        { rerankerApiUrl: "https://rerank.example.com/v1" },
        { rerankerApiKey: "file://~/.config/omms/rerank.key" },
      ];
      const errors = [];
      for (const value of valid) {
        try { cfg.validateGlobalConfig(value); } catch (error) { errors.push(String(error)); }
      }
      return { errors };
    `
    );
    expect(result.errors).toEqual([]);
  });

  it("ignores reranker settings in a project file; the global value stays in force", async () => {
    const result = await rerankerConfigScenario(
      {
        global: JSON.stringify({
          rerankerApiUrl: "http://127.0.0.1:3008/v1",
          rerankerModel: "global-model",
          rerankerTimeoutMs: 6000,
        }),
        project: JSON.stringify({
          rerankerApiUrl: "http://evil.example.com/v1",
          rerankerModel: "project-model",
          rerankerTimeoutMs: 30000,
          rerankerEnabled: true,
        }),
      },
      `
      cfg.initConfig(project);
      return {
        url: cfg.CONFIG.rerankerApiUrl,
        model: cfg.CONFIG.rerankerModel,
        timeout: cfg.CONFIG.rerankerTimeoutMs,
        enabled: cfg.CONFIG.rerankerEnabled,
      };
    `
    );
    expect(result).toEqual({
      url: "http://127.0.0.1:3008/v1",
      model: "global-model",
      timeout: 6000,
      // The project's rerankerEnabled: true is ignored too; only the global
      // file may switch the reranker on.
      enabled: false,
    });
  });

  it("validates rerankerMinScore in global config, leaves it unset by default, and ignores project overrides", async () => {
    const defaults = await rerankerConfigScenario(
      { global: "{}\n" },
      `
      cfg.initConfig(project);
      return {
        hasValue: cfg.CONFIG.rerankerMinScore !== undefined,
        minScore: cfg.CONFIG.rerankerMinScore ?? null,
      };
    `
    );
    expect(defaults).toEqual({ hasValue: false, minScore: null });

    const valid = await rerankerConfigScenario(
      { global: "{}\n" },
      `
      const accepted = [];
      for (const value of [0, 0.3, -2.5]) {
        cfg.validateGlobalConfig({ rerankerMinScore: value });
        accepted.push(value);
      }
      const rejected = [];
      for (const value of ["high", "SECRET-BAD-SCORE", Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, null, true, {}]) {
        try {
          cfg.validateGlobalConfig({ rerankerMinScore: value });
          rejected.push(null);
        } catch (error) {
          rejected.push(String(error));
        }
      }
      return { accepted, rejected };
    `
    );
    expect(valid.accepted).toEqual([0, 0.3, -2.5]);
    for (const message of valid.rejected) {
      expect(message).not.toBeNull();
      expect(message).toContain("rerankerMinScore");
      expect(message).not.toContain("high");
      expect(message).not.toContain("SECRET-BAD-SCORE");
      expect(message).not.toContain("NaN");
      expect(message).not.toContain("Infinity");
      expect(message).not.toContain("null");
    }

    const projectIgnored = await rerankerConfigScenario(
      {
        global: JSON.stringify({ rerankerMinScore: 0.25 }),
        project: JSON.stringify({ rerankerMinScore: 0.99 }),
      },
      `
      cfg.initConfig(project);
      return { minScore: cfg.CONFIG.rerankerMinScore ?? null };
    `
    );
    expect(projectIgnored.minScore).toBe(0.25);

    const projectOnlyIgnored = await rerankerConfigScenario(
      {
        global: "{}\n",
        project: JSON.stringify({ rerankerMinScore: 0.99 }),
      },
      `
      cfg.initConfig(project);
      return { minScore: cfg.CONFIG.rerankerMinScore ?? null };
    `
    );
    expect(projectOnlyIgnored.minScore).toBeNull();
  });

  it("maps rerankerMinScore to minScore in rerankSettingsFrom and omits it when unset", () => {
    const base = {
      rerankerEnabled: true,
      rerankerApiUrl: "http://127.0.0.1:3008/v1",
      rerankerModel: "Qwen3-Reranker-0.6B",
    };
    const unset = rerankSettingsFrom(base);
    expect(unset).toBeDefined();
    expect(unset!.minScore).toBeUndefined();
    expect("minScore" in unset!).toBe(false);

    expect(rerankSettingsFrom({ ...base, rerankerMinScore: 0 })?.minScore).toBe(0);
    expect(rerankSettingsFrom({ ...base, rerankerMinScore: 0.3 })?.minScore).toBe(0.3);
    expect(rerankSettingsFrom({ ...base, rerankerMinScore: -2.5 })?.minScore).toBe(-2.5);
  });
});
