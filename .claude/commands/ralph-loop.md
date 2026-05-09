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
10. **PR creation** (idempotent — runs every iteration after commit):
    - Check if a draft PR for this domain already exists on the current branch:
      `EXISTING=$(gh pr list --state open --head "$(git branch --show-current)" --json title -q ".[] | select(.title | contains(\"<domain>\")) | .number" | head -1)`
    - If `EXISTING` is empty AND `currentScore >= targetScore` for this domain (after this iteration's commit):
      - Run `gh pr create --draft --base main --head "$(git branch --show-current)" --title "ralph: <domain> overnight audit" --body "<body>"`
      - Use the PR body template from spec §7
    - If a PR already exists, just update its body via `gh pr edit <num> --body "<refreshed body>"` to reflect new metrics. Do not create a duplicate.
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
