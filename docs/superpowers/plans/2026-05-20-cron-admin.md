# Cron Admin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** apps/admin에 cron 관리/모니터링 페이지 추가. 기존 5개 scheduler를 공통 `registerCron()` helper로 마이그레이션해 통합 dashboard에서 enable/disable/manual trigger/history 조회 가능.

**Architecture:** Prisma `CronJob` + `CronJobRun` 모델 + `apps/api`의 cron-registry helper (node-cron wrap + DB log) + 4개 admin API + apps/admin `/cron-jobs` 페이지.

**Tech Stack:** Prisma 6, node-cron 3, cron-parser 4, Next.js 14 (admin), React.

**Spec:** [docs/superpowers/specs/2026-05-20-cron-admin.md](../specs/2026-05-20-cron-admin.md)

---

### Task 1: Prisma `CronJob` + `CronJobRun` model + migration

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<ts>_add_cron_jobs/migration.sql`

- [ ] **Step 1.1**: schema.prisma 끝에 `CronJob`, `CronJobRun` model + `CronJobRunStatus` enum 추가 (spec 데이터 모델 참조)
- [ ] **Step 1.2**: `pnpm prisma migrate dev --name add_cron_jobs --create-only`
- [ ] **Step 1.3**: 생성된 migration.sql 검토 (CREATE TABLE 2개 + index 2개 + FK 1개 + ENUM 1개)
- [ ] **Step 1.4**: `pnpm prisma generate` — client 갱신
- [ ] **Step 1.5**: `pnpm --filter @campfire/api typecheck && pnpm --filter @campfire/web typecheck` — 모두 통과
- [ ] **Step 1.6**: commit `feat(cron): add CronJob + CronJobRun models`

### Task 2: `registerCron()` 공통 helper

**Files:**
- Create: `apps/api/src/lib/cron-registry.ts`
- Create: `apps/api/src/lib/__tests__/cron-registry.test.ts`

- [ ] **Step 2.1**: `cron-registry.ts` 작성 — `registerCron(opts)` + `executeCron(name, fn, triggeredBy)` (spec 참조)
- [ ] **Step 2.2**: test 작성 — SUCCESS/FAILED/SKIPPED 케이스, durationMs 계산, resultJson truncate
- [ ] **Step 2.3**: `pnpm --filter @campfire/api test` 통과
- [ ] **Step 2.4**: commit `feat(cron): registerCron helper with run logging`

### Task 3: 기존 scheduler 5개 마이그레이션

각 scheduler를 registerCron으로 wrap. 행위 동일, init만 변경.

**Files:**
- Modify: `apps/api/src/scheduler/lounge-chat-cleanup.ts`
- Modify: `apps/api/src/scheduler/lounge-metrics-poll.ts`
- Modify: `apps/api/src/scheduler/camera-capture-trigger.ts`
- Modify: `apps/api/src/scheduler/capture-cleanup.ts`
- Modify: `apps/api/src/scheduler/auto-messages.ts` (동적 cron — 약간 복잡)

- [ ] **Step 3.1**: `lounge-chat-cleanup.ts` 마이그레이션
  - init 함수 안에서 `await registerCron({ name: 'lounge-chat-cleanup', expression, description, fn: runCleanup })`
  - 기존 `cron.schedule` 호출 제거
- [ ] **Step 3.2**: 동일 패턴 `lounge-metrics-poll`, `camera-capture-trigger`, `capture-cleanup`
- [ ] **Step 3.3**: `auto-messages` — DB row(name=`auto-message-${id}`)마다 registerCron 호출. AutoMessage 변경 시 unregister + re-register 처리 필요 (현재 syncJob 로직 확장).
  - **주의**: auto-messages는 ScheduledTask reference 보관해서 stop/restart하는 패턴. cron-registry에 ScheduledTask 반환 추가 또는 별도 unregister helper 필요.
- [ ] **Step 3.4**: server.ts에서 `await initXxxScheduler(io)` 패턴 유지 (init이 async가 됨)
- [ ] **Step 3.5**: `pnpm --filter @campfire/api typecheck && pnpm test` 통과
- [ ] **Step 3.6**: commit `refactor(cron): migrate existing schedulers to registerCron`

### Task 4: Admin API endpoints

apps/web 또는 apps/admin? 기존 admin API는 `apps/web/src/app/api/v1/admin/*`에 있음. 동일 위치.

**Files:**
- Create: `apps/web/src/app/api/v1/admin/cron-jobs/route.ts` (GET list)
- Create: `apps/web/src/app/api/v1/admin/cron-jobs/[name]/route.ts` (PATCH toggle)
- Create: `apps/web/src/app/api/v1/admin/cron-jobs/[name]/runs/route.ts` (GET history)
- Create: `apps/web/src/app/api/v1/admin/cron-jobs/[name]/trigger/route.ts` (POST manual trigger)

- [ ] **Step 4.1**: ADMIN auth check util — 기존 패턴 (`requireAdmin()` 등) 재사용 확인
- [ ] **Step 4.2**: `GET /api/v1/admin/cron-jobs` — Prisma findMany + 각 job의 마지막 run 1건 + cron-parser로 next run 계산
  - response: `{ data: [{ name, expression, description, enabled, timezone, nextRunAt, lastRun }] }`
- [ ] **Step 4.3**: `GET /api/v1/admin/cron-jobs/:name/runs?limit=50` — Prisma findMany orderBy startedAt desc
- [ ] **Step 4.4**: `PATCH /api/v1/admin/cron-jobs/:name` body `{ enabled: boolean }` — Prisma update
- [ ] **Step 4.5**: `POST /api/v1/admin/cron-jobs/:name/trigger` — 문제: apps/web에서 호출 → apps/api의 fn 실행 어떻게?
  - **방안 A**: apps/web → socket.io emit 'cron:trigger' → apps/api가 listen + executeCron 호출
  - **방안 B**: apps/web → apps/api에 HTTP POST `/internal/cron/trigger` (INTERNAL_SCHEDULER_TOKEN 보호)
  - **방안 C**: apps/web에서 직접 executeCron 호출 — fn 정의가 apps/api에 있어 불가능
  - **추천 B** — 기존 INTERNAL_SCHEDULER_TOKEN 패턴 재사용
- [ ] **Step 4.6**: apps/api에 `/internal/cron/trigger?name=xxx` HTTP endpoint 추가 (token auth)
- [ ] **Step 4.7**: vitest cover (auth fail, 404, success)
- [ ] **Step 4.8**: commit `feat(admin): cron-jobs API (list/runs/trigger/toggle)`

### Task 5: Admin UI

**Files:**
- Create: `apps/admin/src/app/cron-jobs/page.tsx`
- Create: `apps/admin/src/app/cron-jobs/[name]/page.tsx`
- Modify: `apps/admin/src/components/AdminSidebar.tsx` (navigation 추가)

- [ ] **Step 5.1**: AdminSidebar에 'Cron Jobs' 항목 추가
- [ ] **Step 5.2**: `/cron-jobs` 페이지 — DataTable로 list (spec 컬럼 참조)
  - polling 10s (refresh)
  - enabled toggle, 수동 실행 버튼
- [ ] **Step 5.3**: `/cron-jobs/[name]` 상세 페이지 — 메타 + run history 50건 table
- [ ] **Step 5.4**: 수동 trigger confirmation dialog (destructive cron name에 `cleanup`이 포함되면 confirm 띄움)
- [ ] **Step 5.5**: enable=false toggle 시 confirm + 상단에 amber warning banner ('이 cron이 중단되었습니다')
- [ ] **Step 5.6**: `pnpm --filter @campfire/admin typecheck && pnpm --filter @campfire/admin build` 통과
- [ ] **Step 5.7**: commit `feat(admin): cron-jobs UI (list/detail/trigger/toggle)`

### Task 6: 테스트 + 배포

- [ ] **Step 6.1**: dev 환경에서 수동 검증
  - 페이지 진입 → 5개 cron 모두 표시
  - 수동 trigger → run row 생성 + status=SUCCESS
  - toggle disable → 다음 cron tick에 SKIPPED row 생성 확인
- [ ] **Step 6.2**: 운영 배포 (deploy.sh)
- [ ] **Step 6.3**: 운영 페이지에서 동일 검증
- [ ] **Step 6.4**: 검증 결과 ESCALATION 또는 WORKLOG에 기록

---

## 결정 사항 (Task 시작 전 확정 필요)

위 spec의 5개 항목 답변 받기:
1. 수동 trigger 권한 세분화
2. enable/disable toggle confirmation
3. 수동 trigger 시 destructive cron confirmation
4. run history 보관 기간
5. 페이지 polling vs 수동 refresh

## 의존성

- Task 1 → Task 2 → Task 3 (순차)
- Task 4 (Task 2 완료 후 진행 가능, Task 3와 병렬 가능)
- Task 5 (Task 4 완료 후 진행)
- Task 6 (모두 완료 후)

## 위험

- Task 3 마이그레이션 — auto-messages가 복잡 (동적 cron, ScheduledTask reference 보관). 단계별 검증 필수.
- Task 4의 수동 trigger 경로 — apps/web → apps/api HTTP 호출 필요. INTERNAL_SCHEDULER_TOKEN 사용.
- 운영 배포 후 init 시점에 `prisma.cronJob.upsert` 5번 — DB 부하 미미하지만 첫 배포 직후 일시 spike.
