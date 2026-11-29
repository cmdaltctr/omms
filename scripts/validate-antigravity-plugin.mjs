// Checks the Antigravity plugin with `agy plugin validate --json`. `--strict`
// cannot pass in this repository: Antigravity always warns that the root
// AGENTS.md and the Claude Code hooks/hooks.json are never loaded. The check
// fails on any error, and on any warning for another file, as the Antigravity
// docs advise for multi-tool repositories. It skips when agy is not installed.
// Usage: node scripts/validate-antigravity-plugin.mjs [plugin folder]
// AGY_BIN names the agy executable when it is not on PATH.
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const EXPECTED_WARNINGS = new Set(["AGENTS.md", "hooks/hooks.json"]);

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
    console.log("Antigravity plugin check skipped: agy is not installed.");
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
