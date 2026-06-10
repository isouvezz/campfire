# 매니저 온디맨드 카메라 클립(모니터 클립) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 매니저 권한 사용자가 사용자 프로필 팝업에서 특정 사용자의 카메라를 5~10초 WebM 클립으로 온디맨드 캡쳐해 모니터링할 수 있게 한다(기존 출석용 10분 캡쳐와 완전 분리).

**Architecture:** 매니저 클릭 → API가 권한 검증 후 대상 사용자의 `user:<id>` 소켓 룸으로 `monitor:clip-request` 발행 → 대상 클라이언트(이미 카메라 stream을 들고 있는 `useCameraCapture` 훅)가 MediaRecorder로 N초 녹화 → 별도 OCI prefix(`monitor-clips/...`)에 업로드 + `MonitorClip` row 기록 → 요청자에게 `monitor:clip-ready` 발행 → 매니저 UI가 영상 모달로 재생. 기존 출석 캡쳐(client-side canvas snapshot, `captures/...` prefix, `Capture` 모델)와는 경로·모델·기능 모두 분리.

**Tech Stack:** Next.js App Router(API Routes), Socket.io(`@socket.io/redis-emitter`로 web→소켓 발행), Prisma/PostgreSQL, OCI Object Storage(S3 호환, `@aws-sdk/client-s3`), 브라우저 `MediaRecorder`/`MediaStream`.

---

## 결정사항 (오너 확정)

- **형식:** WebM 단일 영상(`MediaRecorder`). GIF/버스트 아님.
- **프라이버시:** 대상에게 녹화 인디케이터 표시하지 않음. 가입 약관/사전 고지로 갈음. **단, 감사(audit)를 위해 모든 요청을 `MonitorClip` row로 영구 기록**(누가 누구를 언제 요청했는지).
- **OCI:** 기존 캡쳐 버킷(`env.oci.bucket`) 재사용하되 **`monitor-clips/` prefix로 경로 분리.** (별도 버킷 env는 YAGNI — prefix로 라이프사이클 정책 분리 가능.)
- **UI:** 사용자 프로필 팝업 내 매니저 전용 버튼.
- **권한:** 요청·열람 모두 `canViewCaptures`와 동일 규칙(시스템 ADMIN 또는 해당 클래스 MANAGER. `isManagementRole`).

## ⚠️ 선행 게이트

- **Prisma 마이그레이션은 Review Gate(금지 영역)** 다. Task 1의 마이그레이션 파일은 **오너 승인 전 적용 금지.** 워크트리엔 DB가 없으므로 `prisma migrate diff`로 오프라인 생성만 하고, 적용은 승인 후 메인 환경에서.
- 작업은 격리 워크트리에서: `git worktree add -b feat/manager-monitor-clip <path> origin/main` (using-git-worktrees 참조).

## 핵심 상수 (여러 파일에서 공유)

- 클립 길이: `MONITOR_CLIP_DURATION_MS = 8000` (5~10초 범위 중앙값)
- 업로드 상한: `MONITOR_CLIP_MAX_BYTES = 20_000_000` (8초 720p WebM은 보통 1~5MB, 안전 cap 20MB)
- MIME 우선순위: `['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']`

## File Structure

**Create:**
- `prisma/migrations/<timestamp>_add_monitor_clips/migration.sql` — MonitorClip 테이블 + enum (Review Gate)
- `packages/shared/src/monitor-clip.ts` — 순수 헬퍼: OCI key 빌더, 상수, 타입
- `packages/shared/src/monitor-clip.test.ts` — key 빌더 테스트
- `apps/web/src/lib/monitor-clip-access.ts` — `canAccessMonitorClips(user, classId)` (요청·열람 공용 게이트)
- `apps/web/src/app/api/v1/monitor-clips/request/route.ts` — POST: 매니저가 클립 요청(권한검증 + PENDING row + 소켓 발행)
- `apps/web/src/app/api/v1/monitor-clips/route.ts` — POST: 대상 클라가 WebM 업로드(PENDING row 검증 + OCI + READY)
- `apps/web/src/app/api/v1/monitor-clips/[id]/unavailable/route.ts` — POST: 대상이 카메라 OFF 보고(→ CAMERA_OFF)
- `apps/web/src/app/api/v1/monitor-clips/[id]/video/route.ts` — GET: OCI에서 영상 스트리밍(매니저 게이트)
- `apps/web/src/features/camera/lib/record-clip.ts` — `recordStreamToWebm(stream, ms)` MediaRecorder 헬퍼
- `apps/web/src/features/monitor/hooks/useMonitorClipRequester.ts` — 매니저측: 요청 트리거 + `monitor:clip-ready` 수신
- `apps/web/src/features/monitor/components/MonitorClipModal.tsx` — 매니저 영상 재생 모달
- `apps/web/src/app/api/v1/classes/[classId]/monitor-clips/route.ts` — GET: 클래스별 클립 목록(날짜, 매니저 게이트) [Task 11]
- `apps/web/src/features/monitor/components/MonitorClipList.tsx` — 조회 UI(날짜선택 + 목록 + 모달 재생) [Task 11]
- `apps/api/src/scheduler/monitor-clip-cleanup.ts` — 보존기간 cleanup 크론 [Task 12]

**Modify:**
- `prisma/schema.prisma` — `MonitorClip` 모델 + `MonitorClipStatus` enum + User/Class 관계
- `packages/shared/src/index.ts` — `monitor-clip` re-export
- `apps/web/src/lib/socket-emitter.ts` — `emitMonitorClipRequest`, `emitMonitorClipReady`
- `apps/web/src/features/camera/hooks/useCameraCapture.ts` — `monitor:clip-request` 리스너 추가(기존 socket+captureStreamRef 재사용, additive)
- `apps/web/src/components/ui/UserProfilePopup.tsx` — 매니저 전용 "영상 캡쳐" 버튼 + 신규 옵셔널 props(additive)
- `apps/web/src/features/recordings/components/ClassMonitoringView.tsx` — "모니터 클립" 탭 추가 [Task 11]
- `apps/api/src/scheduler/<scheduler init>` — `initMonitorClipCleanupScheduler` 등록 [Task 12]

---

## Task 1: MonitorClip 데이터 모델 + 마이그레이션 (Review Gate)

**Files:**
- Modify: `prisma/schema.prisma` (Capture 모델 뒤, line ~292 이후)
- Modify: `prisma/schema.prisma` User 모델(관계 추가) · Class 모델(관계 추가)
- Create: `prisma/migrations/<timestamp>_add_monitor_clips/migration.sql`

- [ ] **Step 1: schema.prisma 에 모델·enum 추가**

`CaptureSkip` 모델(line 292 `@@map("capture_skips")` 블록) 바로 뒤에 추가:

```prisma
enum MonitorClipStatus {
  PENDING
  READY
  CAMERA_OFF
  FAILED
}

model MonitorClip {
  id            String            @id @default(uuid())
  requestedById String            @map("requested_by_id") // 요청한 매니저
  userId        String            @map("user_id")         // 녹화 대상
  classId       String            @map("class_id")
  requestedAt   DateTime          @default(now()) @map("requested_at")
  status        MonitorClipStatus @default(PENDING)
  fileKey       String?           @map("file_key")   // READY 시 OCI object key
  fileSize      BigInt?           @map("file_size")
  durationMs    Int?              @map("duration_ms")
  createdAt     DateTime          @default(now()) @map("created_at")
  updatedAt     DateTime          @updatedAt @map("updated_at")

  requestedBy User  @relation("MonitorClipRequester", fields: [requestedById], references: [id], onDelete: Cascade)
  user        User  @relation("MonitorClipTarget", fields: [userId], references: [id], onDelete: Cascade)
  class       Class @relation(fields: [classId], references: [id], onDelete: Cascade)

  @@index([classId, requestedAt(sort: Desc)])
  @@index([userId, requestedAt(sort: Desc)])
  @@map("monitor_clips")
}
```

- [ ] **Step 2: User 모델에 역관계 2개 추가**

`User` 모델에서 기존 `captures Capture[]` / `captureSkips CaptureSkip[]` 관계가 선언된 줄들 근처에 추가(두 관계가 같은 모델을 가리키므로 named relation 필수):

```prisma
  monitorClipsRequested MonitorClip[] @relation("MonitorClipRequester")
  monitorClipsReceived  MonitorClip[] @relation("MonitorClipTarget")
```

- [ ] **Step 3: Class 모델에 역관계 추가**

`Class` 모델에서 기존 `captures Capture[]` 근처에 추가:

```prisma
  monitorClips MonitorClip[]
```

- [ ] **Step 4: 스키마 포맷·검증 + Prisma Client 생성**

Run: `cd <repo> && npx prisma format && npx prisma validate && npx prisma generate`
Expected: `The schema ... is valid 🚀` + `Generated Prisma Client`

- [ ] **Step 5: 마이그레이션 SQL 오프라인 생성 (워크트리엔 DB 없음)**

Run:
```bash
mkdir -p prisma/migrations/20260610120000_add_monitor_clips
npx prisma migrate diff \
  --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --script > prisma/migrations/20260610120000_add_monitor_clips/migration.sql
```
Expected: `migration.sql` 생성, 내용에 `CREATE TABLE "monitor_clips"` + `CREATE TYPE "MonitorClipStatus"` 포함. 파일 열어 다른 테이블 변경이 섞이지 않았는지 확인(monitor_clips/타입만 있어야).

- [ ] **Step 6: 커밋 (적용은 Review Gate 승인 후)**

```bash
git add prisma/schema.prisma prisma/migrations/20260610120000_add_monitor_clips/migration.sql
git commit -m "feat(monitor): MonitorClip 모델·마이그레이션 추가 (Review Gate, 미적용)"
```

> ⚠️ 이 마이그레이션은 오너 승인 전 prod/로컬에 적용하지 않는다. 이후 Task들의 통합 테스트는 `prisma generate`로 생성된 타입만 사용하므로 DB 미적용 상태에서도 타입체크는 통과한다.

---

## Task 2: shared 순수 헬퍼 (OCI key 빌더 + 상수)

**Files:**
- Create: `packages/shared/src/monitor-clip.ts`
- Create: `packages/shared/src/monitor-clip.test.ts`
- Modify: `packages/shared/src/index.ts`

- [ ] **Step 1: 실패 테스트 작성**

`packages/shared/src/monitor-clip.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { monitorClipKey, MONITOR_CLIP_DURATION_MS } from './monitor-clip';

describe('monitorClipKey', () => {
  it('classId/날짜(KST)/userId/requestId.webm 경로를 만든다', () => {
    const at = new Date('2026-06-10T01:05:00.000Z'); // KST 10:05
    expect(monitorClipKey('cls-1', 'user-9', 'req-abc', at)).toBe(
      'monitor-clips/cls-1/2026-06-10/user-9/req-abc.webm',
    );
  });
  it('UTC 자정 직후도 KST 날짜로 환산한다', () => {
    const at = new Date('2026-06-09T15:30:00.000Z'); // KST 06-10 00:30
    expect(monitorClipKey('c', 'u', 'r', at)).toBe('monitor-clips/c/2026-06-10/u/r.webm');
  });
  it('클립 길이 상수는 5~10초 범위', () => {
    expect(MONITOR_CLIP_DURATION_MS).toBeGreaterThanOrEqual(5000);
    expect(MONITOR_CLIP_DURATION_MS).toBeLessThanOrEqual(10000);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/shared test -- monitor-clip`
Expected: FAIL — `Cannot find module './monitor-clip'`

- [ ] **Step 3: 구현**

`packages/shared/src/monitor-clip.ts`:

```ts
/** 매니저 온디맨드 모니터 클립 — 출석 캡쳐(captures/)와 분리된 OCI prefix·상수. */

export const MONITOR_CLIP_DURATION_MS = 8000;
export const MONITOR_CLIP_MAX_BYTES = 20_000_000;
export const MONITOR_CLIP_MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
] as const;

export type MonitorClipStatusValue = 'PENDING' | 'READY' | 'CAMERA_OFF' | 'FAILED';

/** OCI object key: monitor-clips/{classId}/{YYYY-MM-DD KST}/{userId}/{requestId}.webm */
export function monitorClipKey(classId: string, userId: string, requestId: string, at: Date): string {
  const kst = new Date(at.getTime() + 9 * 60 * 60 * 1000);
  const ymd = kst.toISOString().slice(0, 10);
  return `monitor-clips/${classId}/${ymd}/${userId}/${requestId}.webm`;
}
```

- [ ] **Step 4: re-export 추가**

`packages/shared/src/index.ts` 의 다른 `export * from './...'` 줄들 근처에 추가:

```ts
export * from './monitor-clip';
```

- [ ] **Step 5: 통과 확인**

Run: `pnpm --filter @campfire/shared test -- monitor-clip`
Expected: PASS (3 tests)

- [ ] **Step 6: 커밋**

```bash
git add packages/shared/src/monitor-clip.ts packages/shared/src/monitor-clip.test.ts packages/shared/src/index.ts
git commit -m "feat(monitor): shared monitorClipKey·상수"
```

---

## Task 3: 권한 게이트 `canAccessMonitorClips`

**Files:**
- Create: `apps/web/src/lib/monitor-clip-access.ts`

> `canViewCaptures`(`apps/web/src/lib/capture-access.ts`)와 동일 규칙. 요청·업로드 검증·열람 모두 이 함수로 게이트한다. (별도 테스트 없이 capture-access 패턴 그대로 — 순수 로직이 아니라 prisma 의존이라 런타임 QA로 검증.)

- [ ] **Step 1: 구현**

`apps/web/src/lib/monitor-clip-access.ts`:

```ts
import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';

/** 모니터 클립 요청·열람 권한: 시스템 ADMIN 또는 해당 클래스 management role. canViewCaptures와 동일 규칙. */
export async function canAccessMonitorClips(
  user: { id: string; role: string },
  classId: string,
): Promise<boolean> {
  if (user.role === 'ADMIN') return true;
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: user.id, classId } },
    select: { role: true },
  });
  return isManagementRole(enrollment?.role);
}
```

- [ ] **Step 2: 타입체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 통과 (PASS, 출력 없음)

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/lib/monitor-clip-access.ts
git commit -m "feat(monitor): canAccessMonitorClips 권한 게이트"
```

---

## Task 4: 소켓 발행 헬퍼

**Files:**
- Modify: `apps/web/src/lib/socket-emitter.ts` (파일 끝에 추가)

> 대상 라우팅은 `user:<id>` 룸 사용 — `apps/api/src/server.ts:152`가 모든 인증 소켓을 해당 룸에 조인하므로, 대상 클라의 `useCameraCapture` 소켓이 이 이벤트를 받는다.

- [ ] **Step 1: 구현 (emitMonitorClipRequest + emitMonitorClipReady)**

`apps/web/src/lib/socket-emitter.ts` 끝에 추가:

```ts
/** 매니저 → 대상 사용자에게 모니터 클립 녹화 요청 발행. */
export async function emitMonitorClipRequest(
  targetUserId: string,
  payload: { requestId: string; classId: string; requestedById: string },
): Promise<void> {
  const emitter = await getEmitter();
  emitter.to(`user:${targetUserId}`).emit('monitor:clip-request', payload);
}

/** 클립 준비/실패를 요청한 매니저에게 통지. */
export async function emitMonitorClipReady(
  requestedById: string,
  payload: { requestId: string; status: 'READY' | 'CAMERA_OFF' | 'FAILED' },
): Promise<void> {
  const emitter = await getEmitter();
  emitter.to(`user:${requestedById}`).emit('monitor:clip-ready', payload);
}
```

- [ ] **Step 2: 타입체크 + 커밋**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS

```bash
git add apps/web/src/lib/socket-emitter.ts
git commit -m "feat(monitor): 소켓 발행 헬퍼(clip-request/clip-ready)"
```

---

## Task 5: 클립 요청 API `POST /api/v1/monitor-clips/request`

**Files:**
- Create: `apps/web/src/app/api/v1/monitor-clips/request/route.ts`

요청 흐름: 매니저 권한 검증 → 대상이 같은 클래스 수강 검증 → `MonitorClip` PENDING row 생성 → 대상 룸으로 `monitor:clip-request` 발행 → `{ requestId }` 반환.

- [ ] **Step 1: 구현**

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canAccessMonitorClips } from '@/lib/monitor-clip-access';
import { emitMonitorClipRequest } from '@/lib/socket-emitter';

export async function POST(req: Request): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  let body: { targetUserId?: unknown; classId?: unknown };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'json required' } }, { status: 400 });
  }
  const targetUserId = body.targetUserId;
  const classId = body.classId;
  if (typeof targetUserId !== 'string' || typeof classId !== 'string' || !targetUserId || !classId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'targetUserId, classId required' } }, { status: 400 });
  }
  if (targetUserId === session.user.id) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'cannot target self' } }, { status: 400 });
  }

  // 요청자 권한 — ADMIN 또는 해당 클래스 management role
  const allowed = await canAccessMonitorClips({ id: session.user.id, role: session.user.role }, classId);
  if (!allowed) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a manager of this class' } }, { status: 403 });
  }

  // 대상이 같은 클래스 수강생인지 검증
  const target = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: targetUserId, classId } },
    select: { userId: true },
  });
  if (!target) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Target not enrolled in class' } }, { status: 404 });
  }

  const clip = await prisma.monitorClip.create({
    data: { requestedById: session.user.id, userId: targetUserId, classId, status: 'PENDING' },
    select: { id: true },
  });

  try {
    await emitMonitorClipRequest(targetUserId, {
      requestId: clip.id, classId, requestedById: session.user.id,
    });
  } catch (err) {
    console.error('[monitor-clips] emit request failed', err);
    await prisma.monitorClip.update({ where: { id: clip.id }, data: { status: 'FAILED' } });
    return NextResponse.json({ error: { code: 'EMIT_FAILED', message: 'could not reach target' } }, { status: 502 });
  }

  return NextResponse.json({ data: { requestId: clip.id } }, { status: 201 });
}
```

> 비고: `session.user.role`은 글로벌 role(ADMIN 마스킹 포함). `canAccessMonitorClips`가 클래스 enrollment role도 본다.

- [ ] **Step 2: 타입체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/app/api/v1/monitor-clips/request/route.ts
git commit -m "feat(monitor): 클립 요청 API"
```

---

## Task 6: 클립 업로드 + 불가 보고 API

**Files:**
- Create: `apps/web/src/app/api/v1/monitor-clips/route.ts` (POST 업로드)
- Create: `apps/web/src/app/api/v1/monitor-clips/[id]/unavailable/route.ts` (POST 카메라 OFF)

업로드는 반드시 PENDING row가 존재하고 그 대상이 본인일 때만 허용(임의 업로드 차단).

- [ ] **Step 1: 업로드 라우트 구현 (`route.ts`)**

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { emitMonitorClipReady } from '@/lib/socket-emitter';
import { monitorClipKey, MONITOR_CLIP_MAX_BYTES } from '@campfire/shared';

async function uploadWebmToOci(buffer: Buffer, key: string): Promise<void> {
  if (!env.oci.namespace || !env.oci.accessKey || !env.oci.secretKey) {
    throw new Error('OCI storage not configured');
  }
  const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');
  const endpoint = `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`;
  const s3 = new S3Client({
    region: 'us-east-1', endpoint, forcePathStyle: true,
    credentials: { accessKeyId: env.oci.accessKey, secretAccessKey: env.oci.secretKey },
  });
  await s3.send(new PutObjectCommand({ Bucket: env.oci.bucket, Key: key, Body: buffer, ContentType: 'video/webm' }));
}

export async function POST(req: Request): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  let formData: FormData;
  try { formData = await req.formData(); } catch {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'multipart required' } }, { status: 400 });
  }
  const requestId = formData.get('requestId');
  const clip = formData.get('clip');
  const rawDuration = formData.get('durationMs');
  const SAFE_ID = /^[A-Za-z0-9-]{1,64}$/;
  if (typeof requestId !== 'string' || !SAFE_ID.test(requestId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid requestId' } }, { status: 400 });
  }
  if (!(clip instanceof File)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'clip file required' } }, { status: 400 });
  }
  if (clip.size > MONITOR_CLIP_MAX_BYTES) {
    return NextResponse.json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'clip too large' } }, { status: 413 });
  }

  // PENDING row 존재 + 본인이 대상 + 아직 미완료 검증
  const row = await prisma.monitorClip.findUnique({
    where: { id: requestId },
    select: { id: true, userId: true, classId: true, requestedById: true, status: true },
  });
  if (!row || row.userId !== session.user.id) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'no matching request' } }, { status: 403 });
  }
  if (row.status !== 'PENDING') {
    return NextResponse.json({ data: { dedupe: true } }, { status: 200 });
  }

  const now = new Date();
  const fileKey = monitorClipKey(row.classId, row.userId, row.id, now);
  const buffer = Buffer.from(await clip.arrayBuffer());
  try {
    await uploadWebmToOci(buffer, fileKey);
  } catch (err) {
    console.error('[monitor-clips] OCI upload failed', { fileKey, err });
    await prisma.monitorClip.update({ where: { id: row.id }, data: { status: 'FAILED' } });
    void emitMonitorClipReady(row.requestedById, { requestId: row.id, status: 'FAILED' });
    return NextResponse.json({ error: { code: 'STORAGE_ERROR', message: 'upload failed' } }, { status: 500 });
  }

  const durationMs = typeof rawDuration === 'string' && Number.isFinite(Number(rawDuration)) ? Math.round(Number(rawDuration)) : null;
  await prisma.monitorClip.update({
    where: { id: row.id },
    data: { status: 'READY', fileKey, fileSize: BigInt(clip.size), durationMs },
  });
  void emitMonitorClipReady(row.requestedById, { requestId: row.id, status: 'READY' });

  return NextResponse.json({ data: { id: row.id } }, { status: 201 });
}
```

- [ ] **Step 2: 불가 보고 라우트 구현 (`[id]/unavailable/route.ts`)**

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { emitMonitorClipReady } from '@/lib/socket-emitter';

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { id } = await params;
  const row = await prisma.monitorClip.findUnique({
    where: { id }, select: { id: true, userId: true, requestedById: true, status: true },
  });
  if (!row || row.userId !== session.user.id) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'no matching request' } }, { status: 403 });
  }
  if (row.status === 'PENDING') {
    await prisma.monitorClip.update({ where: { id: row.id }, data: { status: 'CAMERA_OFF' } });
    void emitMonitorClipReady(row.requestedById, { requestId: row.id, status: 'CAMERA_OFF' });
  }
  return NextResponse.json({ data: { ok: true } }, { status: 200 });
}
```

- [ ] **Step 3: 타입체크 + 커밋**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS

```bash
git add apps/web/src/app/api/v1/monitor-clips/route.ts apps/web/src/app/api/v1/monitor-clips/[id]/unavailable/route.ts
git commit -m "feat(monitor): 클립 업로드·불가보고 API"
```

---

## Task 7: 영상 조회 API `GET /api/v1/monitor-clips/[id]/video`

**Files:**
- Create: `apps/web/src/app/api/v1/monitor-clips/[id]/video/route.ts`

매니저 게이트 후 OCI에서 객체를 받아 스트리밍. (캡쳐 이미지 라우트 `camera-captures/[id]/image`와 동일 패턴.)

- [ ] **Step 1: 구현**

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { canAccessMonitorClips } from '@/lib/monitor-clip-access';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { id } = await params;
  const row = await prisma.monitorClip.findUnique({
    where: { id }, select: { classId: true, fileKey: true, status: true },
  });
  if (!row || row.status !== 'READY' || !row.fileKey) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'clip not ready' } }, { status: 404 });
  }
  const allowed = await canAccessMonitorClips({ id: session.user.id, role: session.user.role }, row.classId);
  if (!allowed) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'no access' } }, { status: 403 });
  }
  if (!env.oci.namespace || !env.oci.accessKey || !env.oci.secretKey) {
    return NextResponse.json({ error: { code: 'STORAGE_ERROR', message: 'OCI not configured' } }, { status: 500 });
  }

  const { S3Client, GetObjectCommand } = await import('@aws-sdk/client-s3');
  const endpoint = `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`;
  const s3 = new S3Client({
    region: 'us-east-1', endpoint, forcePathStyle: true,
    credentials: { accessKeyId: env.oci.accessKey, secretAccessKey: env.oci.secretKey },
  });
  const obj = await s3.send(new GetObjectCommand({ Bucket: env.oci.bucket, Key: row.fileKey }));
  const bytes = await obj.Body!.transformToByteArray();
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: { 'Content-Type': 'video/webm', 'Cache-Control': 'private, max-age=3600' },
  });
}
```

> 검증 시 기존 `camera-captures/[id]/image/route.ts`의 OCI Get 패턴과 대조해 메서드/시그니처가 일치하는지 확인(SDK 버전에 따라 `transformToByteArray` 사용 가능 여부).

- [ ] **Step 2: 타입체크 + 커밋**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS

```bash
git add apps/web/src/app/api/v1/monitor-clips/[id]/video/route.ts
git commit -m "feat(monitor): 클립 영상 조회 API"
```

---

## Task 8: MediaRecorder 녹화 헬퍼 + 대상 클라 리스너

**Files:**
- Create: `apps/web/src/features/camera/lib/record-clip.ts`
- Modify: `apps/web/src/features/camera/hooks/useCameraCapture.ts`

- [ ] **Step 1: 녹화 헬퍼 구현 (`record-clip.ts`)**

```ts
import { MONITOR_CLIP_MIME_CANDIDATES } from '@campfire/shared';

function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const m of MONITOR_CLIP_MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

/** stream을 ms 동안 WebM으로 녹화해 Blob 반환. 비디오 트랙 없으면 null. */
export async function recordStreamToWebm(stream: MediaStream, ms: number): Promise<{ blob: Blob; durationMs: number } | null> {
  if (!stream.getVideoTracks()[0]) return null;
  if (typeof MediaRecorder === 'undefined') return null;
  const mimeType = pickMime();
  const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  const chunks: Blob[] = [];
  const startedAt = performance.now();

  return new Promise<{ blob: Blob; durationMs: number } | null>((resolve) => {
    rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    rec.onerror = () => resolve(null);
    rec.onstop = () => {
      if (chunks.length === 0) { resolve(null); return; }
      resolve({ blob: new Blob(chunks, { type: rec.mimeType || 'video/webm' }), durationMs: Math.round(performance.now() - startedAt) });
    };
    rec.start();
    setTimeout(() => { if (rec.state !== 'inactive') rec.stop(); }, ms);
  });
}
```

- [ ] **Step 2: 대상 클라 리스너 추가 (`useCameraCapture.ts`)**

기존 import에 추가:
```ts
import { recordStreamToWebm } from '../lib/record-clip';
import { MONITOR_CLIP_DURATION_MS } from '@campfire/shared';
```

`s.on('camera:capture-request', ...)` 리스너 등록부 **바로 아래**에 추가(같은 `useEffect` 내, 같은 socket `s`·`captureStreamRef` 재사용):

```ts
    // 매니저 온디맨드 모니터 클립 — 본인이 대상일 때만(룸 라우팅으로 본인 소켓만 수신).
    s.on('monitor:clip-request', async (payload: { requestId: string; classId: string }) => {
      const stream = captureStreamRef.current;
      if (!stream) {
        // 카메라 OFF — 매니저에게 불가 통지
        try {
          await fetch(`/api/v1/monitor-clips/${payload.requestId}/unavailable`, { method: 'POST' });
        } catch { /* best-effort */ }
        return;
      }
      let result: { blob: Blob; durationMs: number } | null = null;
      try { result = await recordStreamToWebm(stream, MONITOR_CLIP_DURATION_MS); } catch { result = null; }
      if (!result) {
        try { await fetch(`/api/v1/monitor-clips/${payload.requestId}/unavailable`, { method: 'POST' }); } catch { /* */ }
        return;
      }
      const fd = new FormData();
      fd.append('requestId', payload.requestId);
      fd.append('durationMs', String(result.durationMs));
      fd.append('clip', result.blob, `${payload.requestId}.webm`);
      try {
        await fetch('/api/v1/monitor-clips', { method: 'POST', body: fd });
      } catch (err) {
        console.warn('[monitor-clip] upload failed', err);
      }
    });
```

> 비고: 출석 캡쳐의 `monitoringEnabled`/스케줄 게이트와 **무관**하게 동작해야 함(요청은 매니저 온디맨드). 그래서 `runCaptureForJob`을 거치지 않고 별도 경로로 처리한다. captureStream 유무만 카메라 ON/OFF 기준으로 재사용.

- [ ] **Step 3: 타입체크 + 커밋**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS

```bash
git add apps/web/src/features/camera/lib/record-clip.ts apps/web/src/features/camera/hooks/useCameraCapture.ts
git commit -m "feat(monitor): MediaRecorder 녹화 헬퍼 + 대상 클라 리스너"
```

---

## Task 9: 매니저 UI — 요청 훅·모달·프로필 버튼

**Files:**
- Create: `apps/web/src/features/monitor/hooks/useMonitorClipRequester.ts`
- Create: `apps/web/src/features/monitor/components/MonitorClipModal.tsx`
- Modify: `apps/web/src/components/ui/UserProfilePopup.tsx`

- [ ] **Step 1: 요청 훅 구현 (`useMonitorClipRequester.ts`)**

매니저가 어디서든 클립을 요청하고 `monitor:clip-ready`를 수신해 모달을 띄우는 단일 진입점. 최상위 layout(예: AppShell)에 1회 마운트하고 store/context로 trigger를 노출하는 패턴이 이상적이나, 최소 구현으로는 프로필 팝업에서 직접 호출하는 콜백 + 전역 ready 리스너로 구성.

```ts
'use client';

import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { env } from '@/lib/env';

const API_URL =
  typeof window !== 'undefined' && window.location.hostname !== 'localhost'
    ? window.location.origin
    : env.api.publicUrl;

export interface ReadyState { requestId: string; status: 'READY' | 'CAMERA_OFF' | 'FAILED' }

/** 매니저측: 클립 요청 + 결과 수신. 최상위에 1회 마운트. */
export function useMonitorClipRequester(): {
  request: (targetUserId: string, classId: string) => Promise<string | null>;
  pending: boolean;
  ready: ReadyState | null;
  clearReady: () => void;
} {
  const socketRef = useRef<Socket | null>(null);
  const [pending, setPending] = useState(false);
  const [ready, setReady] = useState<ReadyState | null>(null);

  useEffect(() => {
    const s = io(API_URL, {
      auth: (cb: (data: { token: string }) => void) => {
        fetch('/api/socket-token')
          .then((r) => r.ok ? r.json() as Promise<{ token: string }> : Promise.reject())
          .then(({ token }) => cb({ token }))
          .catch(() => cb({ token: '' }));
      },
      reconnection: true,
      reconnectionAttempts: 10,
    });
    socketRef.current = s;
    s.on('monitor:clip-ready', (p: ReadyState) => { setReady(p); setPending(false); });
    return () => { s.disconnect(); socketRef.current = null; };
  }, []);

  async function request(targetUserId: string, classId: string): Promise<string | null> {
    setPending(true);
    try {
      const r = await fetch('/api/v1/monitor-clips/request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId, classId }),
      });
      if (!r.ok) { setPending(false); return null; }
      const { data } = await r.json() as { data: { requestId: string } };
      return data.requestId;
    } catch { setPending(false); return null; }
  }

  return { request, pending, ready, clearReady: () => setReady(null) };
}
```

- [ ] **Step 2: 재생 모달 구현 (`MonitorClipModal.tsx`)**

```tsx
'use client';

interface MonitorClipModalProps {
  requestId: string;
  status: 'READY' | 'CAMERA_OFF' | 'FAILED';
  userName: string;
  onClose: () => void;
}

export function MonitorClipModal({ requestId, status, userName, onClose }: MonitorClipModalProps) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60" onClick={onClose}>
      <div className="w-[640px] max-w-[92vw] rounded-xl border border-border-strong bg-popover p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-3 text-sm font-semibold text-foreground-strong">{userName} 모니터 클립</h3>
        {status === 'READY' ? (
          <video src={`/api/v1/monitor-clips/${requestId}/video`} controls autoPlay className="w-full rounded-md bg-black" />
        ) : (
          <p className="py-8 text-center text-sm text-subtle-foreground">
            {status === 'CAMERA_OFF' ? '대상 사용자의 카메라가 꺼져 있어 캡쳐하지 못했습니다.' : '클립 생성에 실패했습니다. 다시 시도해 주세요.'}
          </p>
        )}
        <div className="mt-3 text-right">
          <button onClick={onClose} className="rounded-md bg-hover px-3 py-1.5 text-sm text-hover-foreground hover:bg-control">닫기</button>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: UserProfilePopup에 매니저 버튼 추가 (additive props)**

`UserProfilePropupProps`에 옵셔널 props 추가(기존 시그니처 보존 — [[feedback_reuse_over_reimplement]] additive 원칙):

```ts
  /** 뷰어가 이 사용자의 클립을 요청할 수 있는 매니저인지(클래스 컨텍스트에서 주입). */
  canRequestClip?: boolean;
  /** 매니저 전용 "영상 캡쳐" 클릭 — 상위가 요청 훅을 호출. */
  onRequestClip?: (userId: string) => void;
  requestingClip?: boolean;
```

구조분해에 추가:
```ts
  canRequestClip,
  onRequestClip,
  requestingClip,
```

`타인: DM + 멘션` 블록(line 229-247)의 `<div className="flex gap-2">...</div>` **바로 아래**에 추가:

```tsx
                {canRequestClip && onRequestClip && (
                  <button
                    onClick={() => { onRequestClip(userId); }}
                    disabled={requestingClip}
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
                  >
                    <span>{requestingClip ? '요청 중…' : '영상 캡쳐'}</span>
                  </button>
                )}
```

(아이콘은 기존 `lucide-react` import에서 `Video`를 추가해 `<Video size={14} />`를 넣어도 됨.)

- [ ] **Step 4: 타입체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/monitor/ apps/web/src/components/ui/UserProfilePopup.tsx
git commit -m "feat(monitor): 매니저 요청 훅·재생 모달·프로필 버튼"
```

---

## Task 10: 통합 배선 + 전체 검증

**Files:**
- Modify: 프로필 팝업을 띄우는 상위 컴포넌트(`ClickableUser` 사용처 — 클래스 컨텍스트가 있는 곳)에서 `useMonitorClipRequester`를 마운트하고 `canRequestClip`/`onRequestClip`/`requestingClip` + ready 모달을 배선.

> 이 부분은 코드베이스의 실제 프로필 팝업 호출 위치(채팅 멤버 목록·메시지 작성자 클릭 등)에 따라 달라진다. `ClickableUser` 사용처를 `grep`으로 찾아, 클래스 컨텍스트(classId)와 뷰어 권한이 있는 화면에서만 `canRequestClip`을 주입한다. 권한 판정은 클라이언트에서 이미 알고 있는 뷰어 enrollment role(management) 기준으로 1차 게이팅하고, 서버 라우트가 최종 권위.

- [ ] **Step 1: 사용처 탐색**

Run: `grep -rn "ClickableUser\|UserProfilePopup" apps/web/src --include=*.tsx | grep -v "UserProfilePopup.tsx"`
Expected: 프로필 팝업 렌더 위치 목록. 클래스 컨텍스트가 있는 곳을 1곳 선정(예: 채널 멤버 사이드바).

- [ ] **Step 2: 선정한 상위에서 배선**

선정 컴포넌트에서:
```tsx
const { request, pending, ready, clearReady } = useMonitorClipRequester();
const [clipTarget, setClipTarget] = useState<{ requestId: string; userName: string } | null>(null);
// onRequestClip:
async function handleRequestClip(targetUserId: string, targetName: string) {
  const requestId = await request(targetUserId, classId);
  if (requestId) setClipTarget({ requestId, userName: targetName });
}
// ready 수신 시 모달 표시:
{clipTarget && ready && ready.requestId === clipTarget.requestId && (
  <MonitorClipModal requestId={ready.requestId} status={ready.status} userName={clipTarget.userName}
    onClose={() => { clearReady(); setClipTarget(null); }} />
)}
```
`UserProfilePopup`/`ClickableUser`에 `canRequestClip={viewerIsManager && !isSelf}` 등 전달.

- [ ] **Step 3: 전체 검증**

Run: `pnpm --filter @campfire/shared test -- monitor-clip && pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 테스트 PASS, typecheck PASS, lint clean

- [ ] **Step 4: 커밋**

```bash
git add -A
git commit -m "feat(monitor): 프로필 팝업 ↔ 요청 훅·모달 통합 배선"
```

---

## Task 11: 조회 — 클래스별 목록 API + 모니터링 탭

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/monitor-clips/route.ts`
- Create: `apps/web/src/features/monitor/components/MonitorClipList.tsx`
- Modify: `apps/web/src/features/recordings/components/ClassMonitoringView.tsx`

> 기존 출석 캡쳐 조회(`/api/v1/classes/[classId]/captures` + `ClassMonitoringView` 탭)와 동일 패턴. 목록 → 클릭 시 Task 9의 `MonitorClipModal` 재사용.

- [ ] **Step 1: 목록 API 구현 (`monitor-clips/route.ts`)**

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canAccessMonitorClips } from '@/lib/monitor-clip-access';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request, { params }: { params: Promise<{ classId: string }> }): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  if (!(await canAccessMonitorClips({ id: session.user.id, role: session.user.role }, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'No access' } }, { status: 403 });
  }
  const date = new URL(req.url).searchParams.get('date');
  if (!date || !DATE_RE.test(date)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'date=YYYY-MM-DD required' } }, { status: 400 });
  }
  // KST 하루 → UTC 범위 (captures 라우트와 동일 관례)
  const start = new Date(`${date}T00:00:00+09:00`);
  const end = new Date(`${date}T24:00:00+09:00`);

  const rows = await prisma.monitorClip.findMany({
    where: { classId, requestedAt: { gte: start, lt: end } },
    select: {
      id: true, userId: true, requestedById: true, status: true, requestedAt: true, durationMs: true,
      user: { select: { name: true } },
      requestedBy: { select: { name: true } },
    },
    orderBy: { requestedAt: 'desc' },
  });

  const clips = rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    userName: r.user.name,
    requestedByName: r.requestedBy.name,
    status: r.status,
    requestedAt: r.requestedAt.toISOString(),
    durationMs: r.durationMs ?? null,
  }));
  return NextResponse.json({ data: { clips } });
}
```

- [ ] **Step 2: 조회 UI 구현 (`MonitorClipList.tsx`)**

```tsx
'use client';

import { useEffect, useState } from 'react';
import { MonitorClipModal } from './MonitorClipModal';

interface ClipRow {
  id: string;
  userId: string;
  userName: string;
  requestedByName: string;
  status: 'PENDING' | 'READY' | 'CAMERA_OFF' | 'FAILED';
  requestedAt: string;
  durationMs: number | null;
}

const STATUS_LABEL: Record<ClipRow['status'], string> = {
  PENDING: '대기 중', READY: '재생 가능', CAMERA_OFF: '카메라 꺼짐', FAILED: '실패',
};

function todayKstYmd(): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

interface MonitorClipListProps { classId: string }

export function MonitorClipList({ classId }: MonitorClipListProps) {
  const [date, setDate] = useState<string>(todayKstYmd());
  const [clips, setClips] = useState<ClipRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<{ id: string; status: ClipRow['status']; userName: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/v1/classes/${classId}/monitor-clips?date=${date}`)
      .then((r) => r.ok ? r.json() : { data: { clips: [] } })
      .then((j: { data: { clips: ClipRow[] } }) => { if (!cancelled) setClips(j.data.clips); })
      .catch(() => { if (!cancelled) setClips([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [classId, date]);

  return (
    <div className="flex h-full flex-col p-3">
      <div className="mb-3 flex items-center gap-2">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
          className="rounded-md border border-border-strong bg-surface-raised px-2 py-1 text-sm" />
        <span className="text-xs text-muted-foreground">{clips.length}건</span>
      </div>
      {loading ? (
        <p className="py-8 text-center text-sm text-subtle-foreground">불러오는 중…</p>
      ) : clips.length === 0 ? (
        <p className="py-8 text-center text-sm text-subtle-foreground">이 날짜의 모니터 클립이 없습니다.</p>
      ) : (
        <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto">
          {clips.map((c) => (
            <li key={c.id}>
              <button
                disabled={c.status !== 'READY'}
                onClick={() => setOpen({ id: c.id, status: c.status, userName: c.userName })}
                className="flex w-full items-center justify-between rounded-md border border-border-strong px-3 py-2 text-left text-sm transition-colors hover:bg-hover disabled:cursor-default disabled:opacity-60"
              >
                <span className="font-medium text-foreground-strong">{c.userName}</span>
                <span className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span>{new Date(c.requestedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}</span>
                  <span>요청: {c.requestedByName}</span>
                  <span>{STATUS_LABEL[c.status]}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <MonitorClipModal requestId={open.id} status={open.status === 'READY' ? 'READY' : (open.status === 'CAMERA_OFF' ? 'CAMERA_OFF' : 'FAILED')}
          userName={open.userName} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}
```

- [ ] **Step 3: ClassMonitoringView에 "모니터 클립" 탭 추가**

`apps/web/src/features/recordings/components/ClassMonitoringView.tsx` 수정:

import 추가:
```ts
import { MonitorClipList } from '@/features/monitor/components/MonitorClipList';
```

`type Tab` 확장:
```ts
type Tab = 'captures' | 'recordings' | 'clips';
```

`initial` 판정 확장:
```ts
const initial: Tab =
  searchParams.get('tab') === 'recordings' ? 'recordings'
  : searchParams.get('tab') === 'clips' ? 'clips'
  : 'captures';
```

`selectTab`의 쿼리스트링 분기 확장:
```ts
  function selectTab(next: Tab) {
    setTab(next);
    const qs = next === 'captures' ? '' : `?tab=${next}`;
    router.replace(`${pathname}${qs}`);
  }
```

탭 버튼 배열에 항목 추가:
```ts
{([['captures', '캡쳐 모니터링'], ['recordings', '녹화'], ['clips', '모니터 클립']] as const).map(([id, label]) => (
```

본문 렌더 분기를 3분기로 교체:
```tsx
      <div className="min-h-0 flex-1">
        {tab === 'captures' ? (
          <CaptureMonitor
            baseUrl={`/api/v1/classes/${classId}/captures`}
            downloadUrl={`/api/v1/classes/${classId}/captures/download`}
          />
        ) : tab === 'recordings' ? (
          <RecordingsView classId={classId} />
        ) : (
          <MonitorClipList classId={classId} />
        )}
      </div>
```

- [ ] **Step 4: 타입체크 + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: PASS / clean

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/app/api/v1/classes/[classId]/monitor-clips/ apps/web/src/features/monitor/components/MonitorClipList.tsx apps/web/src/features/recordings/components/ClassMonitoringView.tsx
git commit -m "feat(monitor): 클래스별 클립 목록 API + 모니터링 탭"
```

---

## Task 12: 보존기간 cleanup 크론

**Files:**
- Create: `apps/api/src/scheduler/monitor-clip-cleanup.ts`
- Modify: 스케줄러 등록 지점(`initCaptureCleanupScheduler` 호출 위치 옆)

> 출석 캡쳐(`apps/api/src/scheduler/capture-cleanup.ts`, 180일) 패턴 그대로. 보존기간은 운영정책 — 기본 90일로 두고 오너 확정 시 조정.

- [ ] **Step 1: 크론 구현**

`apps/api/src/scheduler/monitor-clip-cleanup.ts`:

```ts
import { prisma } from '../lib/prisma.js';
import { registerCron } from '../lib/cron-registry.js';

/** 모니터 클립 보존 정책 — DB row 정리(OCI object는 monitor-clips/ prefix Lifecycle로 자동 삭제). */
const RETENTION_DAYS = 90;

export async function initMonitorClipCleanupScheduler(): Promise<void> {
  await registerCron({
    name: 'monitor-clip-cleanup',
    expression: '40 3 * * *', // capture-cleanup(03:30) 직후
    description: `모니터 클립 ${RETENTION_DAYS}일 보존 (DB row 정리)`,
    fn: runMonitorClipCleanup,
  });
  // eslint-disable-next-line no-console
  console.log(`[monitor-clip-cleanup] registered daily 03:40 KST (retention ${RETENTION_DAYS}d)`);
}

export async function runMonitorClipCleanup(): Promise<{ deleted: number; cutoff: string }> {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const result = await prisma.monitorClip.deleteMany({
    where: { requestedAt: { lt: cutoff } },
  });
  // eslint-disable-next-line no-console
  console.log(`[monitor-clip-cleanup] deleted ${result.count} clips older than ${cutoff.toISOString()}`);
  return { deleted: result.count, cutoff: cutoff.toISOString() };
}
```

- [ ] **Step 2: 등록 지점 찾기**

Run: `grep -rn "initCaptureCleanupScheduler" apps/api/src`
Expected: 정의(capture-cleanup.ts) + 호출 1곳. 호출 파일에서 import + 호출을 미러링.

- [ ] **Step 3: 등록 추가**

호출 파일에서 capture cleanup 등록 줄 옆에:
```ts
import { initMonitorClipCleanupScheduler } from './monitor-clip-cleanup.js'; // 경로는 호출 파일 기준
// ...
await initMonitorClipCleanupScheduler();
```

- [ ] **Step 4: 타입체크 + 커밋**

Run: `pnpm --filter @campfire/api typecheck`
Expected: PASS

```bash
git add apps/api/src/scheduler/monitor-clip-cleanup.ts apps/api/src/scheduler/
git commit -m "feat(monitor): 모니터 클립 보존 cleanup 크론(90일)"
```

> 비고: OCI 객체 삭제는 캡쳐와 동일하게 버킷 Lifecycle Policy(ops 수작업)로 처리. `monitor-clips/` prefix에 별도 만료규칙을 걸 수 있어 경로 분리의 이점이 여기서 발휘됨.

---

## 배포 전 체크리스트 (코드 외)

- [ ] **Review Gate**: Task 1 마이그레이션 오너 승인 → 메인 환경에서 `prisma migrate deploy` 적용(워크트리 아님). [[reference_offline_prisma_migration]]
- [ ] **약관/고지**: "주요 관찰 대상 모니터링" 문구가 가입 약관/고지에 포함되는지 오너 확인(프라이버시 갈음 근거).
- [ ] **런타임 QA** (chrome-devtools, prod 테스트계정·매니저계정 [[reference_prod_qa]]):
  - 매니저가 학생 프로필 → "영상 캡쳐" → 8초 후 영상 모달 재생 확인
  - 대상 카메라 OFF → "카메라 꺼짐" 안내 확인
  - 비매니저 계정엔 버튼 미노출 + API 직접 호출 시 403 확인
  - OCI에 `monitor-clips/...` 경로로만 적재되고 `captures/...`와 분리 확인
  - 모니터링 화면 `/c/{classId}/captures?tab=clips` "모니터 클립" 탭에서 날짜별 목록 조회 + READY 항목 클릭 재생 확인 / CAMERA_OFF·PENDING은 비활성 표시
  - 강의/화상/채팅 각 컨텍스트에서 captureStream이 올바른 대상 카메라인지(출석 캡쳐 오귀속 회귀 감시 [[project_single_livekit_context]])
- [ ] **배포**: web 전용 변경(+마이그레이션). 데스크톱 빌드 불요. [[reference_deploy_clean_worktree]] 시크릿 보유 워크트리에서 배포.

## Self-Review

- **Spec coverage:** 5~10초 클립(WebM 8초)✓, 기존 10분 캡쳐 응용(captureStream·OCI·권한·소켓 재사용)✓, GIF/버스트는 WebM로 대체(오너 승인)✓, 주요관찰 모니터링 용도✓, 별도 OCI 경로(`monitor-clips/` prefix)✓, 기능 분리(별도 모델·라우트·훅)✓, 프로필 팝업 매니저 전용 버튼✓, **과거 클립 조회(클래스별 목록 API + 모니터링 "모니터 클립" 탭, 날짜별)✓**, 보존정책 cleanup 크론✓.
- **Placeholder scan:** Task 10 Step 2는 코드베이스 실제 사용처 의존이라 정확 위치를 런타임 탐색으로 확정 — 불가피한 탐색 단계이며 배선 코드 자체는 제시함. Task 12 Step 2~3은 스케줄러 등록 지점이 코드 구조 의존이라 grep으로 확정.
- **Type consistency:** `requestId`(=MonitorClip.id) 전 구간 동일, `status` 값 `READY|CAMERA_OFF|FAILED`(+PENDING) 일관(목록 UI는 PENDING도 표시·비활성), `emitMonitorClipReady`/리스너 payload 형태 일치, `monitorClipKey(classId,userId,requestId,at)` 시그니처 호출부 일치, `recordStreamToWebm(stream,ms)` 반환 `{blob,durationMs}` 사용부 일치, 목록 API 응답 `{clips:[{id,userId,userName,requestedByName,status,requestedAt,durationMs}]}` ↔ `MonitorClipList` ClipRow 일치, `MonitorClipModal` props(requestId/status/userName) 재사용 호출 일치.
