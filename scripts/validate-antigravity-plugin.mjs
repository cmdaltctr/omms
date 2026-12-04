// Checks the Antigravity plugin with `agy plugin validate --json`. `--strict`
// cannot pass in this repository: Antigravity always warns that the root
// AGENTS.md and the Claude Code hooks/hooks.json are never loaded. The check
// fails on any error, and on any warning for another file, as the Antigravity
// docs advise for multi-tool repositories. When agy is not installed, it falls
// back to structural JSON validation of `.antigravity-plugin/plugin.json`,
// `hooks.json`, and `mcp_config.json`.
// Usage: node scripts/validate-antigravity-plugin.mjs [plugin folder]
// AGY_BIN names the agy executable when it is not on PATH.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const EXPECTED_WARNINGS = new Set(["AGENTS.md", "hooks/hooks.json"]);
const REQUIRED_MANIFEST_STRINGS = ["name", "version", "description"];
const REQUIRED_HOOK_EVENTS = ["SessionStart", "PreInvocation", "Stop"];
const READ_FAILED = Symbol("read-failed");

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isAntigravityHookHandler(handler) {
  return (
    isPlainObject(handler) &&
    handler.type === "command" &&
    typeof handler.command === "string" &&
    handler.command.includes("antigravity-hook")
  );
}

function readJsonFile(path, fileLabel, problems) {
  let raw;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    problems.push({ severity: "error", file: fileLabel, message: `Missing readable ${fileLabel}` });
    return READ_FAILED;
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    problems.push({
      severity: "error",
      file: fileLabel,
      message: `Invalid JSON in ${fileLabel}: ${detail}`,
    });
    return READ_FAILED;
  }
}

function validatePreToolUseHooks(group, hooksFile, problems) {
  const matcherGroups = group.PreToolUse;
  if (!Array.isArray(matcherGroups) || matcherGroups.length === 0) {
    problems.push({
      severity: "error",
      file: hooksFile,
      message: 'Hook event "PreToolUse" must be a non-empty array of matcher groups',
    });
    return;
  }
  for (const entry of matcherGroups) {
    if (
      !isPlainObject(entry) ||
      typeof entry.matcher !== "string" ||
      entry.matcher.trim().length === 0 ||
      !Array.isArray(entry.hooks) ||
      entry.hooks.length === 0
    ) {
      problems.push({
        severity: "error",
        file: hooksFile,
        message: 'Each "PreToolUse" entry must define a non-empty matcher and hooks array',
      });
      continue;
    }
    for (const handler of entry.hooks) {
      if (!isAntigravityHookHandler(handler)) {
        problems.push({
          severity: "error",
          file: hooksFile,
          message: 'Hook handler under "PreToolUse" must run antigravity-hook as a command',
        });
      }
    }
  }
}

function validateMcpConfig(folder, problems) {
  const mcpFile = "mcp_config.json";
  const mcpJson = readJsonFile(join(folder, mcpFile), mcpFile, problems);
  if (mcpJson === READ_FAILED) return;
  if (!isPlainObject(mcpJson)) {
    problems.push({
      severity: "error",
      file: mcpFile,
      message: "mcp_config.json root must be a JSON object",
    });
    return;
  }
  if (!isPlainObject(mcpJson.mcpServers)) {
    problems.push({
      severity: "error",
      file: mcpFile,
      message: 'mcp_config.json must contain an "mcpServers" object',
    });
    return;
  }
  const tools = mcpJson.mcpServers.tools;
  if (!isPlainObject(tools)) {
    problems.push({
      severity: "error",
      file: mcpFile,
      message: 'mcpServers must define a "tools" server object',
    });
    return;
  }
  if (tools.command !== "node") {
    problems.push({
      severity: "error",
      file: mcpFile,
      message: 'mcpServers.tools.command must be "node"',
    });
  }
  if (!Array.isArray(tools.args) || !tools.args.includes("antigravity-mcp")) {
    problems.push({
      severity: "error",
      file: mcpFile,
      message: 'mcpServers.tools.args must be an array containing "antigravity-mcp"',
    });
  }
}

/**
 * Structural manifest fallback when `agy` is absent: validates required string
 * fields in `.antigravity-plugin/plugin.json`, command hooks in `hooks.json`,
 * and the `tools` MCP server in `mcp_config.json`.
 */
export function validateManifestFallback(folder) {
  const problems = [];
  const manifestFile = ".antigravity-plugin/plugin.json";
  const pluginJson = readJsonFile(join(folder, manifestFile), manifestFile, problems);
  let manifestName = null;
  if (pluginJson !== READ_FAILED) {
    if (!isPlainObject(pluginJson)) {
      problems.push({
        severity: "error",
        file: manifestFile,
        message: "Manifest root must be a JSON object",
      });
    } else {
      for (const field of REQUIRED_MANIFEST_STRINGS) {
        if (typeof pluginJson[field] !== "string" || pluginJson[field].trim().length === 0) {
          problems.push({
            severity: "error",
            file: manifestFile,
            message: `Missing or empty string field "${field}"`,
          });
        }
      }
      if (typeof pluginJson.name === "string" && pluginJson.name.trim().length > 0) {
        manifestName = pluginJson.name;
      }
    }
  }

  const hooksFile = "hooks.json";
  const hooksJson = readJsonFile(join(folder, hooksFile), hooksFile, problems);
  if (hooksJson !== READ_FAILED) {
    if (!isPlainObject(hooksJson)) {
      problems.push({
        severity: "error",
        file: hooksFile,
        message: "hooks.json root must be a JSON object",
      });
    } else {
      const group =
        manifestName && isPlainObject(hooksJson[manifestName])
          ? hooksJson[manifestName]
          : Object.values(hooksJson).find(isPlainObject);
      if (!isPlainObject(group)) {
        problems.push({
          severity: "error",
          file: hooksFile,
          message: "hooks.json must contain a plugin hook group object",
        });
      } else {
        for (const event of REQUIRED_HOOK_EVENTS) {
          const handlers = group[event];
          if (!Array.isArray(handlers) || handlers.length === 0) {
            problems.push({
              severity: "error",
              file: hooksFile,
              message: `Hook event "${event}" must be a non-empty array`,
            });
            continue;
          }
          for (const handler of handlers) {
            if (!isAntigravityHookHandler(handler)) {
              problems.push({
                severity: "error",
                file: hooksFile,
                message: `Hook handler under "${event}" must run antigravity-hook as a command`,
              });
            }
          }
        }
        validatePreToolUseHooks(group, hooksFile, problems);
      }
    }
  }

  validateMcpConfig(folder, problems);
  return problems;
}

/** The findings that fail the check; an empty list means the plugin is valid. */
export function pluginProblems(report) {
  const findings = Array.isArray(report?.findings) ? report.findings : [];
  return findings.filter(
    (finding) =>
      finding.severity === "error" ||
      (finding.severity === "warning" && !EXPECTED_WARNINGS.has(finding.file))
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const folder = process.argv[2] ?? ".";
  const agy = process.env.AGY_BIN || "agy";
  const result = spawnSync(agy, ["plugin", "validate", "--json", folder], { encoding: "utf8" });
  if (result.error?.code === "ENOENT") {
    const problems = validateManifestFallback(folder);
    if (problems.length > 0) {
      for (const finding of problems) {
        console.error(`${finding.severity}: ${finding.file}: ${finding.message}`);
      }
      process.exit(1);
    }
    console.log("Antigravity plugin structural check passed (agy is not installed).");
    process.exit(0);
  }
  let report;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    console.error(`agy plugin validate gave no JSON report (exit ${result.status}).`);
    console.error(result.stderr.trim());
    process.exit(1);
  }
  const problems = pluginProblems(report);
  for (const finding of problems) {
    console.error(`${finding.severity}: ${finding.file}: ${finding.message}`);
  }
  if (problems.length > 0 || report.manifest !== ".antigravity-plugin/plugin.json") {
    if (report.manifest !== ".antigravity-plugin/plugin.json") {
      console.error(`Unexpected manifest: ${report.manifest}`);
    }
    process.exit(1);
  }
  console.log(`Antigravity plugin check passed (${report.name}, manifest ${report.manifest}).`);
}
