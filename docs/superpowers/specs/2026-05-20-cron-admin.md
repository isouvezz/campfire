# Cron 관리/모니터링 어드민 페이지

## 배경

운영 cron이 5개로 늘었음 (auto-messages, lounge-chat-cleanup, lounge-metrics-poll, camera-capture-trigger, capture-cleanup) + 향후 추가 예정. 현재는 server 로그(`docker logs`)로만 동작 확인 가능 → 회귀 detect 어렵고, 실패 시 발견 지연 + 수동 개입 수단 없음.

운영자가 한눈에 보고 관리할 수 있는 어드민 UI 필요.

## 목표

- 등록된 모든 cron을 어드민 UI에서 한눈에 조회 (이름, 표현식, 다음 실행 시각, 마지막 실행 결과)
- 최근 실행 history 확인 (성공/실패, 소요 시간, 에러 메시지)
- 수동 trigger (장애 시 강제 재실행)
- enable/disable 토글 (배포·점검 시 일시 중단)
- 회귀 모니터링 (예: capture-cleanup이 매일 정상 실행되는지)

## 비목표 (out of scope)

- 분산 환경 (multi-node) cron lock — 단일 node 가정
- cron 표현식 수정 UI — 코드 변경으로 처리
- 신규 cron 등록 UI — 코드 변경으로 처리
- 외부 큐 시스템 (BullMQ 등)으로 마이그레이션

## 데이터 모델

### `CronJob` (메타)

```prisma
model CronJob {
  name        String   @id @db.VarChar(64)        // 'lounge-chat-cleanup' 등 (유일)
  expression  String   @db.VarChar(64)             // '0 18 * * *'
  description String?  @db.VarChar(255)            // '라운지 채팅 30일 보존'
  enabled     Boolean  @default(true)
  timezone    String   @default("Asia/Seoul") @db.VarChar(32)
  createdAt   DateTime @default(now()) @map("created_at")
  updatedAt   DateTime @updatedAt @map("updated_at")

  runs CronJobRun[]

  @@map("cron_jobs")
}

enum CronJobRunStatus {
  RUNNING
  SUCCESS
  FAILED
  SKIPPED  // enable=false라 trigger 시점에 skip
}

model CronJobRun {
  id           String           @id @default(uuid())
  jobName      String           @map("job_name") @db.VarChar(64)
  startedAt    DateTime         @map("started_at")
  endedAt      DateTime?        @map("ended_at")
  durationMs   Int?             @map("duration_ms")
  status       CronJobRunStatus @default(RUNNING)
  errorMessage String?          @map("error_message") @db.Text
  resultJson   String?          @map("result_json") @db.Text         // 작은 결과 (예: { deleted: 42 })
  triggeredBy  String           @default("CRON") @map("triggered_by") @db.VarChar(16)  // CRON | MANUAL
  createdAt    DateTime         @default(now()) @map("created_at")

  job CronJob @relation(fields: [jobName], references: [name], onDelete: Cascade)

  @@index([jobName, startedAt(sort: Desc)])
  @@index([startedAt])
  @@map("cron_job_runs")
}
```

## 공통 helper `registerCron()`

`apps/api/src/lib/cron-registry.ts` (신규)

```ts
import cron from 'node-cron';
import { prisma } from './prisma.js';
import { CronJobRunStatus } from '@prisma/client';

interface CronOptions {
  name: string;
  expression: string;
  description?: string;
  timezone?: string;
  /** 실행 본체. 결과를 returns하면 resultJson에 저장 (작은 객체만 권장) */
  fn: () => Promise<unknown> | unknown;
}

/**
 * cron 등록 통합 helper.
 * - mount 시 CronJob row upsert
 * - cron tick마다 enable 체크 → CronJobRun row 생성 → fn 실행 → row 마무리
 * - 수동 trigger도 같은 fn 호출 (triggeredBy=MANUAL)
 */
export async function registerCron(opts: CronOptions): Promise<void> {
  await prisma.cronJob.upsert({
    where: { name: opts.name },
    create: {
      name: opts.name,
      expression: opts.expression,
      description: opts.description ?? null,
      timezone: opts.timezone ?? 'Asia/Seoul',
    },
    update: {
      expression: opts.expression,
      description: opts.description ?? null,
      timezone: opts.timezone ?? 'Asia/Seoul',
    },
  });

  cron.schedule(opts.expression, () => {
    void executeCron(opts.name, opts.fn, 'CRON');
  }, { timezone: opts.timezone ?? 'Asia/Seoul' });
}

export async function executeCron(
  name: string, fn: () => Promise<unknown> | unknown, triggeredBy: 'CRON' | 'MANUAL',
): Promise<void> {
  const job = await prisma.cronJob.findUnique({ where: { name }, select: { enabled: true } });
  const startedAt = new Date();
  if (!job?.enabled) {
    await prisma.cronJobRun.create({
      data: { jobName: name, startedAt, endedAt: startedAt, durationMs: 0, status: CronJobRunStatus.SKIPPED, triggeredBy },
    });
    return;
  }
  const run = await prisma.cronJobRun.create({
    data: { jobName: name, startedAt, status: CronJobRunStatus.RUNNING, triggeredBy },
  });
  try {
    const result = await fn();
    const endedAt = new Date();
    await prisma.cronJobRun.update({
      where: { id: run.id },
      data: {
        endedAt, durationMs: endedAt.getTime() - startedAt.getTime(),
        status: CronJobRunStatus.SUCCESS,
        resultJson: result !== undefined ? JSON.stringify(result).slice(0, 1000) : null,
      },
    });
  } catch (err) {
    const endedAt = new Date();
    await prisma.cronJobRun.update({
      where: { id: run.id },
      data: {
        endedAt, durationMs: endedAt.getTime() - startedAt.getTime(),
        status: CronJobRunStatus.FAILED,
        errorMessage: String(err instanceof Error ? err.message : err).slice(0, 1000),
      },
    });
  }
}
```

## API (admin 권한)

| Endpoint | 동작 |
|---|---|
| `GET /api/v1/admin/cron-jobs` | 목록 — 각 job + 마지막 run 1건 + 다음 실행 시각 (cron-parser) |
| `GET /api/v1/admin/cron-jobs/:name/runs?limit=50` | 최근 history |
| `POST /api/v1/admin/cron-jobs/:name/trigger` | 수동 trigger — executeCron(triggeredBy=MANUAL) |
| `PATCH /api/v1/admin/cron-jobs/:name` `{ enabled: boolean }` | enable/disable 토글 |

모두 ADMIN 권한 필수 (NextAuth + globalRole === 'ADMIN').

## 어드민 UI

### `/cron-jobs` (목록)

| 컬럼 | 내용 |
|---|---|
| Name | 'camera-capture-trigger' |
| 설명 | '매 10분 카메라 캡쳐' |
| 표현식 | '0,10,20,30,40,50 8-19 * * *' (KST) |
| 다음 실행 | '오늘 16:20' (cron-parser 계산) |
| 마지막 실행 | '성공 5분 전 (123ms)' / '실패 30분 전' |
| 활성 | toggle |
| 액션 | [수동 실행] [history] |

### `/cron-jobs/:name` (상세)

- 위 메타 정보 + 최근 50개 run history table (시각, 결과, 시간, error)
- 수동 trigger 버튼

## 실행 history 보관

- 기본 무제한 (5 cron × 평균 100 run/day = 500 row/day = ~180k/year)
- 부담 작음. 별도 cleanup cron 우선 미적용
- 추후 필요 시 `cron-job-runs-cleanup` cron 추가 (90일 retention 등)

## 위험

- **기존 scheduler 5개 마이그레이션 회귀** — registerCron 적용 시 잘못 wrap하면 일부 cron 누락 / 중복 실행
- **enable=false 일시 중단의 의도치 않은 장기화** — admin이 disable 후 활성화 잊으면 cron 영구 정지. UI에 시각적 경고 필요
- **수동 trigger 권한 오용** — admin이 capture-cleanup 같은 destructive cron을 잘못 호출하면 데이터 삭제. 일부 cron은 confirm dialog 필요
- **multi-node일 때 enable 토글 즉시 반영 안 됨** — 현재 단일 node라 무관. 추후 다중 node 시 redis pub/sub 등 동기화 필요

## 결정 사항 (확정 필요)

1. **수동 trigger 권한 세분화** — 모든 ADMIN vs 특정 super admin만? (현재 globalRole 모델에 ADMIN만 있으니 모든 ADMIN으로 갈 듯)
2. **enable/disable confirmation** — 토글 시 confirm dialog 띄울지? (실수 방지)
3. **수동 trigger confirmation** — destructive cron(*-cleanup)에 confirm dialog 띄울지?
4. **run history 보관 기간** — 무제한 vs 90일?
5. **실시간 status 반영** — 페이지 polling (10s)? 또는 수동 refresh만?

## 작업 phase (plan은 별도 문서 참조)

- Phase 1: Prisma model + migration
- Phase 2: `registerCron()` 공통 helper
- Phase 3: 기존 5 scheduler 마이그레이션
- Phase 4: 4개 API endpoint
- Phase 5: Admin UI
- Phase 6: 테스트 + 배포

총 작업량 ~13-20h ≈ 2-3일.
