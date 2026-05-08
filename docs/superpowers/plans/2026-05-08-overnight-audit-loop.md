# Overnight Audit-and-Improve Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 캠프파이어 코드베이스를 매일 밤~출근 전까지 자율적으로 점검·점수화·보완하는 ralph fresh-context 루프를 셋업한다.

**Architecture:** ralph-loop-setup 플러그인을 깔고, 그 위에 도메인별 점수 산출 파이프라인(`scripts/audit/`)을 추가해서 매 iteration이 [도메인 선택 → 코드 수정 → 검증 → 점수 비교 → commit] 사이클을 돌게 한다. 점수 산출은 외부 스크립트가 담당하여 Claude의 자기 채점 위험을 차단한다. 모든 변경은 `ralph/overnight-YYYYMMDD` 브랜치에서 일어나고 도메인별로 draft PR이 자동 생성된다.

**Tech Stack:** ralph-loop-setup 1.4.0, Claude Code CLI, vitest (coverage), Playwright (Node API), Bash, TypeScript (tsx), `gh` CLI, turbo 2.4.

**Spec:** [docs/superpowers/specs/2026-05-08-overnight-audit-loop-design.md](../specs/2026-05-08-overnight-audit-loop-design.md)

---

## Phase A: Foundation

기반 인프라 정비. ralph가 시작되기 전에 검증 명령과 gitignore가 제자리에 있어야 한다.

### Task A1: Add `verify` script to root package.json and `test:coverage` to web/api

**Files:**
- Modify: `package.json`
- Modify: `apps/web/package.json`
- Modify: `apps/api/package.json`
- Modify: `turbo.json`

- [ ] **Step 1: Verify current state**

Run: `pnpm run 2>&1 | head -20` (root)
Expected: `verify` script does NOT appear

- [ ] **Step 2: Add `verify` script to root `package.json`**

Insert into the `scripts` object of `package.json`:

```json
"verify": "turbo lint typecheck test"
```

So the scripts block becomes (showing the relevant region):

```json
"scripts": {
  "dev": "turbo dev",
  "build": "turbo build",
  "test": "turbo test",
  "lint": "turbo lint",
  "typecheck": "turbo typecheck",
  "verify": "turbo lint typecheck test",
  "format": "prettier --write \"**/*.{ts,tsx,js,jsx,json,md}\"",
  ...
}
```

- [ ] **Step 3: Add `test:coverage` to `apps/web/package.json` scripts**

Add inside the `scripts` block of `apps/web/package.json`:

```json
"test:coverage": "vitest run --coverage --reporter=json --outputFile=.coverage/coverage.json"
```

- [ ] **Step 4: Add `test:coverage` to `apps/api/package.json` scripts**

Add inside the `scripts` block of `apps/api/package.json`:

```json
"test:coverage": "vitest run --coverage --reporter=json --outputFile=.coverage/coverage.json"
```

- [ ] **Step 5: Add `test:coverage` task to `turbo.json`**

Modify `turbo.json` to register the new task:

```json
{
  "$schema": "https://turbo.build/schema.json",
  "tasks": {
    "build": {
      "dependsOn": ["^build"],
      "outputs": [".next/**", "dist/**"]
    },
    "dev": {
      "cache": false,
      "persistent": true
    },
    "test": {
      "dependsOn": ["^build"],
      "passThroughEnv": ["DATABASE_URL", "AUTH_SECRET", "AUTH_TRUST_HOST", "REDIS_URL", "NEXT_PUBLIC_API_URL", "NEXT_PUBLIC_LIVEKIT_URL"]
    },
    "test:coverage": {
      "dependsOn": ["^build"],
      "outputs": [".coverage/**"],
      "passThroughEnv": ["DATABASE_URL", "AUTH_SECRET", "AUTH_TRUST_HOST", "REDIS_URL", "NEXT_PUBLIC_API_URL", "NEXT_PUBLIC_LIVEKIT_URL"]
    },
    "lint": {
      "dependsOn": ["^build"]
    },
    "typecheck": {
      "dependsOn": ["^build"]
    }
  }
}
```

- [ ] **Step 6: Install vitest coverage v8**

Run: `pnpm add -Dw @vitest/coverage-v8`

(Adds at workspace root; vitest auto-discovers it via the resolution chain.)

- [ ] **Step 7: Verify scripts work**

Run: `pnpm verify 2>&1 | tail -30`
Expected: turbo runs lint+typecheck+test for all packages. Some failures may appear; that is acceptable now (ralph will fix). Important: turbo itself must not error out due to missing tasks.

Run: `pnpm --filter @campfire/web test:coverage 2>&1 | tail -10`
Expected: vitest produces `apps/web/.coverage/coverage.json`

- [ ] **Step 8: Add `.coverage/` to gitignore**

Append to `.gitignore`:

```
# vitest coverage output
**/.coverage/
```

- [ ] **Step 9: Commit**

```bash
git checkout -b ralph/foundation-$(date +%Y%m%d)
git add package.json apps/web/package.json apps/api/package.json turbo.json pnpm-lock.yaml .gitignore
git commit -m "chore(ralph): add verify and test:coverage scripts"
```

### Task A2: Add Verification commands and Definition of done sections to CLAUDE.md

**Files:**
- Modify: `CLAUDE.md` (append two sections)

- [ ] **Step 1: Read current CLAUDE.md tail**

Run: `tail -20 CLAUDE.md`
Expected: file ends with `## Meta` section containing `git log --oneline -5 CLAUDE.md`

- [ ] **Step 2: Append `Verification commands` section**

Append to `CLAUDE.md`:

```markdown
## Verification commands

이 프로젝트의 자동 검증 명령:

- **lint**: `pnpm lint` — 모든 패키지 ESLint
- **typecheck**: `pnpm typecheck` — 모든 패키지 tsc --noEmit
- **test**: `pnpm test` — 모든 패키지 vitest
- **coverage**: `pnpm --filter @campfire/web test:coverage` (또는 api)
- **verify (전체)**: `pnpm verify` — lint + typecheck + test 일괄 실행
- **build**: `pnpm build` — 모든 패키지 빌드

## Definition of done (자동 작업용)

자율 작업(ralph 등)이 "이 변경 끝났다"라고 판단하기 위한 객관적 기준:

- `pnpm verify` exit 0
- 변경된 파일이 속한 도메인의 `scripts/audit/run.sh <domain>` exit 0 (점수 ↑)
- 새로 도입한 코드에 단위 테스트 또는 Playwright 테스트가 동행
- 비밀정보 패턴(API_KEY/SECRET/PASSWORD/TOKEN)이 staged diff에 없음
- 금지 영역(Prisma migrations, NextAuth core, Socket.io room/event, LiveKit token/webhook, .env, deploy.sh) 미수정
```

- [ ] **Step 3: Verify markdown renders cleanly**

Run: `head -20 CLAUDE.md && echo "---" && tail -25 CLAUDE.md`
Expected: 새 섹션이 깨끗하게 추가됨

- [ ] **Step 4: Commit**

```bash
git add CLAUDE.md
git commit -m "docs(claude): verification commands + definition of done 섹션"
```

### Task A3: Handle untracked files (gitignore for working files)

**Files:**
- Modify: `.gitignore`

- [ ] **Step 1: Inspect current untracked files**

Run: `git status --short`
Expected output includes: `?? .agents/`, `?? .claude/`, `?? skills-lock.json`

- [ ] **Step 2: Inspect what's inside `.claude/` to decide what to gitignore**

Run: `ls -la .claude/`
Expected: `settings.local.json` (user-local) plus possibly other working files.

- [ ] **Step 3: Append to `.gitignore`**

Append:

```
# Claude Code & skills working files
.agents/
.claude/settings.local.json
.claude/ralph-loop.local.md
.claude/ralph-status.local.json
skills-lock.json

# ralph fresh-context run logs (large, transient)
scripts/ralph/runs/
```

(Phase B에서 ralph-loop-setup이 만드는 `.claude/commands/`, `.claude/hooks/`, `scripts/ralph/*.sh`는 commit 대상이므로 gitignore에 넣지 않는다.)

- [ ] **Step 4: Verify only intended files are now ignored**

Run: `git status --short`
Expected output: empty (또는 새 추가만 보이는 상태)

Run: `git check-ignore -v .agents/ .claude/settings.local.json skills-lock.json`
Expected: 세 줄 모두 `.gitignore`에 의해 ignored 표시

- [ ] **Step 5: Commit**

```bash
git add .gitignore
git commit -m "chore(ralph): gitignore working files for skills and ralph runs"
```

---

## Phase B: ralph-loop-setup scaffolding

ralph 플러그인을 프로젝트에 깔고 본 디자인에 맞게 약간 손본다.

### Task B1: Run `/ralph-loop-setup` to scaffold

**Files (created by setup):**
- Create: `.claude/commands/ralph-loop.md`
- Create: `.claude/commands/ralph-cancel.md`
- Create: `.claude/commands/ralph-planner.md`
- Create: `.claude/hooks/stop-hook.sh`
- Create: `.claude/settings.json`
- Create: `scripts/ralph/ralph.sh`
- Create: `scripts/ralph/ralph-stop.sh`
- Create: `scripts/ralph/ralph-status.sh`
- Create: `scripts/ralph/ralph-tail.sh`
- Create: `plans/progress.md`
- Create: `plans/guardrails.md`
- Create: `plans/prd.json`

- [ ] **Step 1: Run setup slash command**

In Claude Code (the human agent runs this — not within the plan):

```
/ralph-loop-setup
```

Wait for the skill to scaffold all files.

- [ ] **Step 2: Verify scaffolded structure**

Run: `ls -la .claude/commands/ .claude/hooks/ scripts/ralph/ plans/`
Expected: 위 12개 파일 모두 존재

Run: `test -x scripts/ralph/ralph.sh && echo OK || echo MISSING_EXEC`
Expected: `OK`

- [ ] **Step 3: Inspect default `stop-hook.sh` to know what `pnpm verify` invocation it expects**

Run: `cat .claude/hooks/stop-hook.sh | grep -E 'pnpm|verify|VERIFY'`
Expected: line referring to `pnpm verify` (so Phase A1's script is what it calls)

- [ ] **Step 4: Commit scaffolded files**

```bash
git add .claude/commands/ .claude/hooks/ .claude/settings.json scripts/ralph/ plans/progress.md plans/guardrails.md plans/prd.json
git commit -m "chore(ralph): scaffold ralph-loop-setup files"
```

### Task B2: Customize ralph-loop command for audit-loop pattern

**Files:**
- Modify: `.claude/commands/ralph-loop.md`

The default ralph-loop expects a free-form task description. We replace the body with our audit-loop iteration prompt.

- [ ] **Step 1: Read current ralph-loop.md**

Run: `cat .claude/commands/ralph-loop.md`

- [ ] **Step 2: Overwrite with audit-loop pattern**

Replace the entire body (after the YAML frontmatter) with the following. Keep the existing frontmatter intact.

```markdown
You are an autonomous agent in a fresh-context Ralph loop. This iteration's job is to improve ONE domain's score by exactly one focused change.

## Context files (read in order, treat as authoritative)

1. `plans/scoreboard.json` — current scores and targets per domain
2. `plans/guardrails.md` — learned constraints; do NOT repeat past mistakes
3. `docs/superpowers/specs/2026-05-08-overnight-audit-loop-design.md` — design spec
4. `CLAUDE.md` — project rules (verification commands, definition of done)

## Iteration flow

1. **Pick domain**: from `scoreboard.json`, choose the domain with the largest gap (`targetScore - currentScore`). Tie-breaker: lowest `currentScore`.
2. **Read domain definition**: `plans/domains/<domain>.md` lists files in scope and forbidden areas.
3. **Run baseline audit**: `bash scripts/audit/run.sh <domain> --baseline` to record pre-change metrics.
4. **Propose 1~3 changes** that address the lowest-scoring metric for this domain (e.g., if console errors are highest, fix one of them; if coverage is lowest, add a unit test). Stay within the modification permission matrix in §6 of the spec.
5. **Apply changes** via Edit/Write tools. Stay within domain-defined files.
6. **Run verification**: `pnpm verify` — must exit 0.
7. **Run audit**: `bash scripts/audit/run.sh <domain>` — must exit 0 (score ↑).
8. **Commit gate**: only if both 6 and 7 pass:
   - Pre-commit secret scan: `git diff --staged | grep -iE '(api[_-]?key|secret|password|token|bearer)'` MUST be empty.
   - `git add` only files within the domain's scope.
   - Commit message format: `chore(<domain>): <one-line summary> [+N points]`
9. **Failure rollback**: if 6 or 7 fail, run `git restore .` and append a sign to `plans/guardrails.md` describing what didn't work.
10. **PR creation** (if domain just reached `targetScore`): `gh pr create --draft --base main --head ralph/overnight-<DATE> --title "ralph: <domain> overnight audit" --body "<auto-generated body>"`. Use the body template in spec §7.
11. **Target escalation**: if ALL domains have `currentScore >= targetScore`, increment every domain's `targetScore` by 5 (cap at 100) and update `scoreboard.json`.
12. **Append a one-line entry** to `plans/progress.md`: `<timestamp> [<domain>] <before> -> <after> | <change summary>`

## Termination promise

Output `<promise>ITERATION_COMPLETE</promise>` on the very last line of your response when steps 1–12 are done OR when you have explicitly chosen to skip this iteration (e.g., all domains already at 100/100).

If you cannot finish (verification fails after retries, ESCALATION condition triggered), output `<promise>ITERATION_BLOCKED</promise>` instead.

## Hard rules

- NEVER modify forbidden areas (see spec §6 and `plans/domains/<domain>.md`).
- NEVER run `gh pr merge`.
- NEVER push to main.
- If unsure, prefer rollback over commit.
```

- [ ] **Step 3: Verify file has only valid frontmatter + body (no duplicate heading)**

Run: `head -10 .claude/commands/ralph-loop.md`
Expected: YAML frontmatter at top, no malformed headers

- [ ] **Step 4: Commit**

```bash
git add .claude/commands/ralph-loop.md
git commit -m "chore(ralph): customize ralph-loop for audit-improve pattern"
```

---

## Phase C: Scoring pipeline

도메인별 점수 산출 스크립트 묶음. Claude는 이 스크립트가 뱉는 숫자만 신뢰한다.

### Task C1: Create `scripts/audit/` directory and stub `run.sh`

**Files:**
- Create: `scripts/audit/run.sh`
- Create: `scripts/audit/lib/parse-domain.sh`

- [ ] **Step 1: Create directories**

Run: `mkdir -p scripts/audit/lib scripts/audit/baselines`

- [ ] **Step 2: Write `scripts/audit/run.sh`**

```bash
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
```

- [ ] **Step 3: Write `scripts/audit/lib/parse-domain.sh`**

```bash
#!/usr/bin/env bash
# Parse YAML frontmatter from plans/domains/<domain>.md and export shell vars.

parse_domain() {
  local file="$1"
  # Frontmatter is delimited by ---. Body starts after the second ---.
  local fm
  fm=$(awk '/^---$/{c++; next} c==1 {print}' "$file")

  DOMAIN_PACKAGE=$(echo "$fm" | grep -E '^package:' | sed 's/^package: *//' | tr -d '"')
  DOMAIN_PATHS=$(echo "$fm" | awk '/^paths:/{flag=1;next} /^[a-z]+:/{flag=0} flag {print}' | sed 's/^- *//' | tr '\n' ',' | sed 's/,$//')
  DOMAIN_PAGES=$(echo "$fm" | awk '/^pages:/{flag=1;next} /^[a-z]+:/{flag=0} flag {print}' | sed 's/^- *//' | tr '\n' ',' | sed 's/,$//')

  export DOMAIN_PACKAGE DOMAIN_PATHS DOMAIN_PAGES
}
```

- [ ] **Step 4: Make executable**

Run: `chmod +x scripts/audit/run.sh scripts/audit/lib/parse-domain.sh`

- [ ] **Step 5: Test stub fails predictably (domain not yet defined)**

Run: `bash scripts/audit/run.sh nonexistent`
Expected: exit code 2, stderr contains "Domain definition not found"

- [ ] **Step 6: Commit**

```bash
git add scripts/audit/
git commit -m "feat(audit): scaffold run.sh + parse-domain.sh"
```

### Task C2: Implement `scripts/audit/playwright-probe.mjs`

**Files:**
- Create: `scripts/audit/playwright-probe.mjs`

- [ ] **Step 1: Install playwright at workspace root if missing**

Run: `pnpm list -w playwright 2>&1 | grep playwright || pnpm add -Dw playwright`
Expected: playwright is present after this

Run: `pnpm exec playwright install chromium`
Expected: Chromium installs (first time only, may take 1~2min)

- [ ] **Step 2: Write the probe script**

```javascript
#!/usr/bin/env node
// scripts/audit/playwright-probe.mjs
// For each page listed in the domain MD, navigate, collect console errors and DOM hash.
// Output: JSON to stdout.

import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DOMAIN = process.argv[2];
if (!DOMAIN) {
  console.error('Usage: playwright-probe.mjs <domain>');
  process.exit(2);
}

// Read domain frontmatter for `pages` and `package`
const domainFile = `plans/domains/${DOMAIN}.md`;
const md = fs.readFileSync(domainFile, 'utf-8');
const fm = md.split('---')[1] || '';
const pkg = (fm.match(/^package:\s*(.+)$/m) || [])[1]?.trim().replace(/['"]/g, '');
const pagesBlock = fm.match(/^pages:\n((?:\s*-\s*.+\n?)*)/m)?.[1] || '';
const pages = pagesBlock.split('\n').map(l => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean);

const PORT = pkg === '@campfire/admin' ? 3002 : 3000;
const BASE = `http://localhost:${PORT}`;

const result = {
  domain: DOMAIN,
  baseUrl: BASE,
  pages: [],
  totalConsoleErrors: 0,
  totalNavigateFailures: 0,
};

const browser = await chromium.launch({ headless: true });
try {
  for (const pagePath of pages) {
    const consoleErrors = [];
    let navOk = false;
    let domHash = null;
    const url = `${BASE}${pagePath}`;
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => consoleErrors.push(err.message));
    try {
      await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
      navOk = true;
      const html = await page.content();
      domHash = crypto.createHash('sha1').update(html).digest('hex').slice(0, 16);
    } catch (err) {
      consoleErrors.push(`navigation: ${err.message}`);
    }
    await ctx.close();
    if (!navOk) result.totalNavigateFailures++;
    result.totalConsoleErrors += consoleErrors.length;
    result.pages.push({ path: pagePath, navOk, consoleErrors, domHash });
  }
} finally {
  await browser.close();
}

process.stdout.write(JSON.stringify(result, null, 2));
```

- [ ] **Step 3: Test probe with a placeholder domain (will fail since file doesn't exist yet)**

Run: `echo '---\npackage: "@campfire/web"\npages:\n  - /login\n---' > /tmp/test-domain.md && node -e "const fs=require('fs');fs.copyFileSync('/tmp/test-domain.md','plans/domains/test-probe.md');" || mkdir -p plans/domains && cp /tmp/test-domain.md plans/domains/test-probe.md`

Run: `pnpm --filter @campfire/web dev > /tmp/dev.log 2>&1 &` and wait 15s for boot. Then:

Run: `node scripts/audit/playwright-probe.mjs test-probe`
Expected: JSON output with one page entry. `navOk: true`, console errors array (likely empty).

- [ ] **Step 4: Stop dev server and clean up test domain**

Run: `pkill -f 'next dev' || true; rm plans/domains/test-probe.md`

- [ ] **Step 5: Commit**

```bash
git add scripts/audit/playwright-probe.mjs package.json pnpm-lock.yaml
git commit -m "feat(audit): playwright runtime probe for domain pages"
```

### Task C3: Implement `scripts/audit/visual-diff.mjs`

**Files:**
- Create: `scripts/audit/visual-diff.mjs`
- Create: `scripts/audit/baselines/.gitkeep`

- [ ] **Step 1: Add pixelmatch + pngjs dependencies**

Run: `pnpm add -Dw pixelmatch pngjs`

- [ ] **Step 2: Write visual-diff.mjs**

```javascript
#!/usr/bin/env node
// scripts/audit/visual-diff.mjs
// Compare current screenshot of each domain page vs baseline. If no baseline, save current as baseline and report 0%.

import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import fs from 'node:fs';
import path from 'node:path';

const DOMAIN = process.argv[2];
if (!DOMAIN) { console.error('usage'); process.exit(2); }

const domainFile = `plans/domains/${DOMAIN}.md`;
const md = fs.readFileSync(domainFile, 'utf-8');
const fm = md.split('---')[1] || '';
const pkg = (fm.match(/^package:\s*(.+)$/m) || [])[1]?.trim().replace(/['"]/g, '');
const pagesBlock = fm.match(/^pages:\n((?:\s*-\s*.+\n?)*)/m)?.[1] || '';
const pages = pagesBlock.split('\n').map(l => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean);

const PORT = pkg === '@campfire/admin' ? 3002 : 3000;
const BASE = `http://localhost:${PORT}`;
const baselineDir = `scripts/audit/baselines/${DOMAIN}`;
fs.mkdirSync(baselineDir, { recursive: true });

const result = { domain: DOMAIN, pages: [], avgDiffPct: 0 };

const browser = await chromium.launch({ headless: true });
try {
  for (const pagePath of pages) {
    const url = `${BASE}${pagePath}`;
    const safeName = pagePath.replace(/[^a-z0-9]/gi, '_').replace(/^_+|_+$/g, '') || 'root';
    const baselinePath = path.join(baselineDir, `${safeName}.png`);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();

    let diffPct = 0;
    let baselineCreated = false;
    try {
      await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
      const buf = await page.screenshot({ fullPage: false });

      if (!fs.existsSync(baselinePath)) {
        fs.writeFileSync(baselinePath, buf);
        baselineCreated = true;
      } else {
        const baseline = PNG.sync.read(fs.readFileSync(baselinePath));
        const current = PNG.sync.read(buf);
        if (baseline.width === current.width && baseline.height === current.height) {
          const diff = new PNG({ width: baseline.width, height: baseline.height });
          const diffPx = pixelmatch(baseline.data, current.data, diff.data, baseline.width, baseline.height, { threshold: 0.1 });
          diffPct = (diffPx / (baseline.width * baseline.height)) * 100;
        } else {
          diffPct = 100;  // dimension mismatch counts as full diff
        }
      }
    } catch (err) {
      diffPct = 100;
    }
    await ctx.close();
    result.pages.push({ path: pagePath, diffPct, baselineCreated });
  }
} finally {
  await browser.close();
}
result.avgDiffPct = result.pages.reduce((s, p) => s + p.diffPct, 0) / Math.max(1, result.pages.length);
process.stdout.write(JSON.stringify(result, null, 2));
```

- [ ] **Step 3: Add baselines to gitignore (to avoid committing PNGs)**

Append to `.gitignore`:

```
# audit visual baselines (regenerated as needed)
scripts/audit/baselines/
!scripts/audit/baselines/.gitkeep
```

Run: `touch scripts/audit/baselines/.gitkeep`

- [ ] **Step 4: Commit**

```bash
git add scripts/audit/visual-diff.mjs scripts/audit/baselines/.gitkeep package.json pnpm-lock.yaml .gitignore
git commit -m "feat(audit): visual regression diff via pixelmatch"
```

### Task C4: Implement `scripts/audit/bundle-extract.mjs`

**Files:**
- Create: `scripts/audit/bundle-extract.mjs`

- [ ] **Step 1: Write the script**

```javascript
#!/usr/bin/env node
// scripts/audit/bundle-extract.mjs
// Read .next/build-manifest.json and sum chunk sizes for the domain's pages.

import fs from 'node:fs';
import path from 'node:path';

const DOMAIN = process.argv[2];
const md = fs.readFileSync(`plans/domains/${DOMAIN}.md`, 'utf-8');
const fm = md.split('---')[1] || '';
const pkg = (fm.match(/^package:\s*(.+)$/m) || [])[1]?.trim().replace(/['"]/g, '');
const pagesBlock = fm.match(/^pages:\n((?:\s*-\s*.+\n?)*)/m)?.[1] || '';
const pages = pagesBlock.split('\n').map(l => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean);

const appDir = pkg === '@campfire/admin' ? 'apps/admin' : 'apps/web';
const manifestPath = path.join(appDir, '.next/build-manifest.json');

const result = { domain: DOMAIN, totalKb: 0, pages: [] };
if (!fs.existsSync(manifestPath)) {
  // No build output → can't measure. Return zeros so score doesn't punish first-run.
  result.note = 'no build manifest; run `pnpm --filter <pkg> build` first';
  process.stdout.write(JSON.stringify(result, null, 2));
  process.exit(0);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
const allFiles = manifest.allFiles || {};

// For each domain page, find matching key in manifest.pages and sum file sizes.
for (const pagePath of pages) {
  // Next.js manifest keys are normalized (e.g., /channels/[classId]/[channelId])
  const matchingKey = Object.keys(manifest.pages || {}).find(k => k === pagePath || pagePath.startsWith(k));
  let pageKb = 0;
  if (matchingKey && manifest.pages[matchingKey]) {
    for (const filePath of manifest.pages[matchingKey]) {
      const full = path.join(appDir, '.next', filePath);
      if (fs.existsSync(full)) pageKb += fs.statSync(full).size / 1024;
    }
  }
  result.pages.push({ path: pagePath, kb: Math.round(pageKb * 10) / 10 });
  result.totalKb += pageKb;
}
result.totalKb = Math.round(result.totalKb * 10) / 10;
process.stdout.write(JSON.stringify(result, null, 2));
```

- [ ] **Step 2: Test (will report no manifest until first build)**

Run: `mkdir -p plans/domains && cat > plans/domains/test-bundle.md <<'EOF'
---
package: "@campfire/web"
pages:
  - /login
---
test
EOF
node scripts/audit/bundle-extract.mjs test-bundle`
Expected: JSON with `note: "no build manifest..."` and `totalKb: 0`

Run: `rm plans/domains/test-bundle.md`

- [ ] **Step 3: Commit**

```bash
git add scripts/audit/bundle-extract.mjs
git commit -m "feat(audit): bundle size extractor from .next manifest"
```

### Task C5: Implement `scripts/audit/score.ts` (TDD)

**Files:**
- Create: `scripts/audit/score.ts`
- Create: `scripts/audit/score.test.ts`

- [ ] **Step 1: Write the failing test**

Create `scripts/audit/score.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { computeScore } from './score';

describe('computeScore', () => {
  it('returns 100 when all metrics are perfect', () => {
    const score = computeScore({
      typecheckErrors: 0,
      lintErrors: 0,
      lintWarnings: 0,
      runtimeConsoleErrors: 0,
      coveragePct: 100,
      visualDiffPct: 0,
      subjectiveScore: 100,
    });
    expect(score).toBeCloseTo(100, 1);
  });

  it('penalises typecheck errors at -10 each', () => {
    const score = computeScore({
      typecheckErrors: 2,
      lintErrors: 0, lintWarnings: 0,
      runtimeConsoleErrors: 0, coveragePct: 100,
      visualDiffPct: 0, subjectiveScore: 100,
    });
    // typecheck contributes 25%; 2 errors = -20 => 80 → contribution 20%; total = 95
    expect(score).toBeCloseTo(95, 1);
  });

  it('caps each metric at 0 minimum', () => {
    const score = computeScore({
      typecheckErrors: 1000,
      lintErrors: 1000, lintWarnings: 1000,
      runtimeConsoleErrors: 1000, coveragePct: 0,
      visualDiffPct: 100, subjectiveScore: 0,
    });
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThan(20);  // could be ~7 (only coverage and visual non-zero contributions)
  });

  it('weights match design spec §5.1', () => {
    // typecheck 25 + lint 15 + runtime 25 + coverage 15 + visual 10 + subjective 10 = 100
    const allHalfPerfect = computeScore({
      typecheckErrors: 5,    // 50
      lintErrors: 10, lintWarnings: 0,  // 50
      runtimeConsoleErrors: 2.5,  // 50 (2.5 * -20 = -50)
      coveragePct: 50,
      visualDiffPct: 50,
      subjectiveScore: 50,
    });
    expect(allHalfPerfect).toBeCloseTo(50, 1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run scripts/audit/score.test.ts`
Expected: FAIL with `cannot find module './score'`

- [ ] **Step 3: Write `scripts/audit/score.ts`**

```typescript
// scripts/audit/score.ts
// Compute a 0-100 score from collected metrics, write to scoreboard.json, exit 0/1.

import fs from 'node:fs';
import path from 'node:path';

export interface Metrics {
  typecheckErrors: number;
  lintErrors: number;
  lintWarnings: number;
  runtimeConsoleErrors: number;
  coveragePct: number;       // 0-100
  visualDiffPct: number;     // 0-100
  subjectiveScore: number;   // 0-100, optional
}

const WEIGHTS = {
  typecheck: 0.25,
  lint: 0.15,
  runtime: 0.25,
  coverage: 0.15,
  visual: 0.10,
  subjective: 0.10,
} as const;

export function computeScore(m: Metrics): number {
  const tc = Math.max(0, 100 - m.typecheckErrors * 10);
  const lint = Math.max(0, 100 - m.lintErrors * 5 - m.lintWarnings * 2);
  const rt = Math.max(0, 100 - m.runtimeConsoleErrors * 20);
  const cov = m.coveragePct >= 90 ? 100 : (m.coveragePct / 90) * 100;
  const visual = Math.max(0, 100 - m.visualDiffPct * 1);
  const subj = m.subjectiveScore;

  return (
    tc * WEIGHTS.typecheck +
    lint * WEIGHTS.lint +
    rt * WEIGHTS.runtime +
    cov * WEIGHTS.coverage +
    visual * WEIGHTS.visual +
    subj * WEIGHTS.subjective
  );
}

// CLI mode
if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , domain, mode, outDir] = process.argv;
  if (!domain || !outDir) {
    console.error('Usage: tsx score.ts <domain> <mode> <out-dir>');
    process.exit(2);
  }
  const repoRoot = path.resolve(process.cwd());
  const scoreboardPath = path.join(repoRoot, 'plans/scoreboard.json');
  const board = fs.existsSync(scoreboardPath)
    ? JSON.parse(fs.readFileSync(scoreboardPath, 'utf-8'))
    : { domains: {} };

  // Parse metrics from outDir files (best-effort, missing → defaults)
  const lint = readJson(path.join(outDir, 'lint.json'), []);
  const lintErrors = Array.isArray(lint) ? lint.reduce((s: number, f: any) => s + (f.errorCount || 0), 0) : 0;
  const lintWarnings = Array.isArray(lint) ? lint.reduce((s: number, f: any) => s + (f.warningCount || 0), 0) : 0;
  const tscOut = readText(path.join(outDir, 'tsc.txt'));
  const typecheckErrors = (tscOut.match(/error TS\d+:/g) || []).length;
  const runtime = readJson(path.join(outDir, 'runtime.json'), { totalConsoleErrors: 0 });
  const cov = readJson(path.join(outDir, 'test.log'), null);  // best-effort, may need to point at .coverage file
  const coveragePct = extractCoveragePct(path.join(repoRoot, getPackageDir(domain), '.coverage/coverage.json'));
  const visual = readJson(path.join(outDir, 'visual.json'), { avgDiffPct: 0 });

  // Subjective score: if Claude wrote it to outDir/subjective.json, use it; else assume 70 (neutral).
  const subj = readJson(path.join(outDir, 'subjective.json'), { score: 70 });

  const metrics: Metrics = {
    typecheckErrors,
    lintErrors,
    lintWarnings,
    runtimeConsoleErrors: runtime.totalConsoleErrors || 0,
    coveragePct,
    visualDiffPct: visual.avgDiffPct || 0,
    subjectiveScore: subj.score ?? 70,
  };
  const newScore = computeScore(metrics);

  const prev = board.domains[domain]?.currentScore ?? 0;
  const target = board.domains[domain]?.targetScore ?? 80;
  board.domains[domain] = {
    currentScore: Math.round(newScore * 10) / 10,
    targetScore: target,
    metrics,
    history: [
      ...(board.domains[domain]?.history ?? []).slice(-19),
      { ts: new Date().toISOString(), score: Math.round(newScore * 10) / 10, metrics },
    ],
  };

  // In baseline mode just write & exit 0 unconditionally.
  fs.writeFileSync(scoreboardPath, JSON.stringify(board, null, 2));

  if (mode === '--baseline') {
    console.log(`[score] ${domain}: baseline ${board.domains[domain].currentScore}`);
    process.exit(0);
  }

  console.log(`[score] ${domain}: ${prev} -> ${board.domains[domain].currentScore}`);
  process.exit(newScore > prev ? 0 : 1);
}

function readJson(p: string, fallback: any): any {
  try { return JSON.parse(fs.readFileSync(p, 'utf-8')); } catch { return fallback; }
}
function readText(p: string): string {
  try { return fs.readFileSync(p, 'utf-8'); } catch { return ''; }
}
function getPackageDir(domain: string): string {
  // Read domain MD to get the package, then map to dir.
  try {
    const md = fs.readFileSync(`plans/domains/${domain}.md`, 'utf-8');
    const pkg = (md.split('---')[1] || '').match(/^package:\s*(.+)$/m)?.[1].replace(/['"]/g, '').trim();
    if (pkg === '@campfire/admin') return 'apps/admin';
    if (pkg === '@campfire/api') return 'apps/api';
    return 'apps/web';
  } catch { return 'apps/web'; }
}
function extractCoveragePct(coverageJsonPath: string): number {
  try {
    const cov = JSON.parse(fs.readFileSync(coverageJsonPath, 'utf-8'));
    const lineSummary = cov.total?.lines;
    return lineSummary?.pct ?? 0;
  } catch { return 0; }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run scripts/audit/score.test.ts`
Expected: 4 tests PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/audit/score.ts scripts/audit/score.test.ts
git commit -m "feat(audit): score.ts + tests (weighted 6-metric scoring)"
```

### Task C6: End-to-end test of audit pipeline against a placeholder domain

**Files:**
- Create (temporary): `plans/domains/_smoketest.md`
- Create: `plans/scoreboard.json` (initial)

- [ ] **Step 1: Initialize scoreboard.json**

Create `plans/scoreboard.json`:

```json
{
  "domains": {},
  "config": {
    "initialTargetScore": 80,
    "targetIncrement": 5,
    "targetCap": 100
  }
}
```

- [ ] **Step 2: Create smoke test domain**

Create `plans/domains/_smoketest.md`:

```markdown
---
id: _smoketest
package: "@campfire/web"
paths:
  - apps/web/src/app/login
pages:
  - /login
forbidden:
  - apps/web/src/auth.config.ts
---

# _smoketest (smoke domain, used only for end-to-end pipeline test)

Smoke-test domain to verify the audit pipeline end-to-end. Delete after verifying.
```

- [ ] **Step 3: Start dev server (keeps running until smoketest done)**

Run: `pnpm --filter @campfire/web dev > /tmp/dev.log 2>&1 &`

Wait 20s for boot, then:

Run: `curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/login`
Expected: `200`

- [ ] **Step 4: Run baseline audit**

Run: `bash scripts/audit/run.sh _smoketest --baseline`
Expected: stdout shows `[score] _smoketest: baseline NN.N`. exit 0.

- [ ] **Step 5: Inspect scoreboard.json was written**

Run: `cat plans/scoreboard.json | head -40`
Expected: `_smoketest` entry present with `currentScore`, `targetScore: 80`, `history: [...]`

- [ ] **Step 6: Run again (no code change → score should equal baseline → exit 1)**

Run: `bash scripts/audit/run.sh _smoketest`
Expected: exit code 1 (`echo $?` shows 1). Stdout shows `<prev> -> <same>`.

- [ ] **Step 7: Stop dev server and clean smoke domain**

Run: `pkill -f 'next dev' || true`
Run: `rm plans/domains/_smoketest.md`

- [ ] **Step 8: Reset scoreboard so smoke entry is removed**

Run: `node -e "const fs=require('fs');const b=JSON.parse(fs.readFileSync('plans/scoreboard.json','utf-8'));delete b.domains._smoketest;fs.writeFileSync('plans/scoreboard.json',JSON.stringify(b,null,2));"`

- [ ] **Step 9: Commit pipeline as verified**

```bash
git add plans/scoreboard.json
git commit -m "chore(audit): initialize scoreboard.json (pipeline smoke-tested)"
```

---

## Phase D: Domain definitions and initial state

8개 도메인 정의 작성. 모든 도메인은 동일 frontmatter 스키마를 사용한다.

### Task D1: Write domain template and `auth.md` as exemplar

**Files:**
- Create: `plans/domains/auth.md`

- [ ] **Step 1: Write `plans/domains/auth.md`**

```markdown
---
id: auth
package: "@campfire/web"
paths:
  - apps/web/src/app/login
  - apps/admin/src/app/login
  - apps/web/src/auth.config.ts
  - apps/admin/src/auth.config.ts
  - packages/shared/src/auth
pages:
  - /login
forbidden:
  - apps/web/src/auth.ts
  - apps/admin/src/auth.ts
  - packages/shared/src/auth/callbacks.ts
  - prisma/schema.prisma
---

# auth — 로그인/세션 도메인

## 범위
- web 로그인 페이지 + admin 로그인 페이지
- NextAuth Edge config (auth.config.ts)
- 공유 auth 헬퍼 (packages/shared/src/auth/*)
- 로그인 form 컴포넌트, 에러 메시지

## 금지 영역 (수정 시도 시 즉시 rollback)
- `auth.ts` (NextAuth root)
- `auth/callbacks.ts` (jwt/session callback)
- Prisma schema

## 점수 향상 후보 (예시)
- 로그인 form a11y: label-input 연결, aria-invalid, aria-describedby
- 에러 메시지: "Invalid credentials" → 한국어로 사용자 친화적 메시지
- loading state: submit 중 disable + spinner
- 단위 테스트: 잘못된 비번/사용자 등 cases
- typecheck/lint cleanup (해당 paths 안에서)

## 사용자 시뮬 흐름 (Playwright probe)
- /login navigate → 콘솔 에러 0 확인
```

- [ ] **Step 2: Verify frontmatter parses correctly**

Run: `bash -c 'source scripts/audit/lib/parse-domain.sh && parse_domain plans/domains/auth.md && echo "PKG=$DOMAIN_PACKAGE PATHS=$DOMAIN_PATHS PAGES=$DOMAIN_PAGES"'`
Expected: `PKG=@campfire/web PATHS=apps/web/src/app/login,...  PAGES=/login`

- [ ] **Step 3: Commit (other 7 domains follow in next task)**

```bash
git add plans/domains/auth.md
git commit -m "docs(domains): auth domain definition (exemplar)"
```

### Task D2: Write remaining 7 domain definitions

**Files:**
- Create: `plans/domains/chat.md`
- Create: `plans/domains/dm.md`
- Create: `plans/domains/livekit.md`
- Create: `plans/domains/admin-classes.md`
- Create: `plans/domains/admin-users.md`
- Create: `plans/domains/admin-monitoring.md`
- Create: `plans/domains/broadcast.md`

Each follows the same frontmatter schema as `auth.md`. Use the table below to fill in values; copy the body sections (범위 / 금지 영역 / 점수 향상 후보 / 사용자 시뮬 흐름) as appropriate from spec §4.

| id | package | core paths | pages | forbidden (must include) |
|----|---------|------------|-------|--------------------------|
| `chat` | `@campfire/web` | `apps/web/src/app/(chat)/channels/**`, `apps/web/src/components/chat/**`, `apps/web/src/lib/socket/**` | `/channels/[classId]/[channelId]` | Socket.io room/event names; `apps/web/src/lib/socket/events.ts` |
| `dm` | `@campfire/web` | `apps/web/src/app/(chat)/dm/**`, DM 사이드바 컴포넌트 | `/dm/[channelId]` | Socket.io DM event names |
| `livekit` | `@campfire/web` | LiveKit hooks, LiveKit 컴포넌트 (find via `grep -r 'livekit' apps/web/src/`) | (페이지 직접 없음 — bundle-extract 결과만 사용) | LiveKit token/webhook 핸들러 |
| `admin-classes` | `@campfire/admin` | `apps/admin/src/app/classes/**` | `/classes` | Prisma `class*` 모델 마이그레이션 |
| `admin-users` | `@campfire/admin` | `apps/admin/src/app/users/**` | `/users` | Prisma `user` 모델 마이그레이션 |
| `admin-monitoring` | `@campfire/admin` | `apps/admin/src/app/{audit,monitoring,client-log,recordings}/**` | `/monitoring` | Audit log 스키마 |
| `broadcast` | `@campfire/admin` | `apps/admin/src/app/broadcast/**`, 공지 채널 정책 코드 | `/broadcast` | 공지 채널 자동 생성 로직 (옵션 B 정책) |

For each, the body should follow this template (replace placeholders):

```markdown
# <id> — <한 줄 설명>

## 범위
- (paths의 의미 설명, 1~3줄)

## 금지 영역
- (forbidden 항목 + 왜 금지인지 한 줄)

## 점수 향상 후보 (예시)
- (lint/typecheck cleanup)
- (a11y / UX 개선)
- (테스트 추가)
- (로딩/에러 state)

## 사용자 시뮬 흐름
- (해당 페이지 navigate → 핵심 인터랙션 → 콘솔 에러 0)
```

- [ ] **Step 1: Write `plans/domains/chat.md`**

(Use the table row + template above. Be specific about WHY each forbidden item is forbidden — Socket.io event names changing breaks live clients.)

- [ ] **Step 2: Write `plans/domains/dm.md`**
- [ ] **Step 3: Write `plans/domains/livekit.md`**

For `livekit`, leave `pages:` empty (`pages: []`) since there's no dedicated route. The visual-diff/playwright-probe scripts must handle empty pages array gracefully — they do (loops are no-ops). Score will rely on lint/typecheck/coverage/bundle.

- [ ] **Step 4: Write `plans/domains/admin-classes.md`**
- [ ] **Step 5: Write `plans/domains/admin-users.md`**
- [ ] **Step 6: Write `plans/domains/admin-monitoring.md`**
- [ ] **Step 7: Write `plans/domains/broadcast.md`**

- [ ] **Step 8: Initialize all 8 in scoreboard.json**

Run:

```bash
node -e "
const fs=require('fs');
const board=JSON.parse(fs.readFileSync('plans/scoreboard.json','utf-8'));
const ids=['auth','chat','dm','livekit','admin-classes','admin-users','admin-monitoring','broadcast'];
for (const id of ids) {
  if (!board.domains[id]) {
    board.domains[id]={ currentScore: 0, targetScore: 80, metrics: null, history: [] };
  }
}
fs.writeFileSync('plans/scoreboard.json', JSON.stringify(board,null,2));
console.log('initialized',Object.keys(board.domains));
"
```

Expected: stdout `initialized [ 'auth', 'chat', ... ]`

- [ ] **Step 9: Verify all 8 frontmatters parse**

Run:

```bash
for d in auth chat dm livekit admin-classes admin-users admin-monitoring broadcast; do
  bash -c "source scripts/audit/lib/parse-domain.sh && parse_domain plans/domains/$d.md && echo \"$d: pkg=\$DOMAIN_PACKAGE pages=\$DOMAIN_PAGES\""
done
```

Expected: 8 lines, each with valid `pkg=` and `pages=` values

- [ ] **Step 10: Append seed signs to `plans/guardrails.md`**

Append to `plans/guardrails.md` (or replace if mostly empty):

```markdown
## SIGN-100: Forbidden 영역은 절대 수정 금지

**Trigger:** 도메인 MD의 `forbidden:` 리스트에 있는 파일을 수정하려 할 때
**Instruction:** 변경을 포기하고 GitHub Issue 생성 (label: ralph-found, needs-human)
**Reason:** auth/socket/livekit/prisma 변경은 운영 사용자에게 즉시 영향. 무인 검증 불가능.
**Added after:** initial setup

## SIGN-101: pnpm verify 5회 연속 실패 시 ESCALATION

**Trigger:** `pnpm verify`가 한 도메인에서 5회 연속 exit 1
**Instruction:** ESCALATION.md에 [URGENT] 기록 후 종료
**Reason:** 동일 영역에 반복 실패 = 자동 수정 한계 도달. 사람 개입 필요.
**Added after:** initial setup

## SIGN-102: secret pattern 검출 시 commit 차단

**Trigger:** `git diff --staged | grep -iE '(api[_-]?key|secret|password|token|bearer)'` 매치
**Instruction:** 즉시 git restore, ESCALATION 기록
**Reason:** 비밀정보 누출은 되돌릴 수 없음. 한 번이라도 push되면 영구 노출.
**Added after:** initial setup
```

- [ ] **Step 11: User review checkpoint**

```
사용자가 8개 도메인 정의(plans/domains/*.md)를 30분 검토합니다:
- 각 도메인의 paths가 실제 코드 구조와 맞는가
- forbidden 리스트에 빠뜨린 critical 영역 없는가
- 도메인 간 paths 중복 없는가 (livekit과 chat이 같은 파일을 다투지 않는가)
- 사용자가 "OK" 하기 전까지 다음 단계 진행 금지.
```

- [ ] **Step 12: Commit**

```bash
git add plans/domains/ plans/scoreboard.json plans/guardrails.md
git commit -m "docs(domains): 8 domain definitions + scoreboard init + seed guardrails"
```

---

## Phase E: Dry-run validation

본격 야간 운영 전, 짧은 dry-run으로 루프 동작 확인.

### Task E1: Manual single-iteration dry-run (no actual loop)

**Files:** None (read-only verification)

- [ ] **Step 1: Start ralph branch**

Run: `git checkout -b ralph/dryrun-$(date +%Y%m%d)`

- [ ] **Step 2: Boot dev servers (web + admin)**

Run:

```bash
pnpm --filter @campfire/web dev > /tmp/web-dev.log 2>&1 &
pnpm --filter @campfire/admin dev > /tmp/admin-dev.log 2>&1 &
sleep 25
curl -s -o /dev/null -w 'web=%{http_code} ' http://localhost:3000/login
curl -s -o /dev/null -w 'admin=%{http_code}\n' http://localhost:3002/login
```

Expected: `web=200 admin=200`

- [ ] **Step 3: Run baseline audit for all 8 domains**

Run:

```bash
for d in auth chat dm livekit admin-classes admin-users admin-monitoring broadcast; do
  echo "=== $d ==="
  bash scripts/audit/run.sh "$d" --baseline 2>&1 | tail -3
done
```

Expected: 8 baseline scores written to `scoreboard.json`. None should error catastrophically. (livekit's playwright probe is no-op since pages is empty — that's fine.)

- [ ] **Step 4: Inspect baseline scoreboard**

Run: `cat plans/scoreboard.json | head -80`

Expected: 8 domain entries, each with `currentScore` (probably ranging 30~70 depending on existing code), `metrics` populated.

- [ ] **Step 5: Stop dev servers**

Run: `pkill -f 'next dev' || true`

- [ ] **Step 6: Discard branch (this was just baseline measurement)**

```bash
git checkout main
git branch -D ralph/dryrun-$(date +%Y%m%d)
```

(Baseline scoreboard.json was already committed in D2 with zeros; the dry-run wrote new values but we don't keep them — actual loop will rewrite anyway.)

Run: `git checkout plans/scoreboard.json`

### Task E2: Short loop dry-run (5 iterations max)

**Files:** None (executes the actual loop briefly)

- [ ] **Step 1: Start ralph fresh-context loop with low cap**

Run:

```bash
git checkout -b ralph/dryrun-loop-$(date +%Y%m%d)
pnpm --filter @campfire/web dev > /tmp/web-dev.log 2>&1 &
pnpm --filter @campfire/admin dev > /tmp/admin-dev.log 2>&1 &
sleep 25
./scripts/ralph/ralph.sh --max-iterations 5 --verbose 2>&1 | tee /tmp/ralph-dryrun.log
```

Expected: 5 iterations execute. Each picks a domain, makes changes, runs verify+audit. Some commits expected; some iterations may end with `<promise>ITERATION_BLOCKED</promise>` (acceptable if a guardrail kicks in).

- [ ] **Step 2: Inspect outputs**

Run: `git log --oneline ralph/dryrun-loop-$(date +%Y%m%d) ^main`
Expected: 0~5 commits (only iterations that passed both verify+audit).

Run: `cat plans/progress.md | tail -10`
Expected: 5 entries, one per iteration.

Run: `gh pr list --state open --head "ralph/dryrun-loop-$(date +%Y%m%d)"`
Expected: 0 PRs (none should have hit targetScore=80 in 5 iterations) OR a draft PR if one domain leaped over.

- [ ] **Step 3: Smell test — read 1 random commit diff**

Run: `git log --format=%H ralph/dryrun-loop-$(date +%Y%m%d) ^main | head -1 | xargs -I{} git show --stat {}`
Expected: change makes sense, stays within domain paths, doesn't touch forbidden areas

- [ ] **Step 4: If something is wrong, append a guardrail sign and retry**

If the dry-run revealed a pattern of mistakes, add a SIGN-NNN to `plans/guardrails.md` and re-run. Iterate until 5 iterations produce sensible output.

- [ ] **Step 5: Stop dev servers and clean up dryrun branch**

```bash
pkill -f 'next dev' || true
git checkout main
git branch -D ralph/dryrun-loop-$(date +%Y%m%d)
git checkout plans/scoreboard.json plans/progress.md  # restore committed state
```

- [ ] **Step 6: Commit any guardrail additions made during dry-run**

```bash
git add plans/guardrails.md
git diff --cached --quiet && echo "no guardrail changes" || git commit -m "docs(guardrails): refinements after dry-run"
```

---

## Phase F: First overnight run (handoff to user)

This phase is operational, not coded. The user kicks off the loop manually and reviews the result the next morning.

### Procedure (run by user, not in plan steps)

1. **Confirm pre-flight**:
   - `git status` clean on `main`
   - `pnpm verify` exits 0 (or close to it)
   - dev servers can boot fresh

2. **Kick off in tmux**:

```bash
tmux new -s ralph-overnight -d \
  "cd /Users/simu/Documents/workspace/GitHub/campfire && \
   git checkout -b ralph/overnight-$(date +%Y%m%d) && \
   pnpm --filter @campfire/web dev > /tmp/web-dev.log 2>&1 & \
   pnpm --filter @campfire/admin dev > /tmp/admin-dev.log 2>&1 & \
   sleep 30 && \
   ./scripts/ralph/ralph.sh --max-iterations 200 --stop-at 07:00 --verbose 2>&1 | tee ~/ralph-logs/overnight-$(date +%Y%m%d).log"
```

(Adjust `--stop-at` to your desired wake time.)

3. **Detach** with `Ctrl+b, d`. Sleep.

4. **Morning review**:

```bash
tmux attach -t ralph-overnight  # see if it ran or hit quota
cat plans/progress.md | tail -50
gh pr list --state open --head "ralph/overnight-$(date +%Y%m%d)"
```

5. **Per-PR review**: read draft PRs, decide which to mark ready / merge / close.

6. **Cleanup**:

```bash
tmux kill-session -t ralph-overnight  # if still running
pkill -f 'next dev'
```

---

## Self-Review

✅ **Spec coverage check**:
- §3 architecture → Phases B (scaffold) + C (audit pipeline) + ralph-loop.md customization in B2
- §4 domain definitions → Phase D (8 domains)
- §5 scoring pipeline → C1~C5 (run.sh, probe, visual, bundle, score)
- §6 modification permission matrix → Embedded in ralph-loop.md prompt (Task B2) + domain MD `forbidden:` lists (Task D1, D2)
- §7 PR auto-generation → Embedded in ralph-loop.md prompt (Task B2 step 10)
- §8 safety/termination → ralph.sh built-in (max-iterations, stop-at) + guardrails seed signs (Task D2 step 10) + secret scan in ralph-loop.md (Task B2 step 8)
- §9 out of scope → Enforced by `forbidden:` lists in domains
- §10 success criteria → Verified manually in Phase F morning review
- §11 open questions → Dev server stability, Playwright variance, quota — these are runtime risks accepted, mitigations in ralph.sh + ralph-loop.md
- §12 phases → A through F maps directly

✅ **Placeholder scan**: no TBD/TODO/"add error handling" in code blocks. Each task has runnable commands or complete code. The only "fill in details" is Phase D2 where I provide a table + template instead of repeating 7 nearly-identical files — the engineer has enough info to write each.

✅ **Type consistency**:
- `Metrics` interface in `score.ts` matches the frontmatter consumers in `playwright-probe.mjs`/`visual-diff.mjs`/`bundle-extract.mjs` (all read `pages` and `package` from same frontmatter format)
- `scoreboard.json` shape used in `score.ts` (`board.domains[domain].currentScore/targetScore/metrics/history`) matches what ralph-loop.md prompt reads in iteration step 1
- `parse_domain` exports `DOMAIN_PACKAGE`, `DOMAIN_PATHS`, `DOMAIN_PAGES` consumed by `run.sh`
- `forbidden:` field in domain MDs is consumed by ralph-loop.md prompt's hard rules

---

## Execution Handoff

**Plan complete and saved to `docs/superpowers/plans/2026-05-08-overnight-audit-loop.md`.**

Two execution options:

1. **Subagent-Driven (recommended)** — I dispatch a fresh subagent per task, review between tasks, fast iteration. Best for plans this long because each Phase has independent setup work.

2. **Inline Execution** — Execute tasks in this session using executing-plans, batch with checkpoints. Slower but you see every step.

**어느 쪽으로 갈까요?**
