# Ralph Guardrails (Signs)

Learned constraints that prevent repeated failures. Each "sign" is a rule discovered through iteration failures. Add new signs as you encounter failure patterns.

> "Progress should persist. Failures should evaporate." - The Ralph philosophy

---

## Verification Signs

### SIGN-001: Verify Before Complete
**Trigger:** About to output completion promise
**Instruction:** ALWAYS run the verification command (`pnpm verify` or equivalent) and confirm it passes before outputting `<promise>COMPLETE</promise>`
**Reason:** Models tend to declare victory without proper verification

### SIGN-002: Check All Tasks Before Complete
**Trigger:** Completing a task in multi-task mode
**Instruction:** Re-read prd.json and count remaining `passes: false` tasks. Only output completion promise when ALL tasks pass, not just the current one.
**Reason:** Premature completion exits loop with work remaining

---

## Progress Signs

### SIGN-003: Document Learnings
**Trigger:** Completing any task
**Instruction:** Update progress.md with what was learned (patterns discovered, files modified, decisions made) before ending iteration
**Reason:** Future iterations need context to avoid re-discovering the same patterns

### SIGN-004: Small Focused Changes
**Trigger:** Making changes per iteration
**Instruction:** Keep changes small and focused. Commit incrementally when tests pass. Don't try to solve everything in one iteration.
**Reason:** Large changes are harder to debug when verification fails

---

## Task Management Signs

### SIGN-005: Use Skip for Manual Tasks
**Trigger:** Encountering a task that requires manual human intervention (creating accounts, API keys, dashboard configuration)
**Instruction:** Set `skip: true` and `skipReason` in prd.json for tasks that cannot be automated. The Ralph loop will ignore skipped tasks and can complete without them.
**Reason:** Allows loop to complete automatable work without blocking on manual steps

### SIGN-006: Reference GitHub Issues in Commits
**Trigger:** Committing changes for a prd.json task
**Instruction:** Include `Fixes #N` or `Closes #N` in commit message body (where N is the `github_issue` from prd.json). Format: `fix: description\n\nFixes #61`
**Reason:** Auto-closes GitHub issues when merged to main, maintains traceability

---

## Project-Specific Signs

Add signs below as you encounter project-specific failure patterns:

<!-- Example format:
### SIGN-XXX: [Descriptive Name]
**Trigger:** [When this sign applies]
**Instruction:** [What to do instead]
**Reason:** [Why this matters]
**Added after:** [Iteration N / date when learned]
-->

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
