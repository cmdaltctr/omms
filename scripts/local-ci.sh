#!/usr/bin/env bash

set -euo pipefail

bun run check
bun run build
# Skips when agy is not installed; GitHub runners have no agy.
node scripts/validate-antigravity-plugin.mjs
bash scripts/run-tests-isolated.sh
