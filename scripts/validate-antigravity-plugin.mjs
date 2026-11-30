// Checks the Antigravity plugin with `agy plugin validate --json`. `--strict`
// cannot pass in this repository: Antigravity always warns that the root
// AGENTS.md and the Claude Code hooks/hooks.json are never loaded. The check
// fails on any error, and on any warning for another file, as the Antigravity
// docs advise for multi-tool repositories. When agy is not installed, it falls
// back to structural JSON validation of `.antigravity-plugin/plugin.json` and
// `hooks.json`.
// Usage: node scripts/validate-antigravity-plugin.mjs [plugin folder]
// AGY_BIN names the agy executable when it is not on PATH.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const EXPECTED_WARNINGS = new Set(["AGENTS.md", "hooks/hooks.json"]);
const REQUIRED_MANIFEST_STRINGS = ["name", "version", "description"];
const REQUIRED_HOOK_EVENTS = ["SessionStart", "PreInvocation", "Stop"];

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readJsonFile(path, fileLabel, problems) {
  let raw;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    problems.push({ severity: "error", file: fileLabel, message: `Missing readable ${fileLabel}` });
    return null;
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
    return null;
  }
}

/**
 * Structural manifest fallback when `agy` is absent: validates required string
 * fields in `.antigravity-plugin/plugin.json` and command hooks in `hooks.json`.
 */
export function validateManifestFallback(folder) {
  const problems = [];
  const manifestFile = ".antigravity-plugin/plugin.json";
  const pluginJson = readJsonFile(join(folder, manifestFile), manifestFile, problems);
  let manifestName = null;
  if (pluginJson !== null) {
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
  if (hooksJson !== null) {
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
            if (
              !isPlainObject(handler) ||
              handler.type !== "command" ||
              typeof handler.command !== "string" ||
              !handler.command.includes("antigravity-hook")
            ) {
              problems.push({
                severity: "error",
                file: hooksFile,
                message: `Hook handler under "${event}" must run antigravity-hook as a command`,
              });
            }
          }
        }
      }
    }
  }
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
