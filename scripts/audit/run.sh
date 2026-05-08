#!/usr/bin/env bash
# scripts/audit/run.sh - run audit pipeline for a single domain
# Usage: scripts/audit/run.sh <domain> [--baseline]
# Exit codes: 0 = score improved (or first run), 1 = score stayed/decreased, 2 = error

set -euo pipefail

DOMAIN="${1:-}"
MODE="${2:-normal}"  # --baseline or normal

if [[ -z "$DOMAIN" ]]; then
  echo "Usage: $0 <domain> [--baseline]" >&2
  exit 2
fi

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$REPO_ROOT"

# 1. Load domain definition
DOMAIN_FILE="plans/domains/${DOMAIN}.md"
if [[ ! -f "$DOMAIN_FILE" ]]; then
  echo "Domain definition not found: $DOMAIN_FILE" >&2
  exit 2
fi

# Parse `package` and `paths` from domain MD frontmatter
source scripts/audit/lib/parse-domain.sh
parse_domain "$DOMAIN_FILE"  # exports DOMAIN_PACKAGE, DOMAIN_PATHS, DOMAIN_PAGES

OUT_DIR="/tmp/ralph-audit-${DOMAIN}"
mkdir -p "$OUT_DIR"

# 2. Lint (filtered to domain paths)
echo "[audit:$DOMAIN] running lint..." >&2
pnpm --filter "$DOMAIN_PACKAGE" lint --format=json > "$OUT_DIR/lint.json" 2>"$OUT_DIR/lint.err" || true

# 3. Typecheck (per-package, can't filter by path easily; counts errors in domain paths post-hoc)
echo "[audit:$DOMAIN] running typecheck..." >&2
pnpm --filter "$DOMAIN_PACKAGE" typecheck > "$OUT_DIR/tsc.txt" 2>&1 || true

# 4. Test coverage
echo "[audit:$DOMAIN] running tests..." >&2
pnpm --filter "$DOMAIN_PACKAGE" test:coverage > "$OUT_DIR/test.log" 2>&1 || true

# 5. Runtime probe (Playwright)
echo "[audit:$DOMAIN] running playwright probe..." >&2
node scripts/audit/playwright-probe.mjs "$DOMAIN" > "$OUT_DIR/runtime.json" 2>"$OUT_DIR/runtime.err" || true

# 6. Visual diff
echo "[audit:$DOMAIN] running visual diff..." >&2
node scripts/audit/visual-diff.mjs "$DOMAIN" > "$OUT_DIR/visual.json" 2>"$OUT_DIR/visual.err" || true

# 7. Bundle extract
echo "[audit:$DOMAIN] extracting bundle size..." >&2
node scripts/audit/bundle-extract.mjs "$DOMAIN" > "$OUT_DIR/bundle.json" 2>"$OUT_DIR/bundle.err" || true

# 8. Score computation
echo "[audit:$DOMAIN] computing score..." >&2
pnpm exec tsx scripts/audit/score.ts "$DOMAIN" "$MODE" "$OUT_DIR"
SCORE_EXIT=$?

exit $SCORE_EXIT
