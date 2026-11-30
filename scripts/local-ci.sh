#!/usr/bin/env bash

set -euo pipefail

bun run check
bun run build
# Falls back to structural JSON manifest validation when agy is not installed.
node scripts/validate-antigravity-plugin.mjs
bash scripts/run-tests-isolated.sh
if command -v claude >/dev/null 2>&1; then
  bash scripts/test-claude-mod.sh
else
  echo "Claude Code module tests skipped: claude is not installed."
fi
