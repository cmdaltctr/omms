import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const cliUrl = pathToFileURL(join(import.meta.dir, "../src/cli/index.js")).href;
const rerankerCmdUrl = pathToFileURL(join(import.meta.dir, "../src/cli/reranker-command.js")).href;

interface CliScenarioOptions {
  globalConfig?: string;
  projectConfig?: string;
  fetchScript?: string;
  argv: string[];
  useTopLevelCli?: boolean;
}

function runCliScenario(options: CliScenarioOptions): {
  code: number;
  stdout: string;
  stderr: string;
  globalConfigText: string | null;
  configDirExists: boolean;
} {
  const home = mkdtempSync(join(tmpdir(), "omms-cli-reranker-home-"));
  const project = mkdtempSync(join(tmpdir(), "omms-cli-reranker-proj-"));
  const work = mkdtempSync(join(tmpdir(), "omms-cli-reranker-work-"));
  tempDirs.push(home, project, work);

  const globalPath = join(home, ".config", "omms", "omms.jsonc");
  if (options.globalConfig !== undefined) {
    mkdirSync(join(home, ".config", "omms"), { recursive: true });
    writeFileSync(globalPath, options.globalConfig);
  }
  if (options.projectConfig !== undefined) {
    mkdirSync(join(project, ".opencode"), { recursive: true });
    writeFileSync(join(project, ".opencode", "omms.jsonc"), options.projectConfig);
  }

  const script = `
const originalFetch = globalThis.fetch;
${options.fetchScript ?? ""}
const out = [];
const err = [];
let code;
${
  options.useTopLevelCli
    ? `
const origLog = console.log;
const origErr = console.error;
console.log = (...args) => out.push(args.map(String).join(" "));
console.error = (...args) => err.push(args.map(String).join(" "));
const { runCli } = await import(${JSON.stringify(cliUrl)});
code = await runCli(${JSON.stringify(options.argv)});
console.log = origLog;
console.error = origErr;
`
    : `
const { runRerankerCommand } = await import(${JSON.stringify(rerankerCmdUrl)});
code = await runRerankerCommand(${JSON.stringify(options.argv)}, {
  cwd: ${JSON.stringify(project)},
  stdout: (text) => out.push(text),
  stderr: (text) => err.push(text),
});
`
}
globalThis.fetch = originalFetch;
console.log("CLI_RESULT:" + JSON.stringify({ code, stdout: out.join("\\n"), stderr: err.join("\\n") }));
`;

  const scriptPath = join(work, "scenario.mjs");
  writeFileSync(scriptPath, script);
  const proc = Bun.spawnSync(["bun", "run", scriptPath], {
    cwd: project,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      OMMS_SKIP_LEGACY_MIGRATION: "1",
    },
  });
  const stdoutText = proc.stdout.toString();
  const stderrText = proc.stderr.toString();
  if (proc.exitCode !== 0) {
    throw new Error(`Scenario crashed (${proc.exitCode}): ${stdoutText}\n${stderrText}`);
  }
  const match = stdoutText.match(/CLI_RESULT:(.*)$/m);
  if (!match) {
    throw new Error(`No CLI_RESULT in output: ${stdoutText}\n${stderrText}`);
  }
  const parsed = JSON.parse(match[1]!) as { code: number; stdout: string; stderr: string };
  return {
    ...parsed,
    globalConfigText: existsSync(globalPath) ? readFileSync(globalPath, "utf8") : null,
    configDirExists: existsSync(join(home, ".config", "omms")),
  };
}

function separatedFetchScript(lowestMatch = 0.62, highestNonMatch = 0.18): string {
  return `
let callIndex = 0;
globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(String(init?.body));
  const matchScore = callIndex === 0 ? ${lowestMatch} : 0.85;
  const nearMissScore = callIndex === 1 ? ${highestNonMatch} : 0.1;
  callIndex++;
  return Response.json({
    results: body.documents.map((_, index) => ({
      index,
      relevance_score: index === 0 ? matchScore : index === 1 ? nearMissScore : 0.05,
    })),
  });
};
`;
}

describe("om-memory-system reranker suggest-cutoff", () => {
  it("shows help and is listed in top-level CLI usage without loading config", () => {
    const topHelp = runCliScenario({ argv: ["--help"], useTopLevelCli: true });
    expect(topHelp.code).toBe(0);
    expect(topHelp.stdout).toContain("reranker suggest-cutoff");

    const cmdHelp = runCliScenario({ argv: ["--help"] });
    expect(cmdHelp.code).toBe(0);
    expect(cmdHelp.stdout).toContain("suggest-cutoff");
    expect(cmdHelp.stdout).toContain("--save");
    expect(cmdHelp.configDirExists).toBe(false);
  });

  it("prints lowest match, highest non-match, and suggested value without saving when --save is omitted", () => {
    const seed =
      JSON.stringify({
        rerankerEnabled: true,
        rerankerApiUrl: "http://127.0.0.1:3008/v1",
        rerankerModel: "Qwen3-Reranker-0.6B",
      }) + "\n";

    const result = runCliScenario({
      globalConfig: seed,
      argv: ["suggest-cutoff"],
      fetchScript: separatedFetchScript(0.62, 0.18),
    });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("0.62");
    expect(result.stdout).toContain("0.18");
    expect(result.stdout).toContain("0.40");
    expect(result.globalConfigText).toBe(seed);
  });

  it("writes rerankerMinScore to global config when --save is passed and prints scores and saved value", () => {
    const seed =
      JSON.stringify({
        rerankerEnabled: true,
        rerankerApiUrl: "http://127.0.0.1:3008/v1",
        rerankerModel: "Qwen3-Reranker-0.6B",
      }) + "\n";

    const result = runCliScenario({
      globalConfig: seed,
      argv: ["suggest-cutoff", "--save"],
      fetchScript: separatedFetchScript(0.62, 0.18),
    });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("0.62");
    expect(result.stdout).toContain("0.18");
    expect(result.stdout).toContain("0.40");
    expect(result.stdout).toContain("rerankerMinScore");
    expect(result.globalConfigText).toContain('"rerankerMinScore": 0.4');
  });

  it("does not save when scores overlap even with --save, and says cutoff is best left empty", () => {
    const seed =
      JSON.stringify({
        rerankerEnabled: true,
        rerankerApiUrl: "http://127.0.0.1:3008/v1",
        rerankerModel: "Qwen3-Reranker-0.6B",
      }) + "\n";

    const result = runCliScenario({
      globalConfig: seed,
      argv: ["suggest-cutoff", "--save"],
      fetchScript: separatedFetchScript(0.3, 0.41),
    });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("0.3");
    expect(result.stdout).toContain("0.41");
    expect(result.stdout.toLowerCase()).toContain("best left empty");
    expect(result.globalConfigText).toBe(seed);
  });

  it("exits non-zero naming the missing global setting, even when set in project config", () => {
    const projectSet = runCliScenario({
      globalConfig: "{}\n",
      projectConfig: JSON.stringify({
        rerankerApiUrl: "http://127.0.0.1:3008/v1",
        rerankerModel: "Qwen3-Reranker-0.6B",
      }),
      argv: ["suggest-cutoff"],
    });
    expect(projectSet.code).toBe(1);
    const projectMsg = projectSet.stderr + "\n" + projectSet.stdout;
    expect(projectMsg).toContain("rerankerApiUrl");
    expect(projectMsg).toContain("rerankerModel");

    const missingModel = runCliScenario({
      globalConfig: JSON.stringify({ rerankerApiUrl: "http://127.0.0.1:3008/v1" }) + "\n",
      projectConfig: JSON.stringify({ rerankerModel: "project-model" }),
      argv: ["suggest-cutoff"],
    });
    expect(missingModel.code).toBe(1);
    const modelMsg = missingModel.stderr + "\n" + missingModel.stdout;
    expect(modelMsg).toContain("rerankerModel");
    expect(modelMsg).not.toContain("rerankerApiUrl");
  });

  it("works even when rerankerEnabled is false if global URL and model are saved", () => {
    const seed =
      JSON.stringify({
        rerankerEnabled: false,
        rerankerApiUrl: "http://127.0.0.1:3008/v1",
        rerankerModel: "Qwen3-Reranker-0.6B",
      }) + "\n";

    const result = runCliScenario({
      globalConfig: seed,
      argv: ["suggest-cutoff"],
      fetchScript: separatedFetchScript(0.62, 0.18),
    });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("0.40");
  });

  it("exits non-zero in plain words and writes nothing when the reranker server fails", () => {
    const seed =
      JSON.stringify({
        rerankerEnabled: true,
        rerankerApiUrl: "http://127.0.0.1:3008/v1",
        rerankerModel: "Qwen3-Reranker-0.6B",
      }) + "\n";

    const down = runCliScenario({
      globalConfig: seed,
      argv: ["suggest-cutoff", "--save"],
      fetchScript: `
globalThis.fetch = async () => {
  throw new TypeError("connect ECONNREFUSED 127.0.0.1:3008");
};
`,
    });
    expect(down.code).toBe(1);
    expect(down.stderr.toLowerCase()).toContain("could not reach the reranker server");
    expect(down.stderr).not.toContain("reranker_unreachable");
    expect(down.globalConfigText).toBe(seed);
  });

  it("rejects unknown subcommands and unknown options on stderr with exit 1", () => {
    const badSub = runCliScenario({ argv: ["unknown"] });
    expect(badSub.code).toBe(1);
    expect(badSub.stderr).toContain("Usage: om-memory-system reranker");

    const badFlag = runCliScenario({ argv: ["suggest-cutoff", "--bogus"] });
    expect(badFlag.code).toBe(1);
    expect(badFlag.stderr).toContain("--bogus");
  });

  it("refuses --save when the global config changes during calibration", () => {
    const seed =
      JSON.stringify({
        rerankerEnabled: true,
        rerankerApiUrl: "http://127.0.0.1:3008/v1",
        rerankerModel: "model-a",
      }) + "\n";

    const concurrentEdit =
      JSON.stringify({
        rerankerEnabled: true,
        rerankerApiUrl: "http://127.0.0.1:3008/v1",
        rerankerModel: "model-b",
      }) + "\n";

    const result = runCliScenario({
      globalConfig: seed,
      argv: ["suggest-cutoff", "--save"],
      fetchScript: `
import { writeFileSync } from "node:fs";
import { join } from "node:path";
let mutated = false;
globalThis.fetch = async (_url, init) => {
  if (!mutated) {
    mutated = true;
    writeFileSync(join(process.env.HOME, ".config", "omms", "omms.jsonc"), ${JSON.stringify(concurrentEdit)});
  }
  const body = JSON.parse(String(init?.body));
  return Response.json({
    results: body.documents.map((_, index) => ({
      index,
      relevance_score: index === 0 ? 0.62 : 0.18,
    })),
  });
};
`,
    });
    expect(result.code).toBe(1);
    expect(result.stderr.length).toBeGreaterThan(0);
    expect(result.globalConfigText).toBe(concurrentEdit);
    expect(result.globalConfigText).not.toContain("rerankerMinScore");
  });
});
