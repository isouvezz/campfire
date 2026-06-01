# 강의 명시적 개폐 + AI 요약 토글 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 모더레이터(강사·보조강사·매니저)가 강의를 명시적으로 열고/닫으며, 열 때 AI 요약(STT) on/off를 선택하고, 마지막 모더레이터 퇴장 시 자동으로 닫히게 한다. 녹화 수명주기를 강의 개폐에 연동하고 녹화 모니터링에서 AI on/off를 구분한다.

**Architecture:** 접근 A(가벼운 컬럼) — `Class`에 개폐 상태 컬럼, `Recording`에 AI 플래그. 강의 열기/닫기 REST 엔드포인트 + 멱등 `closeLecture`(LiveKit `deleteRoom`). 사이드바·SttBridge·녹화 게이팅이 새 상태를 읽는다. LiveKit webhook(`participant_left`)이 남은 모더레이터 0명이면 자동 닫힘.

**Tech Stack:** Next.js 14 App Router, Prisma(PostgreSQL), LiveKit server SDK(`RoomServiceClient`/`EgressClient`/webhook), Socket.io(무관), vitest + @testing-library + jsdom.

**⚠️ Review Gate (CONSTITUTION 1.2) — 오너 승인 후 적용:**
- Task 2: Prisma 마이그레이션 (Class/Recording 컬럼)
- Task 6: LiveKit webhook 수정 (자동 닫힘 + 녹화 게이팅 교체)

**Spec:** `docs/superpowers/specs/2026-06-01-lecture-open-close-design.md`

**검증:** 각 Task 끝에 `pnpm --filter @campfire/web typecheck` 또는 관련 패키지 vitest. 전체는 `pnpm verify`.

---

## File Structure

**신규**
- `apps/web/src/lib/lecture-lifecycle.ts` — `closeLecture(classId)` 멱등 닫기 루틴.
- `apps/web/src/app/api/v1/classes/[classId]/lecture/open/route.ts` — 강의 열기.
- `apps/web/src/app/api/v1/classes/[classId]/lecture/close/route.ts` — 강의 닫기.
- `packages/shared/src/__tests__/should-close-lecture.test.ts` — 단위 테스트.
- `apps/web/src/lib/__tests__/recording-filepath.test.ts` — 단위 테스트.

**수정**
- `packages/shared/src/role-presentation.ts` — `shouldCloseLecture` 추가.
- `prisma/schema.prisma` — Class 4컬럼 + Recording 1컬럼.
- `apps/web/src/lib/recording-egress.ts` — `buildRecordingFilepath` + aiEnabled 인계.
- `apps/web/src/app/api/v1/livekit/webhook/route.ts` — 자동 닫힘 + 녹화 게이팅 교체.
- `apps/web/src/app/api/livekit/token/route.ts` — 닫힘 접근 제어 + aiSummaryEnabled 응답.
- `apps/web/src/app/api/v1/classes/[classId]/lecture-status/route.ts` — open 상태 반환.
- `apps/web/src/features/video/hooks/useLectureStatus.ts` — `{ open, aiSummaryEnabled }`.
- `apps/web/src/components/layout/sidebars/LectureEntry.tsx` — 열림/닫힘 표시.
- `apps/web/src/features/video/components/LecturePrejoin.tsx` — 열기 모드 + AI 체크박스.
- `apps/web/src/features/video/components/VideoPanel.tsx` — 열기/대기 화면 분기.
- `apps/web/src/features/video/hooks/useLiveKit.ts` — connection에 aiSummaryEnabled.
- `apps/web/src/features/video/components/VideoRoom.tsx` — "강의 닫기" 버튼 + 종료 오버레이 + SttBridge AI 게이트.
- `apps/web/src/app/api/v1/classes/[classId]/recordings/route.ts` — aiSummaryEnabled select.
- `apps/web/src/features/recordings/_lib.ts` — RecordingListItem 필드.
- `apps/web/src/features/recordings/components/RecordingsView.tsx` — AI 컬럼.
- `apps/web/src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx` — RecordingScheduleSection 제거.
- `apps/api/src/server.ts` — `initRecordingScheduleStop` 등록 해제.

---

## Task 1: 공유 헬퍼 `shouldCloseLecture`

**Files:**
- Modify: `packages/shared/src/role-presentation.ts` (line 45-48 `isLectureModerator` 아래)
- Test: `packages/shared/src/__tests__/should-close-lecture.test.ts` (Create)

- [ ] **Step 1: 실패 테스트 작성**

Create `packages/shared/src/__tests__/should-close-lecture.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { shouldCloseLecture } from '../role-presentation';

describe('shouldCloseLecture', () => {
  it('참가자가 없으면 닫는다', () => {
    expect(shouldCloseLecture([])).toBe(true);
  });
  it('남은 참가자가 전부 비모더레이터면 닫는다', () => {
    expect(shouldCloseLecture(['STUDENT', 'MENTOR'])).toBe(true);
  });
  it('모더레이터가 한 명이라도 남으면 닫지 않는다', () => {
    expect(shouldCloseLecture(['STUDENT', 'INSTRUCTOR'])).toBe(false);
    expect(shouldCloseLecture(['MANAGER'])).toBe(false);
    expect(shouldCloseLecture(['ASSISTANT'])).toBe(false);
  });
  it('undefined/null 역할은 모더레이터 아님으로 본다', () => {
    expect(shouldCloseLecture([undefined, null, 'STUDENT'])).toBe(true);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/shared test -- should-close-lecture`
Expected: FAIL — `shouldCloseLecture is not a function`.

- [ ] **Step 3: 구현**

`packages/shared/src/role-presentation.ts`의 `isLectureModerator` 함수(line 45-48) 바로 아래에 추가:
```ts
/**
 * 강의 자동 닫힘 판정 — 남은 참가자 역할 목록에 모더레이터가 하나도 없으면 true.
 * LiveKit participant_left webhook에서 listParticipants → enrollment role 매핑 후 호출.
 */
export function shouldCloseLecture(remainingRoles: (string | undefined | null)[]): boolean {
  return !remainingRoles.some((r) => isLectureModerator(r));
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/shared test -- should-close-lecture`
Expected: PASS (4 tests).

- [ ] **Step 5: 커밋**

```bash
git add packages/shared/src/role-presentation.ts packages/shared/src/__tests__/should-close-lecture.test.ts
git commit -m "feat(shared): 강의 자동 닫힘 판정 shouldCloseLecture 추가"
```

---

## Task 2: Prisma 마이그레이션 (⚠️ Review Gate — 적용 전 오너 승인)

**Files:**
- Modify: `prisma/schema.prisma` (model Class line 152-193, model Recording line 283-310)
- Create: `prisma/migrations/<timestamp>_add_lecture_open_state/migration.sql`

> 워크트리엔 DB가 없어 `migrate dev` 불가. `prisma migrate diff`로 오프라인 SQL 생성([[reference_offline_prisma_migration]]). **SQL 적용은 오너 승인 후 운영에서.**

- [ ] **Step 1: 스키마 편집 — Class**

`prisma/schema.prisma` line 168 `recordingSchedule` 다음 줄에 추가:
```prisma
  lectureOpen                  Boolean  @default(false) @map("lecture_open")
  lectureAiEnabled             Boolean  @default(true)  @map("lecture_ai_enabled")
  lectureOpenedAt              DateTime? @map("lecture_opened_at")
  lectureOpenedById            String?  @map("lecture_opened_by_id")
```

- [ ] **Step 2: 스키마 편집 — Recording**

`prisma/schema.prisma` line 295 `triggeredBy` 다음 줄에 추가:
```prisma
  aiSummaryEnabled  Boolean          @default(true) @map("ai_summary_enabled")
```

- [ ] **Step 3: 마이그레이션 SQL 오프라인 생성**

Run:
```bash
mkdir -p prisma/migrations/20260601120000_add_lecture_open_state
pnpm prisma migrate diff \
  --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --script > prisma/migrations/20260601120000_add_lecture_open_state/migration.sql
```
Expected: 생성된 SQL이 `ALTER TABLE "classes" ADD COLUMN "lecture_open" ...` 4건 + `ALTER TABLE "recordings" ADD COLUMN "ai_summary_enabled" ...` 1건만 포함(다른 테이블 변경 없음). 파일 열어 확인.

- [ ] **Step 4: Prisma Client 재생성 + 타입 확인**

Run: `pnpm prisma generate && pnpm --filter @campfire/web typecheck`
Expected: PASS (새 필드가 타입에 반영).

- [ ] **Step 5: 커밋 (적용은 승인 후)**

```bash
git add prisma/schema.prisma prisma/migrations/20260601120000_add_lecture_open_state
git commit -m "feat(db): 강의 개폐 상태 + 녹화 AI 플래그 컬럼 (Review Gate)"
```

> **컨트롤러 주의:** 이 마이그레이션은 운영 적용 전 오너 승인 필요. 이후 Task들은 새 컬럼을 읽으므로, 로컬 검증은 `prisma generate`로 생성된 타입에 의존(런타임 DB 검증은 배포 단계).

---

## Task 3: 녹화 파일명 빌더 + egress aiEnabled 인계

**Files:**
- Modify: `apps/web/src/lib/recording-egress.ts` (buildFileOutputs line 18-37, startRoomRecordingIfNeeded line 49-117)
- Test: `apps/web/src/lib/__tests__/recording-filepath.test.ts` (Create)

- [ ] **Step 1: 실패 테스트 작성**

Create `apps/web/src/lib/__tests__/recording-filepath.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { buildRecordingFilepath } from '../recording-egress';

describe('buildRecordingFilepath', () => {
  it('AI 요약 ON이면 접미사 없음', () => {
    expect(buildRecordingFilepath('abc', true)).toBe('recordings/abc/{room_name}-{time}.mp4');
  });
  it('AI 요약 OFF면 -nonai 접미사', () => {
    expect(buildRecordingFilepath('abc', false)).toBe('recordings/abc/{room_name}-{time}-nonai.mp4');
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test -- recording-filepath`
Expected: FAIL — `buildRecordingFilepath is not a function`.

- [ ] **Step 3: 구현 — 파일명 빌더 + buildFileOutputs aiEnabled**

`apps/web/src/lib/recording-egress.ts`에서:

(a) `buildFileOutputs` 위에 export 함수 추가:
```ts
/** 녹화 mp4 파일 경로 템플릿. aiEnabled=false면 -nonai 접미사로 AI 요약 제외 표시. */
export function buildRecordingFilepath(classId: string, aiEnabled: boolean): string {
  const suffix = aiEnabled ? '' : '-nonai';
  return `recordings/${classId}/{room_name}-{time}${suffix}.mp4`;
}
```

(b) `buildFileOutputs` 시그니처에 aiEnabled 추가 + line 33 filepath 교체:
```ts
function buildFileOutputs(classId: string, aiEnabled: boolean): EncodedFileOutput[] {
  if (!env.oci.namespace || !env.oci.accessKey || !env.oci.secretKey) {
    return [];
  }
  const s3 = new S3Upload({
    accessKey: env.oci.accessKey,
    secret: env.oci.secretKey,
    region: env.oci.region,
    endpoint: `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`,
    bucket: env.oci.bucket,
    forcePathStyle: true,
  });
  return [
    new EncodedFileOutput({
      fileType: EncodedFileType.MP4,
      filepath: buildRecordingFilepath(classId, aiEnabled),
      output: { case: 's3', value: s3 },
    }),
  ];
}
```

- [ ] **Step 4: 구현 — startRoomRecordingIfNeeded aiEnabled 인계 + Recording 플래그**

`StartOptions`(line 42-47)에 필드 추가:
```ts
export interface StartOptions {
  /** Phase 2 retry: 이전 시도 횟수 (새 row의 retryCount에 +1되어 저장됨) */
  retryCount?: number;
  /** Phase 2 retry: 직전 실패한 Recording.id (새 row의 parentRecordingId에 저장) */
  parentRecordingId?: string;
  /** 강의 AI 요약 활성화 여부 — false면 파일명 -nonai + Recording.aiSummaryEnabled=false */
  aiEnabled?: boolean;
}
```
`startRoomRecordingIfNeeded` 내부에서:
- line 69 `const fileOutputs = buildFileOutputs(classId);` → `const aiEnabled = options.aiEnabled ?? true; const fileOutputs = buildFileOutputs(classId, aiEnabled);`
- line 90-103 `prisma.recording.upsert`의 `create` 블록에 `aiSummaryEnabled: aiEnabled,` 추가(retryCount 줄 옆).

- [ ] **Step 5: 통과 확인 + 타입체크**

Run: `pnpm --filter @campfire/web test -- recording-filepath && pnpm --filter @campfire/web typecheck`
Expected: PASS (2 tests), typecheck 0 error.

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/lib/recording-egress.ts apps/web/src/lib/__tests__/recording-filepath.test.ts
git commit -m "feat(web): 녹화 파일명 AI 요약 토글(-nonai) + egress aiEnabled 인계"
```

---

## Task 4: 멱등 닫기 루틴 `closeLecture`

**Files:**
- Create: `apps/web/src/lib/lecture-lifecycle.ts`

> LiveKit `deleteRoom`은 룸을 종료하며, 진행 중인 RoomComposite egress도 함께 종료시킨다(egress_ended webhook이 곧 도착해 Recording finalize). 따라서 닫기 루틴은 `deleteRoom` + 상태 갱신이면 충분.

- [ ] **Step 1: 구현**

Create `apps/web/src/lib/lecture-lifecycle.ts`:
```ts
import { RoomServiceClient } from 'livekit-server-sdk';
import { env } from '@/lib/env';
import { prisma } from '@/lib/prisma';

/**
 * 강의 닫기 — 멱등.
 * 1) 이미 닫혀 있으면 no-op (명시적 close와 last-leave 자동 close 경합 안전).
 * 2) LiveKit room 삭제 → 전원 연결 종료 + RoomComposite egress 자동 종료.
 * 3) Class.lectureOpen=false.
 *
 * roomName = `class-${classId}`.
 */
export async function closeLecture(classId: string): Promise<void> {
  const cls = await prisma.class.findUnique({
    where: { id: classId },
    select: { lectureOpen: true },
  });
  if (!cls?.lectureOpen) return; // 멱등

  try {
    const rs = new RoomServiceClient(
      env.livekit.host ?? 'http://livekit:7880',
      env.livekit.apiKey(),
      env.livekit.apiSecret(),
    );
    await rs.deleteRoom(`class-${classId}`);
  } catch (err) {
    // 룸이 이미 없으면(room not found) 무시 — 상태만 닫으면 됨.
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes('not found')) {
      console.error('[lecture-lifecycle] deleteRoom failed', { classId, err });
    }
  }

  await prisma.class.update({
    where: { id: classId },
    data: { lectureOpen: false, lectureOpenedAt: null, lectureOpenedById: null },
  });
}
```

- [ ] **Step 2: 타입체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS.

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/lib/lecture-lifecycle.ts
git commit -m "feat(web): 강의 멱등 닫기 루틴 closeLecture(deleteRoom+상태)"
```

---

## Task 5: 강의 열기/닫기 엔드포인트

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/lecture/open/route.ts`
- Create: `apps/web/src/app/api/v1/classes/[classId]/lecture/close/route.ts`

> 권한 패턴: enrollment 조회 → `isLectureModerator(enrollment.role)`. lecture-status route(읽기)의 auth/enrollment 패턴을 따른다.

- [ ] **Step 1: 열기 라우트 구현**

Create `apps/web/src/app/api/v1/classes/[classId]/lecture/open/route.ts`:
```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isLectureModerator } from '@campfire/shared';

/**
 * 강의 열기 — 모더레이터(강사·보조강사·매니저)만.
 * body { aiSummaryEnabled: boolean }. 이미 열려 있으면 멱등(상태 유지).
 */
export const POST = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { role: true },
  });
  if (!enrollment || !isLectureModerator(enrollment.role)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '강의를 열 권한이 없습니다' } }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as { aiSummaryEnabled?: boolean };
  const aiSummaryEnabled = body.aiSummaryEnabled !== false; // 기본 ON

  const cls = await prisma.class.findUnique({ where: { id: classId }, select: { lectureOpen: true, lectureAiEnabled: true } });
  if (cls?.lectureOpen) {
    // 이미 열림 — 멱등, 기존 aiEnabled 유지.
    return NextResponse.json({ data: { open: true, aiSummaryEnabled: cls.lectureAiEnabled } });
  }

  await prisma.class.update({
    where: { id: classId },
    data: { lectureOpen: true, lectureAiEnabled: aiSummaryEnabled, lectureOpenedAt: new Date(), lectureOpenedById: session.user.id },
  });
  return NextResponse.json({ data: { open: true, aiSummaryEnabled } });
});
```

- [ ] **Step 2: 닫기 라우트 구현**

Create `apps/web/src/app/api/v1/classes/[classId]/lecture/close/route.ts`:
```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isLectureModerator } from '@campfire/shared';
import { closeLecture } from '@/lib/lecture-lifecycle';

/** 강의 닫기 — 모더레이터만. closeLecture(멱등) 호출. */
export const POST = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { role: true },
  });
  if (!enrollment || !isLectureModerator(enrollment.role)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '강의를 닫을 권한이 없습니다' } }, { status: 403 });
  }

  await closeLecture(classId);
  return NextResponse.json({ data: { open: false } });
});
```

- [ ] **Step 3: 타입체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS.

> 참고: 이 라우트들은 LiveKit/DB 의존이라 단위 테스트보다 배포 후 런타임 검증(QA 계정)으로 확인한다. typecheck로 시그니처만 보증.

- [ ] **Step 4: 커밋**

```bash
git add "apps/web/src/app/api/v1/classes/[classId]/lecture"
git commit -m "feat(web): 강의 열기/닫기 엔드포인트(모더레이터 전용)"
```

---

## Task 6: LiveKit webhook — 자동 닫힘 + 녹화 게이팅 교체 (⚠️ Review Gate)

**Files:**
- Modify: `apps/web/src/app/api/v1/livekit/webhook/route.ts` (imports line 28-34, dispatch line 144-189, maybeStartRecording line 201-222, 신규 maybeAutoCloseLecture)

> 변경 핵심: (1) `track_published` 녹화 게이팅을 `recordingSchedule` → `lectureOpen`으로 교체하고 aiEnabled 인계. (2) `participant_left`에서 남은 모더레이터 0명이면 `closeLecture`.

- [ ] **Step 1: import 교체**

line 30 `import { isOutsideRecordingWindow } from '@campfire/shared';` 제거하고, line 29 아래에 추가:
```ts
import { closeLecture } from '@/lib/lecture-lifecycle';
import { isLectureModerator, shouldCloseLecture } from '@campfire/shared';
import { getRoomServiceClient } from '@/lib/livekit';
```
(line 33 `parseUserId, isViewerIdentity` import는 유지 — 재사용.)

- [ ] **Step 2: maybeStartRecording 게이팅 교체**

line 201-222 `maybeStartRecording`에서 line 214-221 블록을 교체:
```ts
  if (!(await isRecordingEnabled())) return;

  // 강의가 열려 있을 때만 녹화. 닫힌 강의는 녹화하지 않음(개폐 = 녹화 수명주기).
  const cls = await prisma.class.findUnique({
    where: { id: classId },
    select: { lectureOpen: true, lectureAiEnabled: true },
  });
  if (!cls?.lectureOpen) {
    console.warn(`[recording] start skipped — lecture not open: ${classId}`);
    return;
  }

  await startRoomRecordingIfNeeded(roomName, classId, { aiEnabled: cls.lectureAiEnabled });
```

- [ ] **Step 3: participant_left 자동 닫힘 핸들러 호출 추가**

dispatch 영역 line 183-189 `track_published` 블록 위(또는 아래)에 추가:
```ts
  // 마지막 모더레이터 퇴장 → 강의 자동 닫힘.
  if (event.event === 'participant_left') {
    try {
      await maybeAutoCloseLecture(event);
    } catch (err) {
      console.error('[livekit-webhook] auto-close lecture failed', err);
    }
  }
```

- [ ] **Step 4: maybeAutoCloseLecture 구현**

`maybeStartRecording` 함수 아래(line 222 이후)에 추가:
```ts
/**
 * participant_left → 강의 룸(class-{classId})에 모더레이터가 한 명도 안 남았으면 closeLecture.
 * - lectureOpen=true인 경우만 동작.
 * - 남은 참가자 identity(user.id 또는 'userId:viewer-x')에서 user.id 추출·중복 제거 후
 *   enrollment role 조회 → shouldCloseLecture.
 */
async function maybeAutoCloseLecture(event: WebhookEvent): Promise<void> {
  const roomName = event.room?.name ?? '';
  const classMatch = roomName.match(/^class-(.+)$/);
  if (!classMatch?.[1]) return;
  if (isLoungeRoom(roomName)) return;
  const classId = classMatch[1];

  const cls = await prisma.class.findUnique({ where: { id: classId }, select: { lectureOpen: true } });
  if (!cls?.lectureOpen) return;

  let remainingUserIds: string[];
  try {
    const participants = await getRoomServiceClient().listParticipants(roomName);
    remainingUserIds = [...new Set(participants.map((p) => parseUserId(p.identity)))];
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // 룸이 이미 비어 room not found면 남은 사람 0 → 닫기 진행.
    if (!msg.includes('not found')) {
      console.error('[livekit-webhook] listParticipants failed for auto-close', err);
      return;
    }
    remainingUserIds = [];
  }

  const enrollments = remainingUserIds.length > 0
    ? await prisma.enrollment.findMany({
        where: { classId, userId: { in: remainingUserIds } },
        select: { role: true },
      })
    : [];

  if (shouldCloseLecture(enrollments.map((e) => e.role))) {
    await closeLecture(classId);
  }
}
```

- [ ] **Step 5: 타입체크 + 기존 webhook 테스트**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test -- webhook`
Expected: PASS — 기존 recording-sync 테스트 통과(녹화 게이팅 변경이 그 테스트를 깨지 않는지 확인; 깨지면 `recordingSchedule` mock을 `lectureOpen: true` mock으로 교체).

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/app/api/v1/livekit/webhook/route.ts
git commit -m "feat(web): 강의 자동 닫힘(마지막 모더레이터 퇴장) + 녹화 게이팅을 lectureOpen으로 교체 (Review Gate)"
```

---

## Task 7: 토큰 라우트 — 닫힘 접근 제어 + aiSummaryEnabled 응답

**Files:**
- Modify: `apps/web/src/app/api/livekit/token/route.ts` (enrollment line 37-43, 응답 line 113-121)

- [ ] **Step 1: 닫힘 강의 비모더레이터 차단**

line 37-43 enrollment 조회 블록을 교체(role + 강의 상태 확인):
```ts
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });

  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
  }

  // 강의가 닫혀 있으면 모더레이터만 입장 가능(여는 주체). 그 외 403.
  const cls = await prisma.class.findUnique({
    where: { id: classId },
    select: { lectureOpen: true, lectureAiEnabled: true },
  });
  if (!cls?.lectureOpen && !isLectureModerator(enrollment.role)) {
    return NextResponse.json({ error: { code: 'LECTURE_CLOSED', message: '강의가 아직 시작되지 않았습니다' } }, { status: 403 });
  }
```
그리고 line 2 import에 추가: `import { isLectureModerator } from '@campfire/shared';`

- [ ] **Step 2: 응답에 aiSummaryEnabled 추가**

line 113-121 응답 블록의 `data`에 `aiSummaryEnabled` 추가:
```ts
  return NextResponse.json({
    data: {
      token,
      roomName,
      livekitUrl: env.livekit.publicUrl ?? (env.isProduction ? '' : 'ws://localhost:7880'),
      recordingEnabled,
      mode: resolvedMode,
      aiSummaryEnabled: cls?.lectureAiEnabled ?? true,
    },
  });
```

- [ ] **Step 3: 타입체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/app/api/livekit/token/route.ts
git commit -m "feat(web): 토큰 라우트 닫힘 강의 비모더레이터 403 + aiSummaryEnabled 응답"
```

---

## Task 8: lecture-status 엔드포인트 + useLectureStatus + 사이드바

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/lecture-status/route.ts` (전체)
- Modify: `apps/web/src/features/video/hooks/useLectureStatus.ts` (전체)
- Modify: `apps/web/src/components/layout/sidebars/LectureEntry.tsx` (line 18-41)

- [ ] **Step 1: 상태 라우트 교체 (LiveKit 폴링 → DB 읽기)**

`apps/web/src/app/api/v1/classes/[classId]/lecture-status/route.ts`의 line 30-45(roomName~응답)을 교체:
```ts
  const cls = await prisma.class.findUnique({
    where: { id: classId },
    select: { lectureOpen: true, lectureAiEnabled: true },
  });

  return NextResponse.json({
    data: { open: cls?.lectureOpen ?? false, aiSummaryEnabled: cls?.lectureAiEnabled ?? true },
  });
```
line 5 `import { getRoomServiceClient } from '@/lib/livekit';`는 미사용이 되므로 제거.

- [ ] **Step 2: useLectureStatus 반환 타입 변경**

`apps/web/src/features/video/hooks/useLectureStatus.ts` 전체 교체:
```ts
'use client';

import { useEffect, useState } from 'react';

interface LectureStatus {
  open: boolean;
  aiSummaryEnabled: boolean;
}

/**
 * 클래스 강의 개폐 상태 폴링. 사이드바 강의 entry LIVE/닫힘 표시용.
 * 30초 주기 + jitter. Class.lectureOpen이 ground truth(LiveKit 폴링 제거).
 */
export function useLectureStatus(classId: string | null): LectureStatus {
  const [status, setStatus] = useState<LectureStatus>({ open: false, aiSummaryEnabled: true });

  useEffect(() => {
    if (!classId) {
      setStatus({ open: false, aiSummaryEnabled: true });
      return;
    }
    let cancelled = false;

    async function fetch_() {
      try {
        const res = await fetch(`/api/v1/classes/${classId}/lecture-status`);
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as { data: LectureStatus };
        if (!cancelled) setStatus(json.data);
      } catch {
        /* 폴링 — 무시 */
      }
    }

    void fetch_();
    const jitter = Math.floor(Math.random() * 10_000);
    const interval = setInterval(fetch_, 30_000 + jitter);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [classId]);

  return status;
}
```

- [ ] **Step 3: 사이드바 LectureEntry — 열림/닫힘**

`apps/web/src/components/layout/sidebars/LectureEntry.tsx` line 18-41을 교체:
```tsx
export function LectureEntry({ classId }: LectureEntryProps) {
  const router = useRouter();
  const { open } = useLectureStatus(classId);

  return (
    <div className="flex p-2">
      <button
        type="button"
        onClick={() => { if (open) router.push(`/c/${classId}/video`); }}
        disabled={!open}
        className="flex w-full items-center gap-2 bg-gradient-to-r from-[#2b2d31] to-[#26282d] px-3 py-2.5 text-sm font-semibold text-white transition-colors enabled:hover:from-[#33363c] enabled:hover:to-[#2c2e35] rounded-lg disabled:cursor-default disabled:opacity-60"
        aria-label={open ? '강의 입장' : '강의 준비 중'}
      >
        <Video size={16} className="shrink-0 text-orange-400" aria-hidden />
        <span className="flex-1 text-left">강의</span>
        {open ? (
          <span className="flex items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" aria-hidden />
            LIVE
          </span>
        ) : (
          <span className="rounded bg-zinc-700 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
            준비 중
          </span>
        )}
      </button>
    </div>
  );
}
```

- [ ] **Step 4: 타입체크 + 사이드바 테스트(있으면)**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test -- LectureEntry`
Expected: typecheck PASS. (LectureEntry 테스트 없으면 typecheck만.)

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/app/api/v1/classes/[classId]/lecture-status/route.ts apps/web/src/features/video/hooks/useLectureStatus.ts apps/web/src/components/layout/sidebars/LectureEntry.tsx
git commit -m "feat(web): 강의 상태 엔드포인트 open 기반 교체 + 사이드바 닫힘 비클릭/준비중"
```

---

## Task 9: 열기 화면(AI 체크박스) + VideoPanel 분기 + connection aiSummaryEnabled

**Files:**
- Modify: `apps/web/src/features/video/components/LecturePrejoin.tsx` (Props line 9-13, 본문 line 122-176)
- Modify: `apps/web/src/features/video/components/VideoPanel.tsx` (line 119-124, import line 5-7)
- Modify: `apps/web/src/features/video/hooks/useLiveKit.ts` (LiveKitConnection line 9-17)

- [ ] **Step 1: useLiveKit connection 타입에 aiSummaryEnabled**

`apps/web/src/features/video/hooks/useLiveKit.ts` line 9-17 `LiveKitConnection`에 추가:
```ts
interface LiveKitConnection {
  token: string;
  livekitUrl: string;
  roomName: string;
  recordingEnabled: boolean;
  mode: LectureMode;
  /** 강의 열기 시 선택된 AI 요약 활성화 여부 — SttBridge 게이트용. */
  aiSummaryEnabled: boolean;
}
```
(token route가 이미 응답에 포함하므로 별도 매핑 불필요 — `json.data`가 그대로 들어감.)

- [ ] **Step 2: LecturePrejoin 열기 모드 + AI 체크박스**

`apps/web/src/features/video/components/LecturePrejoin.tsx`:

(a) Props 교체(line 9-13):
```ts
interface Props {
  isConnecting: boolean;
  error: string | null;
  /** 'open'이면 모더레이터 강의 열기 모드(AI 체크박스 노출, 버튼 라벨 변경). */
  mode?: 'join' | 'open';
  onJoin: (opts?: { aiSummaryEnabled: boolean }) => void;
}
```

(b) 컴포넌트 시그니처·상태 추가(line 17):
```ts
export function LecturePrejoin({ isConnecting, error, mode = 'join', onJoin }: Props) {
```
그리고 상태 선언부(line 24 근처)에 추가:
```ts
  const [aiSummaryEnabled, setAiSummaryEnabled] = useState(true);
```

(c) `handleJoin`(line 108-111) 교체:
```ts
  function handleJoin() {
    stopStream();
    onJoin(mode === 'open' ? { aiSummaryEnabled } : undefined);
  }
```

(d) 안내 문구(line 125)를 모드별로:
```tsx
      <p className="text-zinc-300">{mode === 'open' ? '강의를 열고 참여합니다.' : '전체 강의실 강의 세션에 참여하시겠습니까?'}</p>
```

(e) 열기 모드일 때 AI 체크박스 — 장치 선택 블록 아래, `{error && ...}` (line 171) 위에 추가:
```tsx
      {mode === 'open' && (
        <label className="flex w-full max-w-sm cursor-pointer items-center gap-2 rounded-lg bg-zinc-800 px-3 py-2.5 text-sm text-zinc-200">
          <input
            type="checkbox"
            checked={aiSummaryEnabled}
            onChange={(e) => setAiSummaryEnabled(e.target.checked)}
            className="h-4 w-4 accent-orange-500"
          />
          <span>AI 요약 활성화</span>
          <span className="ml-auto text-[11px] text-zinc-500">끄면 녹화만 저장</span>
        </label>
      )}
```

(f) 버튼 라벨(line 172-174)을 모드별로:
```tsx
      <button type="button" onClick={handleJoin} disabled={isConnecting} className="rounded-lg bg-orange-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50">
        {isConnecting ? '연결 중...' : mode === 'open' ? '강의 열기 및 참여' : '강의 참여'}
      </button>
```

- [ ] **Step 3: VideoPanel — 모더레이터 열기 / 비모더레이터 대기 분기**

`apps/web/src/features/video/components/VideoPanel.tsx`:

(a) import에 useLectureStatus 추가(line 5-7 부근):
```ts
import { useLectureStatus } from '../hooks/useLectureStatus';
```

(b) 컴포넌트 상단(line 34 `const breakout = ...` 부근)에 추가:
```ts
  const { open: lectureOpen } = useLectureStatus(classId);
```

(c) 미연결 렌더(line 119-124)를 교체:
```tsx
  // 미연결 — 강의 상태/역할별 분기
  if (!isActiveTab) return null;

  // 모더레이터 + 닫힘 → 강의 열기 화면(AI 체크박스). 열기 성공 후 입장.
  if (isLectureMod && !lectureOpen) {
    return (
      <LecturePrejoin
        isConnecting={isConnecting}
        error={error}
        mode="open"
        onJoin={async (opts) => {
          try {
            await fetch(`/api/v1/classes/${classId}/lecture/open`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ aiSummaryEnabled: opts?.aiSummaryEnabled ?? true }),
            });
          } catch { /* 열기 실패해도 입장 시도 — 토큰 라우트가 모더레이터는 허용 */ }
          onConnect(classId);
        }}
      />
    );
  }

  // 비모더레이터 + 닫힘 → 안내만
  if (!isLectureMod && !lectureOpen) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-zinc-400">
        <p className="text-sm">강의가 아직 시작되지 않았습니다</p>
        <p className="text-xs text-zinc-600">모더레이터가 강의를 열면 입장할 수 있습니다.</p>
      </div>
    );
  }

  // 열림 → 일반 prejoin
  return (
    <LecturePrejoin isConnecting={isConnecting} error={error} onJoin={() => onConnect(classId)} />
  );
```

- [ ] **Step 4: 타입체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/video/components/LecturePrejoin.tsx apps/web/src/features/video/components/VideoPanel.tsx apps/web/src/features/video/hooks/useLiveKit.ts
git commit -m "feat(web): 모더레이터 강의 열기 화면(AI 체크박스) + VideoPanel 개폐 분기"
```

---

## Task 10: VideoRoom — 강의 닫기 버튼 + 종료 오버레이 + SttBridge AI 게이트

**Files:**
- Modify: `apps/web/src/features/video/components/VideoRoom.tsx` (VideoRoomProps line 82-, SttBridge line 1755-1759, VideoControlBar line 871-, Disconnected line 338-340, FullRoomBody)
- Modify: `apps/web/src/features/video/components/VideoPanel.tsx` (VideoRoom 렌더 line 95-112 — aiSummaryEnabled 전달)

> VideoRoom은 큰 파일이라 구현 subagent는 해당 라인 영역을 Read한 뒤 편집한다. 아래는 정확한 변경점.

- [ ] **Step 1: VideoRoom에 aiSummaryEnabled prop 추가 + SttBridge 게이트**

(a) `VideoRoomProps`(line 82~)에 `aiSummaryEnabled?: boolean;` 추가하고, 컴포넌트 구조분해 + 내부 전달 컴포넌트(RoomShell/FullRoomBody 등 SttBridge가 mount되는 스코프)까지 prop을 내린다.

(b) SttBridge enabled(line 1755-1759) 교체:
```tsx
      <SttBridge
        enabled={!!showRecording && lectureMode === 'publisher' && aiSummaryEnabled !== false}
        classId={classId}
        roomName={roomName}
      />
```

- [ ] **Step 2: VideoPanel에서 aiSummaryEnabled 전달**

`apps/web/src/features/video/components/VideoPanel.tsx` VideoRoom 렌더(line 95-112)에 prop 추가:
```tsx
            lectureMode={connection.mode}
            aiSummaryEnabled={connection.aiSummaryEnabled}
```

- [ ] **Step 3: "강의 닫기" 버튼 (모더레이터)**

VideoControlBar(line 871~, `showRecording`/`canCallAbsent` prop를 받는 곳)에 모더레이터 전용 닫기 버튼을 추가. `onDisconnect` 옆에 배치하고, classId가 필요하면 prop으로 내린다(이미 VideoRoom이 classId 보유). 클릭 핸들러:
```tsx
  async function handleCloseLecture() {
    if (!window.confirm('강의를 종료하시겠습니까? 모든 참가자의 연결이 종료됩니다.')) return;
    try {
      await fetch(`/api/v1/classes/${classId}/lecture/close`, { method: 'POST' });
    } catch { /* 무시 — deleteRoom이 곧 모두를 끊음 */ }
    onDisconnect();
  }
```
버튼(showRecording일 때만):
```tsx
  {showRecording && (
    <button type="button" onClick={() => void handleCloseLecture()} className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500" title="강의 종료">
      강의 닫기
    </button>
  )}
```
(정확한 className/배치는 기존 control bar 버튼 스타일에 맞춘다.)

- [ ] **Step 4: 종료 오버레이 (서버가 룸 삭제 시)**

Disconnected 리스너(line 338-340 `onDisconnected`)가 있는 컴포넌트에 상태 추가:
```tsx
  const [closedByHost, setClosedByHost] = useState(false);
```
`onDisconnected` 교체:
```tsx
    const onDisconnected = (reason?: unknown) => {
      clientLog.error('video', 'room disconnected', { reason: String(reason ?? 'unknown'), roomName: room.name });
      // 서버 deleteRoom(강의 닫힘) → 안내 오버레이.
      const r = String(reason ?? '');
      if (r.includes('ROOM_DELETED') || r.includes('DELETED') || reason === 1 /* DisconnectReason.ROOM_DELETED */) {
        setClosedByHost(true);
        setTimeout(() => onDisconnect(), 2500);
      }
    };
```
그리고 해당 컴포넌트 렌더 최상단에 오버레이:
```tsx
  {closedByHost && (
    <div className="absolute inset-0 z-[300] flex flex-col items-center justify-center gap-2 bg-black/80 text-white">
      <p className="text-base font-semibold">강의가 종료되었습니다</p>
      <p className="text-sm text-zinc-400">잠시 후 이동합니다…</p>
    </div>
  )}
```
(`onDisconnect`가 스코프에 있어야 함 — FullRoomBody/RoomShell 중 Disconnected 리스너와 같은 컴포넌트에 구현.)

- [ ] **Step 5: 타입체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS.

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/features/video/components/VideoRoom.tsx apps/web/src/features/video/components/VideoPanel.tsx
git commit -m "feat(web): 강의 닫기 버튼 + 종료 오버레이 + SttBridge AI 게이트"
```

---

## Task 11: 녹화 모니터링 — AI 요약 구분 컬럼

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/recordings/route.ts` (select line 23-27, map line 29-38)
- Modify: `apps/web/src/features/recordings/_lib.ts` (RecordingListItem line 18-27)
- Modify: `apps/web/src/features/recordings/components/RecordingsView.tsx` (thead line 68-75, row line 81-104)

- [ ] **Step 1: API 응답에 aiSummaryEnabled**

`recordings/route.ts`:
- select(line 23-27)에 `aiSummaryEnabled: true,` 추가.
- map(line 29-38) 반환 객체에 `aiSummaryEnabled: r.aiSummaryEnabled,` 추가.

- [ ] **Step 2: 타입 필드 추가**

`_lib.ts` `RecordingListItem`(line 18-27)에 추가:
```ts
  aiSummaryEnabled: boolean;
```

- [ ] **Step 3: RecordingsView 컬럼**

`RecordingsView.tsx`:
- thead(line 68-75) `<th>크기</th>` 다음에:
```tsx
                <th className="px-4 py-2 font-medium">AI 요약</th>
```
- row(line 87 `크기` td) 다음에:
```tsx
                    <td className="px-4 py-2.5">
                      {r.aiSummaryEnabled ? (
                        <span className="rounded bg-emerald-900/40 px-2 py-0.5 text-[11px] text-emerald-300">AI 요약</span>
                      ) : (
                        <span className="rounded bg-zinc-700/40 px-2 py-0.5 text-[11px] text-zinc-400">요약 안 함</span>
                      )}
                    </td>
```

- [ ] **Step 4: 타입체크 + 녹화뷰 테스트(있으면)**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test -- RecordingsView`
Expected: typecheck PASS.

- [ ] **Step 5: 커밋**

```bash
git add "apps/web/src/app/api/v1/classes/[classId]/recordings/route.ts" apps/web/src/features/recordings/_lib.ts apps/web/src/features/recordings/components/RecordingsView.tsx
git commit -m "feat(web): 녹화 모니터링에 AI 요약 on/off 구분 컬럼"
```

---

## Task 12: 녹화시간 설정 제거 + 스케줄 스톱 크론 은퇴

**Files:**
- Modify: `apps/web/src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx` (import line 10, state line 23·37, save line 64, render line 193)
- Modify: `apps/api/src/server.ts` (import line 26, init 호출부)

> `recordingSchedule` 컬럼·`isOutsideRecordingWindow` 공유 유틸은 삭제하지 않는다(비파괴). UI와 크론 등록만 제거.

- [ ] **Step 1: GeneralTab에서 RecordingScheduleSection 제거**

`GeneralTab.tsx`:
- line 10 `import { RecordingScheduleSection } ...` 제거.
- line 23 `const [recordingSchedule, setRecordingSchedule] = useState<CaptureScheduleRule[]>([]);` 제거.
- line 37 `setRecordingSchedule(data.recordingSchedule ?? []);` 제거.
- line 64 `recordingSchedule,` (update 페이로드) 제거.
- line 193 `<RecordingScheduleSection ... />` 렌더 제거.

> `update()`가 recordingSchedule 없이 호출되어도 settings 라우트가 허용해야 함 — 라우트가 해당 필드를 optional로 다루는지 확인하고, 필수라면 optional로 완화(별도 작업 아님, 같은 커밋).

- [ ] **Step 2: 크론 등록 해제**

`apps/api/src/server.ts`:
- line 26 `import { initRecordingScheduleStop } ...` 제거.
- `initRecordingScheduleStop(...)` 호출부 제거.

- [ ] **Step 3: 타입체크(web + api)**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/api typecheck`
Expected: PASS. (`recording-schedule-stop.ts`·그 테스트는 미사용으로 남지만 빌드/테스트엔 무해 — 삭제는 후속.)

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx apps/api/src/server.ts
git commit -m "feat: 강의 녹화시간 설정 UI 제거 + 스케줄 스톱 크론 은퇴(개폐 연동으로 대체)"
```

---

## Task 13: 전체 검증

- [ ] **Step 1: 전체 verify**

Run: `pnpm verify`
Expected: lint + typecheck + test 전부 PASS. 실패 시 해당 Task로 되돌아가 수정.

- [ ] **Step 2: 변경 요약 + Review Gate 안내**

컨트롤러는 다음을 오너에게 보고:
- Task 2 마이그레이션 SQL(운영 적용 대기)
- Task 6 webhook 변경(자동 닫힘 + 녹화 게이팅)
- 배포 후 런타임 QA 항목: ① 모더레이터 열기(AI on/off) → 학생 입장 → 강의 닫기 → 학생 강제 종료 안내, ② 마지막 모더레이터 퇴장 자동 닫힘, ③ 닫힘 시 사이드바 "준비 중" 비클릭, ④ 녹화뷰 AI 배지, ⑤ -nonai 파일명·STT 미동작.

---

## Self-Review 메모

- **Spec 커버리지**: 명시적 개폐(T5·T9·T10), LIVE/닫힘 사이드바(T8), AI 체크박스+STT off+`-nonai`+Recording 플래그(T2·T3·T9·T10), 자동 닫힘(T6), 녹화시간 설정 제거(T12), 녹화뷰 AI 구분(T11) — 전부 매핑됨.
- **타입 일관성**: `aiSummaryEnabled`(boolean) — token 응답·connection·VideoRoom prop·SttBridge·Recording·녹화뷰에서 동일 명칭. `open`(boolean) — lecture-status·useLectureStatus·LectureEntry·VideoPanel 동일. `shouldCloseLecture`/`buildRecordingFilepath`/`closeLecture` 시그니처 일관.
- **Review Gate**: T2·T6 명시. 적용 전 승인 게이트 표기.
