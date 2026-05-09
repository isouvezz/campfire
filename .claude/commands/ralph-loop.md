---
description: Start an autonomous Ralph loop for iterative development
allowed-tools: Bash, Read, Write, Edit, Glob, Grep, TaskCreate, TaskUpdate, TaskList
argument-hint: "<task>" | --next [--same-session] [--screenshots] [--branch NAME] [--max-iterations N] [--verbose] [--monitor] [--dry-run]
---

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
10. **Update consolidated PR** (idempotent — runs every iteration after a successful commit):
    GitHub allows only 1 open PR per (head→base) branch pair, so all 8 domains share a single consolidated PR.
    - Find the existing PR for this branch:
      ```
      PR_NUM=$(gh pr list --state open --head "$(git branch --show-current)" --base main --json number -q '.[0].number')
      ```
    - If `PR_NUM` is empty (very first overnight iteration ever): create the consolidated PR:
      ```
      gh pr create --draft --base main --head "$(git branch --show-current)" \
        --title "ralph: overnight audit (8 domains)" \
        --body "<initial-body see below>"
      ```
    - Otherwise (PR exists): build a fresh body and run `gh pr edit "$PR_NUM" --body "$BODY"`. NEVER call `gh pr create` again.
    - **Body template** (build fresh each iteration):
      ```markdown
      ## ralph overnight audit — 통합 PR

      운영 시간: <started_at> ~ now
      현재 iteration: <iteration> / <max_iterations>
      Status: <status from .claude/audit-loop.local.json>

      ## 도메인별 점수 (baseline → 현재 / target)

      | 도메인 | baseline | 현재 | target | Δ | commits (이 PR 내) |
      |--------|----------|------|--------|---|---------------------|
      | auth | 82 | <s> | <t> | +N.N | M |
      | chat | 82 | <s> | <t> | +N.N | M |
      | dm | 82 | <s> | <t> | +N.N | M |
      | livekit | 82 | <s> | <t> | +N.N | M |
      | admin-classes | 77 | <s> | <t> | +N.N | M |
      | admin-users | 77 | <s> | <t> | +N.N | M |
      | admin-monitoring | 77 | <s> | <t> | +N.N | M |
      | broadcast | 77 | <s> | <t> | +N.N | M |

      `commits (이 PR 내)` 컬럼: 해당 도메인 prefix(`chore(<domain>):` 또는 `chore(progress): log <domain>`) commit 개수. 산출:
      `git log main..HEAD --oneline | grep -cE "chore\\(<domain>\\)|chore\\(progress\\): log <domain>"`

      ## 도메인별 commit 목록 (cherry-pick용)

      <details><summary>auth (M commits)</summary>

      ```
      <git log main..HEAD --oneline | grep -E "chore\(auth\)|chore\(progress\): log auth" — list>
      ```
      </details>

      <details><summary>chat (M commits)</summary>...</details>
      ... (반복: 8 도메인)

      ## 검증
      - 모든 commit은 `pnpm verify` + `scripts/audit/run.sh <domain>` exit 0 통과 후 진입 (commit gate)
      - 금지 영역 0건 수정 (forbidden 매트릭스 in spec §6)
      - secret pattern commit 0건

      ## 부분 reject 방법

      특정 도메인의 변경만 거부하고 싶다면:
      1. `git checkout main && git pull`
      2. `git cherry-pick <원하는 commit SHA>` (도메인별 commit 목록에서 선별)
      3. push, merge

      🤖 ralph fresh-context overnight loop
      ```

    - Build the body using shell expansion of git log + jq on scoreboard.json. Compose a single string and pass via `gh pr edit "$PR_NUM" --body "$BODY"` (use `--body-file -` if body is large; redirect via process substitution or temp file).

    **Critical:** Never call `gh pr create` if a PR already exists for the branch. Always update the existing one.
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
