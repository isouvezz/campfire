# 카메라 캡쳐 스킵 로깅 & 매니저 모니터링 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 캡쳐 스킵(온라인+카메라 문제)을 사유와 함께 기록하고, 매니저급 이상이 캡쳐 이미지·캡쳐/스킵 히스토리를 클래스 페이지·어드민에서 확인한다.

**Architecture:** 기존 `Capture` 모델 재사용 + 신규 `CaptureSkip` 모델. 스킵은 클라이언트(`useCameraCapture`)가 사유와 함께 자가보고. 조회는 매니저 게이트 API로 `Capture`+`CaptureSkip`을 잡(시간대)별/유저별로 묶어 반환. 이미지는 서버 프록시(OCI 비공개 유지). 얼굴인식은 별도 spec(데이터 모델에 nullable 자리만 예약).

**Tech Stack:** Next.js App Router, Prisma(PostgreSQL), socket.io-client, @aws-sdk/client-s3(OCI S3 호환), vitest, React/Zustand, @campfire/shared(`isManagementRole`).

**Spec:** `docs/superpowers/specs/2026-05-26-camera-capture-monitoring-design.md`

---

## File Structure

**생성:**
- `apps/web/src/app/api/v1/camera-captures/skip/route.ts` — 스킵 보고 수신
- `apps/web/src/app/api/v1/camera-captures/skip/__tests__/route.test.ts`
- `apps/web/src/app/api/v1/camera-captures/[id]/image/route.ts` — 이미지 프록시
- `apps/web/src/app/api/v1/camera-captures/[id]/image/__tests__/route.test.ts`
- `apps/web/src/app/api/v1/camera-captures/status/route.ts` — 멀티 디바이스 캡쳐 여부 조회 (+test)
- `apps/web/src/features/camera/components/CameraPromptModal.tsx` — 카메라 켜기 유도 모달 (+test)
- `apps/web/src/app/api/v1/classes/[classId]/captures/route.ts` — 클래스 조회
- `apps/web/src/app/api/v1/classes/[classId]/captures/__tests__/route.test.ts`
- `apps/web/src/app/api/v1/classes/[classId]/captures/download/route.ts` — 잡 단위 zip
- `apps/web/src/lib/capture-access.ts` — 공용 매니저/ADMIN 게이트 헬퍼 (+ test)
- `apps/web/src/features/captures/lib/group-captures.ts` — 조회 데이터 그룹핑 (순수 함수, +test)
- `apps/web/src/features/captures/components/CaptureThumb.tsx` — 오버레이 썸네일 타일
- `apps/web/src/features/captures/components/CaptureMonitor.tsx` — 페이지 본문(탭·필터·그리드) 공용
- `apps/web/src/features/captures/hooks/useCaptures.ts` — fetch 훅
- `apps/web/src/app/(app)/c/[classId]/captures/page.tsx` — 클래스 매니저 페이지
- `apps/admin/src/app/captures/page.tsx` — 어드민 횡단 페이지
- `apps/admin/src/app/api/v1/admin/captures/route.ts` — 어드민 횡단 API (있다면 web으로 프록시; 아래 Task 9 참조)

**수정:**
- `prisma/schema.prisma` — `CaptureSkip` 모델 + `CaptureSkipReason` enum + `Capture`에 nullable 2컬럼
- `apps/web/src/features/camera/hooks/useCameraCapture.ts` — 스킵 자가보고 + 카메라 OFF 시 유예·status 체크·모달 트리거
- `apps/web/src/features/camera/store.ts` — `pendingCaptureModal` 상태 추가
- `apps/web/src/features/camera/hooks/useCamera.ts` — `camera-enable-request` 수신 시 `userEnabled=true`(채팅 카메라 ON)
- `apps/web/src/features/voice/components/VoiceRoom.tsx`, `apps/web/src/features/video/components/VideoRoom.tsx` — `camera-enable-request` 수신 시 `localParticipant.setCameraEnabled(true)`(룸 카메라 ON)
- `apps/web/src/components/layout/AppShell.tsx` — `CameraPromptModal` 마운트
- `apps/web/src/components/layout/sidebars/ChatSidebar.tsx` — "캡쳐 모니터링" 진입(매니저 한정)
- `apps/admin/src/components/AdminSidebar.tsx` — "캡쳐 모니터링" nav

---

## Phase 1 — 데이터 모델 (⚠️ Review Gate: Prisma migration, owner 승인 필요)

### Task 1: CaptureSkip 모델 + Capture nullable 컬럼

**Files:**
- Modify: `prisma/schema.prisma`

- [ ] **Step 1: schema에 enum + 모델 추가**

`prisma/schema.prisma`의 `model Capture { ... }` 바로 아래에 추가:

```prisma
enum CaptureSkipReason {
  CAMERA_OFF
  CAPTURE_FAILED
  UPLOAD_FAILED
}

model CaptureSkip {
  id         String            @id @default(uuid())
  userId     String            @map("user_id")
  classId    String            @map("class_id")
  jobId      String            @map("job_id")
  capturedAt DateTime          @map("captured_at")
  reason     CaptureSkipReason
  createdAt  DateTime          @default(now()) @map("created_at")

  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)
  class Class @relation(fields: [classId], references: [id], onDelete: Cascade)

  @@unique([userId, jobId])
  @@index([classId, capturedAt(sort: Desc)])
  @@map("capture_skips")
}
```

- [ ] **Step 2: Capture에 nullable 얼굴인식 자리 예약**

`model Capture`의 `jobId` 줄 아래에 추가:

```prisma
  faceConfidence Float? @map("face_confidence")
  faceBox        Json?  @map("face_box")
```

- [ ] **Step 3: User·Class 모델에 역방향 relation 추가**

`model User`에 `captures Capture[]`가 이미 있으면 그 아래, 없으면 relations 블록에 `captureSkips CaptureSkip[]` 추가. `model Class`에도 동일하게 `captureSkips CaptureSkip[]` 추가. (기존 `captures` relation 패턴을 그대로 따른다.)

- [ ] **Step 4: 마이그레이션 생성 (적용 전 검토)**

Run: `cd /Users/simu/Documents/GitHub/campfire && pnpm --filter @campfire/api exec prisma migrate dev --name add_capture_skips --create-only`
Expected: `prisma/migrations/<timestamp>_add_capture_skips/migration.sql` 생성. 내용에 `CREATE TABLE "capture_skips"`, `CREATE TYPE "CaptureSkipReason"`, `ALTER TABLE "captures" ADD COLUMN "face_confidence"`, `"face_box"` 포함 확인.

- [ ] **Step 5: 클라이언트 생성 + 커밋 (⚠️ 적용은 owner 승인 후 deploy)**

Run: `pnpm --filter @campfire/api exec prisma generate`
```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(capture): CaptureSkip 모델 + Capture 얼굴인식 nullable 컬럼"
```
ESCALATION.md에 `[REVIEW-GATE]` 마이그레이션 승인 요청 기록.

---

## Phase 2 — 게이트 헬퍼 & 스킵 로깅

### Task 2: 매니저/ADMIN 게이트 헬퍼

**Files:**
- Create: `apps/web/src/lib/capture-access.ts`
- Test: `apps/web/src/lib/__tests__/capture-access.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: { enrollment: { findUnique: vi.fn() } },
}));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
import { canViewCaptures } from '../capture-access';

describe('canViewCaptures', () => {
  beforeEach(() => vi.resetAllMocks());

  it('ADMIN은 enrollment 없이도 true', async () => {
    expect(await canViewCaptures({ id: 'u', role: 'ADMIN' }, 'c-1')).toBe(true);
  });
  it('management role enrollment이면 true', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'MANAGER' });
    expect(await canViewCaptures({ id: 'u', role: 'USER' }, 'c-1')).toBe(true);
  });
  it('STUDENT enrollment이면 false', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
    expect(await canViewCaptures({ id: 'u', role: 'USER' }, 'c-1')).toBe(false);
  });
  it('enrollment 없으면 false', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue(null);
    expect(await canViewCaptures({ id: 'u', role: 'USER' }, 'c-1')).toBe(false);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/lib/__tests__/capture-access.test.ts`
Expected: FAIL (canViewCaptures not defined)

- [ ] **Step 3: 구현**

```typescript
// apps/web/src/lib/capture-access.ts
import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';

/** 캡쳐 열람 권한: 시스템 ADMIN 또는 해당 클래스의 management role(강사·보조강사·매니저). */
export async function canViewCaptures(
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

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/lib/__tests__/capture-access.test.ts`
Expected: PASS (4 tests)

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/lib/capture-access.ts apps/web/src/lib/__tests__/capture-access.test.ts
git commit -m "feat(capture): 캡쳐 열람 권한 헬퍼(canViewCaptures)"
```

### Task 3: 스킵 보고 엔드포인트

**Files:**
- Create: `apps/web/src/app/api/v1/camera-captures/skip/route.ts`
- Test: `apps/web/src/app/api/v1/camera-captures/skip/__tests__/route.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    enrollment: { findUnique: vi.fn() },
    capture: { findUnique: vi.fn() },
    captureSkip: { findUnique: vi.fn(), create: vi.fn() },
  },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
import { POST } from '../route';

function req(body: object) {
  return new Request('http://x/api/v1/camera-captures/skip', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

describe('POST /api/v1/camera-captures/skip', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'USER' } });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ userId: 'u-1' });
    mockPrisma.capture.findUnique.mockResolvedValue(null);
    mockPrisma.captureSkip.findUnique.mockResolvedValue(null);
    mockPrisma.captureSkip.create.mockResolvedValue({ id: 'sk-1' });
  });

  it('정상 스킵 기록 201', async () => {
    const res = await POST(req({ jobId: 'cap-202605261000', classId: 'c-1', reason: 'CAMERA_OFF' }));
    expect(res.status).toBe(201);
    expect(mockPrisma.captureSkip.create).toHaveBeenCalled();
  });
  it('미인증 401', async () => {
    mockAuth.mockResolvedValue(null);
    expect((await POST(req({ jobId: 'cap-1', classId: 'c-1', reason: 'CAMERA_OFF' }))).status).toBe(401);
  });
  it('잘못된 reason 400', async () => {
    expect((await POST(req({ jobId: 'cap-1', classId: 'c-1', reason: 'NOPE' }))).status).toBe(400);
  });
  it('미등록 클래스 403', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue(null);
    expect((await POST(req({ jobId: 'cap-1', classId: 'c-1', reason: 'CAMERA_OFF' }))).status).toBe(403);
  });
  it('이미 capture 있으면 skip 생성 안 함(200 dedupe)', async () => {
    mockPrisma.capture.findUnique.mockResolvedValue({ id: 'cap-x' });
    const res = await POST(req({ jobId: 'cap-1', classId: 'c-1', reason: 'CAMERA_OFF' }));
    expect(res.status).toBe(200);
    expect(mockPrisma.captureSkip.create).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/app/api/v1/camera-captures/skip/__tests__/route.test.ts`
Expected: FAIL (POST not defined)

- [ ] **Step 3: 구현**

```typescript
// apps/web/src/app/api/v1/camera-captures/skip/route.ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const SAFE_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;
const REASONS = ['CAMERA_OFF', 'CAPTURE_FAILED', 'UPLOAD_FAILED'] as const;
type Reason = (typeof REASONS)[number];

export async function POST(req: Request): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  let body: { jobId?: unknown; classId?: unknown; reason?: unknown };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'json required' } }, { status: 400 });
  }
  const { jobId, classId, reason } = body;
  if (typeof jobId !== 'string' || !SAFE_SEGMENT.test(jobId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid jobId' } }, { status: 400 });
  }
  if (typeof classId !== 'string' || !SAFE_SEGMENT.test(classId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid classId' } }, { status: 400 });
  }
  if (typeof reason !== 'string' || !REASONS.includes(reason as Reason)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid reason' } }, { status: 400 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { userId: true },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  // 캡쳐가 이미 성공했으면 스킵 기록 불필요
  const captured = await prisma.capture.findUnique({
    where: { userId_jobId: { userId: session.user.id, jobId } },
    select: { id: true },
  });
  if (captured) return NextResponse.json({ data: { dedupe: true } }, { status: 200 });

  const existing = await prisma.captureSkip.findUnique({
    where: { userId_jobId: { userId: session.user.id, jobId } },
    select: { id: true },
  });
  if (existing) return NextResponse.json({ data: { id: existing.id, dedupe: true } }, { status: 200 });

  const skip = await prisma.captureSkip.create({
    data: { userId: session.user.id, classId, jobId, capturedAt: new Date(), reason: reason as Reason },
    select: { id: true },
  });
  return NextResponse.json({ data: { id: skip.id } }, { status: 201 });
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/app/api/v1/camera-captures/skip/__tests__/route.test.ts`
Expected: PASS (5 tests)

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/app/api/v1/camera-captures/skip
git commit -m "feat(capture): 스킵 보고 엔드포인트(POST /camera-captures/skip)"
```

### Task 3b: 멀티 디바이스 status 엔드포인트

**Files:**
- Create: `apps/web/src/app/api/v1/camera-captures/status/route.ts`
- Test: `apps/web/src/app/api/v1/camera-captures/status/__tests__/route.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: { capture: { findUnique: vi.fn() } },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
import { GET } from '../route';
function req(qs: string) { return new Request(`http://x/api/v1/camera-captures/status?${qs}`); }

describe('GET camera-captures status', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'USER' } });
  });
  it('캡쳐 있으면 captured:true', async () => {
    mockPrisma.capture.findUnique.mockResolvedValue({ id: 'cap-x' });
    const res = await GET(req('jobId=cap-202605261000'));
    expect(res.status).toBe(200);
    expect((await res.json()).data.captured).toBe(true);
  });
  it('캡쳐 없으면 captured:false', async () => {
    mockPrisma.capture.findUnique.mockResolvedValue(null);
    expect((await (await GET(req('jobId=cap-1'))).json()).data.captured).toBe(false);
  });
  it('미인증 401', async () => {
    mockAuth.mockResolvedValue(null);
    expect((await GET(req('jobId=cap-1'))).status).toBe(401);
  });
  it('jobId 누락 400', async () => {
    expect((await GET(req(''))).status).toBe(400);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/app/api/v1/camera-captures/status/__tests__/route.test.ts`
Expected: FAIL (GET not defined)

- [ ] **Step 3: 구현**

```typescript
// apps/web/src/app/api/v1/camera-captures/status/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const SAFE = /^[A-Za-z0-9_-]{1,64}$/;

export async function GET(req: NextRequest): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const jobId = req.nextUrl.searchParams.get('jobId');
  if (!jobId || !SAFE.test(jobId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'jobId required' } }, { status: 400 });
  }
  const captured = await prisma.capture.findUnique({
    where: { userId_jobId: { userId: session.user.id, jobId } },
    select: { id: true },
  });
  return NextResponse.json({ data: { captured: !!captured } });
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/app/api/v1/camera-captures/status/__tests__/route.test.ts`
Expected: PASS (4 tests)

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/app/api/v1/camera-captures/status
git commit -m "feat(capture): 멀티 디바이스 캡쳐 여부 status 엔드포인트"
```

### Task 4: 클라이언트 스킵 자가보고 + 카메라 OFF 모달 트리거

**Files:**
- Modify: `apps/web/src/features/camera/hooks/useCameraCapture.ts`
- Modify: `apps/web/src/features/camera/store.ts`

- [ ] **Step 0: 카메라 스토어에 `pendingCaptureModal` 추가**

`store.ts`의 `CameraStore` 인터페이스에 추가:
```typescript
  /** 카메라 OFF로 캡쳐 못 했고 다른 기기도 안 찍었을 때 띄울 모달 대상. */
  pendingCaptureModal: { jobId: string; classId: string } | null;
  setPendingCaptureModal: (v: { jobId: string; classId: string } | null) => void;
```
초기값 `pendingCaptureModal: null,` + setter `setPendingCaptureModal: (pendingCaptureModal) => set({ pendingCaptureModal }),` 추가.

- [ ] **Step 1: 핸들러 내 skip 보고 + 모달 흐름 추가**

`useCameraCapture.ts`의 `s.on('camera:capture-request', ...)` 핸들러를 아래로 교체. CAMERA_OFF는 즉시 보고하지 않고 유예 후 status 확인 → 미캡쳐면 모달 트리거. (classId 없으면 보고/모달 모두 없음.)

```typescript
    const STATUS_GRACE_MS = 6000;

    async function reportSkip(jobId: string, classId: string, reason: 'CAMERA_OFF' | 'CAPTURE_FAILED' | 'UPLOAD_FAILED') {
      try {
        await fetch('/api/v1/camera-captures/skip', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jobId, classId, reason }),
        });
      } catch { /* 보고 실패는 무시 — 캡쳐 본 흐름 방해 금지 */ }
    }

    async function capturedOnAnyDevice(jobId: string): Promise<boolean> {
      try {
        const r = await fetch(`/api/v1/camera-captures/status?jobId=${jobId}`);
        if (!r.ok) return false;
        return (await r.json() as { data: { captured: boolean } }).data.captured;
      } catch { return false; }
    }

    s.on('camera:capture-request', async (payload: { jobId: string; timestamp: string }) => {
      const classId = readClassIdCookie();
      if (!classId) return; // 클래스 미진입 → 모니터링 대상 아님, 보고/모달 없음

      const stream = captureStreamRef.current;
      if (!stream || !userEnabledRef.current) {
        // 카메라 OFF: 다른 기기(폰/태블릿)가 캡쳐 중일 수 있으니 유예 후 확인.
        await new Promise((r) => setTimeout(r, STATUS_GRACE_MS));
        if (await capturedOnAnyDevice(payload.jobId)) return; // 다른 기기가 처리 → 모달·스킵 없음
        // 아무 기기도 안 켬 → 모달 트리거 (넘어가기 시 모달 컴포넌트가 CAMERA_OFF 스킵 보고)
        useCameraStore.getState().setPendingCaptureModal({ jobId: payload.jobId, classId });
        return;
      }

      let blob: Blob | null = null;
      try {
        blob = await captureStreamToBlob(stream);
      } catch (err) {
        console.warn('[camera-capture] toBlob failed', err);
        void reportSkip(payload.jobId, classId, 'CAPTURE_FAILED');
        return;
      }
      if (!blob) {
        void reportSkip(payload.jobId, classId, 'CAPTURE_FAILED');
        return;
      }

      const fd = new FormData();
      fd.append('jobId', payload.jobId);
      fd.append('classId', classId);
      fd.append('image', blob, `${payload.jobId}.jpg`);
      try {
        const res = await fetch('/api/v1/camera-captures', { method: 'POST', body: fd });
        if (!res.ok) void reportSkip(payload.jobId, classId, 'UPLOAD_FAILED');
      } catch (err) {
        console.warn('[camera-capture] upload failed', err);
        void reportSkip(payload.jobId, classId, 'UPLOAD_FAILED');
      }
    });
```

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: Done (no errors)

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/camera/hooks/useCameraCapture.ts apps/web/src/features/camera/store.ts
git commit -m "feat(capture): 스킵 자가보고 + 카메라 OFF 시 유예·status 체크 후 모달 트리거"
```

### Task 4b: 카메라 켜기 유도 모달

**Files:**
- Create: `apps/web/src/features/camera/components/CameraPromptModal.tsx`
- Test: `apps/web/src/features/camera/components/__tests__/CameraPromptModal.test.tsx`
- Modify: `apps/web/src/components/layout/AppShell.tsx` (마운트)

- [ ] **Step 1: 실패 테스트 작성**

```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { useCameraStore } from '../../store';
import { CameraPromptModal } from '../CameraPromptModal';

describe('CameraPromptModal', () => {
  beforeEach(() => {
    useCameraStore.setState({ pendingCaptureModal: { jobId: 'cap-1', classId: 'c-1' } });
    vi.restoreAllMocks();
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true } as Response)));
  });

  it('pendingCaptureModal 있으면 두 버튼 렌더', () => {
    const { getByText } = render(<CameraPromptModal />);
    expect(getByText('카메라 켜기')).toBeTruthy();
    expect(getByText('넘어가기')).toBeTruthy();
  });
  it('카메라 켜기 → camera-enable-request dispatch + 모달 닫힘', () => {
    const spy = vi.fn();
    window.addEventListener('camera-enable-request', spy);
    const { getByText } = render(<CameraPromptModal />);
    fireEvent.click(getByText('카메라 켜기'));
    expect(spy).toHaveBeenCalled();
    expect(useCameraStore.getState().pendingCaptureModal).toBeNull();
    window.removeEventListener('camera-enable-request', spy);
  });
  it('넘어가기 → 스킵 POST + 모달 닫힘', () => {
    const { getByText } = render(<CameraPromptModal />);
    fireEvent.click(getByText('넘어가기'));
    expect(fetch).toHaveBeenCalledWith('/api/v1/camera-captures/skip', expect.objectContaining({ method: 'POST' }));
    expect(useCameraStore.getState().pendingCaptureModal).toBeNull();
  });
  it('pendingCaptureModal 없으면 아무것도 렌더 안 함', () => {
    useCameraStore.setState({ pendingCaptureModal: null });
    const { container } = render(<CameraPromptModal />);
    expect(container.firstChild).toBeNull();
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/features/camera/components/__tests__/CameraPromptModal.test.tsx`
Expected: FAIL

- [ ] **Step 3: 구현**

```tsx
// apps/web/src/features/camera/components/CameraPromptModal.tsx
'use client';
import { useCameraStore } from '../store';

/** 캡쳐 시 카메라 OFF + 다른 기기도 미캡쳐일 때 띄우는 강제 모달. 클릭 전까지 유지. */
export function CameraPromptModal() {
  const pending = useCameraStore((s) => s.pendingCaptureModal);
  const setPending = useCameraStore((s) => s.setPendingCaptureModal);
  if (!pending) return null;

  function enableCamera() {
    window.dispatchEvent(new CustomEvent('camera-enable-request'));
    setPending(null);
  }
  function skip() {
    const { jobId, classId } = pending!;
    void fetch('/api/v1/camera-captures/skip', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, classId, reason: 'CAMERA_OFF' }),
    }).catch(() => {});
    setPending(null);
  }

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="mx-4 max-w-sm rounded-xl bg-[#2c2e35] p-6 text-center shadow-2xl">
        <div className="mb-2 text-4xl">📷</div>
        <h2 className="text-lg font-bold text-white">카메라를 켜 주세요</h2>
        <p className="mt-2 text-sm text-zinc-400">수업 참여 확인을 위해 카메라가 필요합니다. 다른 기기(폰·태블릿)로 이미 켜져 있다면 이 창은 표시되지 않습니다.</p>
        <div className="mt-5 flex gap-2">
          <button onClick={enableCamera} className="flex-1 rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-500">카메라 켜기</button>
          <button onClick={skip} className="flex-1 rounded-lg bg-zinc-700 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-600">넘어가기</button>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/features/camera/components/__tests__/CameraPromptModal.test.tsx`
Expected: PASS (4 tests)

- [ ] **Step 5: AppShell에 마운트**

`AppShell.tsx`에서 `useCameraCapture();` 호출 근처(컴포넌트 JSX 최상위)에 추가:
```tsx
import { CameraPromptModal } from '@/features/camera/components/CameraPromptModal';
// ... JSX return 내 최상위에:
<CameraPromptModal />
```

- [ ] **Step 6: typecheck + 커밋**

Run: `pnpm --filter @campfire/web typecheck`
```bash
git add apps/web/src/features/camera/components/CameraPromptModal.tsx apps/web/src/features/camera/components/__tests__/CameraPromptModal.test.tsx apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(capture): 카메라 켜기 유도 모달(전체화면 dimmed, 클릭 전 유지)"
```

### Task 4c: 카메라 켜기 요청 핸들러 (채팅 + 룸)

**Files:**
- Modify: `apps/web/src/features/camera/hooks/useCamera.ts` (채팅)
- Modify: `apps/web/src/features/voice/components/VoiceRoom.tsx`, `apps/web/src/features/video/components/VideoRoom.tsx` (룸)

- [ ] **Step 1: 채팅 — useCamera에 리스너 추가**

`useCamera.ts`의 `useEffect` 안에 `camera-enable-request` 리스너 추가(언마운트 시 해제):
```typescript
    function onEnableRequest() {
      // 채팅 모드: 사용자가 끈 카메라를 다시 켠다.
      useCameraStore.getState().setUserEnabled(true);
    }
    window.addEventListener('camera-enable-request', onEnableRequest);
    // ... 기존 return cleanup에 추가:
    //   window.removeEventListener('camera-enable-request', onEnableRequest);
```
(주의: `isInRoom`이면 `userEnabled`만으론 룸 카메라가 안 켜지므로 룸 컴포넌트가 별도 처리 — Step 2.)

- [ ] **Step 2: 룸 — VoiceRoom/VideoRoom에 LiveKit 카메라 켜기 리스너**

각 룸 컴포넌트(`LiveKitRoom` context 내부, `useLocalParticipant` 사용 가능 위치)에 추가:
```tsx
import { useLocalParticipant } from '@livekit/components-react';
// ...
const { localParticipant } = useLocalParticipant();
useEffect(() => {
  function onEnable() { void localParticipant.setCameraEnabled(true); }
  window.addEventListener('camera-enable-request', onEnable);
  return () => window.removeEventListener('camera-enable-request', onEnable);
}, [localParticipant]);
```
(`RoomCameraSync`와 같은 위치에 둘 수 있다. VoiceRoom은 음성 전용이라 카메라 publish가 가능해야 함을 확인 — 불가하면 VoiceRoom은 채팅과 동일하게 PiP 카메라로 fallback.)

- [ ] **Step 3: typecheck + 런타임 확인**

Run: `pnpm --filter @campfire/web typecheck`
Expected: Done.
dev에서 카메라 끈 채 트리거 시뮬(또는 강제로 `setPendingCaptureModal` 호출) → 모달 → "카메라 켜기" → 채팅/룸 카메라 ON 확인.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/camera/hooks/useCamera.ts apps/web/src/features/voice/components/VoiceRoom.tsx apps/web/src/features/video/components/VideoRoom.tsx
git commit -m "feat(capture): camera-enable-request 수신 시 채팅/룸 카메라 ON"
```

---

## Phase 3 — 조회 & 이미지 API

### Task 5: 데이터 그룹핑 순수 함수

**Files:**
- Create: `apps/web/src/features/captures/lib/group-captures.ts`
- Test: `apps/web/src/features/captures/lib/__tests__/group-captures.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```typescript
import { describe, it, expect } from 'vitest';
import { groupByJob, type CaptureRow, type SkipRow } from '../group-captures';

const roster = [{ userId: 'u1', name: 'A' }, { userId: 'u2', name: 'B' }, { userId: 'u3', name: 'C' }];
const captures: CaptureRow[] = [{ id: 'c1', userId: 'u1', jobId: 'cap-202605261000', capturedAt: '2026-05-26T01:00:33Z' }];
const skips: SkipRow[] = [{ userId: 'u2', jobId: 'cap-202605261000', reason: 'CAMERA_OFF', capturedAt: '2026-05-26T01:00:00Z' }];

describe('groupByJob', () => {
  it('잡별로 captured/skipped/noResponse 분류', () => {
    const jobs = groupByJob(captures, skips, roster);
    expect(jobs).toHaveLength(1);
    const j = jobs[0];
    expect(j.jobId).toBe('cap-202605261000');
    expect(j.summary).toEqual({ captured: 1, skipped: 1, noResponse: 1 });
    const u1 = j.entries.find((e) => e.userId === 'u1');
    expect(u1?.status).toBe('captured');
    expect(j.entries.find((e) => e.userId === 'u2')?.status).toBe('skipped');
    expect(j.entries.find((e) => e.userId === 'u3')?.status).toBe('noResponse');
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/features/captures/lib/__tests__/group-captures.test.ts`
Expected: FAIL (groupByJob not defined)

- [ ] **Step 3: 구현**

```typescript
// apps/web/src/features/captures/lib/group-captures.ts
export interface CaptureRow { id: string; userId: string; jobId: string; capturedAt: string; }
export interface SkipRow { userId: string; jobId: string; reason: 'CAMERA_OFF' | 'CAPTURE_FAILED' | 'UPLOAD_FAILED'; capturedAt: string; }
export interface RosterMember { userId: string; name: string; }

export type EntryStatus = 'captured' | 'skipped' | 'noResponse';
export interface JobEntry { userId: string; name: string; status: EntryStatus; captureId?: string; reason?: SkipRow['reason']; capturedAt?: string; }
export interface JobGroup { jobId: string; summary: { captured: number; skipped: number; noResponse: number }; entries: JobEntry[]; }

export function groupByJob(captures: CaptureRow[], skips: SkipRow[], roster: RosterMember[]): JobGroup[] {
  const jobIds = [...new Set([...captures.map((c) => c.jobId), ...skips.map((s) => s.jobId)])].sort();
  const capByKey = new Map(captures.map((c) => [`${c.jobId}:${c.userId}`, c]));
  const skipByKey = new Map(skips.map((s) => [`${s.jobId}:${s.userId}`, s]));

  return jobIds.map((jobId) => {
    const entries: JobEntry[] = roster.map((m) => {
      const cap = capByKey.get(`${jobId}:${m.userId}`);
      if (cap) return { userId: m.userId, name: m.name, status: 'captured', captureId: cap.id, capturedAt: cap.capturedAt };
      const sk = skipByKey.get(`${jobId}:${m.userId}`);
      if (sk) return { userId: m.userId, name: m.name, status: 'skipped', reason: sk.reason, capturedAt: sk.capturedAt };
      return { userId: m.userId, name: m.name, status: 'noResponse' };
    });
    const summary = {
      captured: entries.filter((e) => e.status === 'captured').length,
      skipped: entries.filter((e) => e.status === 'skipped').length,
      noResponse: entries.filter((e) => e.status === 'noResponse').length,
    };
    return { jobId, summary, entries };
  });
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/features/captures/lib/__tests__/group-captures.test.ts`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/captures/lib
git commit -m "feat(capture): 잡별 캡쳐/스킵/무응답 그룹핑 함수"
```

### Task 6: 클래스 조회 API

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/captures/route.ts`
- Test: `apps/web/src/app/api/v1/classes/[classId]/captures/__tests__/route.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma, mockCanView } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    capture: { findMany: vi.fn() },
    captureSkip: { findMany: vi.fn() },
    enrollment: { findMany: vi.fn() },
  },
  mockCanView: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/capture-access', () => ({ canViewCaptures: mockCanView }));
import { GET } from '../route';

function ctx() { return { params: Promise.resolve({ classId: 'c-1' }) }; }
function req(qs = 'date=2026-05-26') { return new Request(`http://x/api/v1/classes/c-1/captures?${qs}`); }

describe('GET class captures', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'm-1', role: 'USER' } });
    mockCanView.mockResolvedValue(true);
    mockPrisma.capture.findMany.mockResolvedValue([]);
    mockPrisma.captureSkip.findMany.mockResolvedValue([]);
    mockPrisma.enrollment.findMany.mockResolvedValue([{ userId: 'u1', user: { name: 'A' } }]);
  });

  it('매니저면 200 + jobs/roster 반환', async () => {
    const res = await GET(req(), ctx());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data).toHaveProperty('jobs');
    expect(json.data).toHaveProperty('roster');
  });
  it('권한 없으면 403', async () => {
    mockCanView.mockResolvedValue(false);
    expect((await GET(req(), ctx())).status).toBe(403);
  });
  it('미인증 401', async () => {
    mockAuth.mockResolvedValue(null);
    expect((await GET(req(), ctx())).status).toBe(401);
  });
  it('date 누락 400', async () => {
    expect((await GET(req(''), ctx())).status).toBe(400);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web exec vitest run "src/app/api/v1/classes/[classId]/captures/__tests__/route.test.ts"`
Expected: FAIL (GET not defined)

- [ ] **Step 3: 구현**

```typescript
// apps/web/src/app/api/v1/classes/[classId]/captures/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canViewCaptures } from '@/lib/capture-access';
import { groupByJob, type CaptureRow, type SkipRow, type RosterMember } from '@/features/captures/lib/group-captures';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: NextRequest, { params }: { params: Promise<{ classId: string }> }): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  if (!(await canViewCaptures(session.user, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'No access' } }, { status: 403 });
  }
  const date = req.nextUrl.searchParams.get('date');
  if (!date || !DATE_RE.test(date)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'date=YYYY-MM-DD required' } }, { status: 400 });
  }
  // KST 하루 → UTC 범위 (KST = UTC+9)
  const start = new Date(`${date}T00:00:00+09:00`);
  const end = new Date(`${date}T24:00:00+09:00`);

  const [captures, skips, enrollments] = await Promise.all([
    prisma.capture.findMany({
      where: { classId, capturedAt: { gte: start, lt: end } },
      select: { id: true, userId: true, jobId: true, capturedAt: true },
      orderBy: { capturedAt: 'asc' },
    }),
    prisma.captureSkip.findMany({
      where: { classId, capturedAt: { gte: start, lt: end } },
      select: { userId: true, jobId: true, reason: true, capturedAt: true },
    }),
    prisma.enrollment.findMany({
      where: { classId },
      select: { userId: true, user: { select: { name: true } } },
    }),
  ]);

  const roster: RosterMember[] = enrollments.map((e) => ({ userId: e.userId, name: e.user.name }));
  const capRows: CaptureRow[] = captures.map((c) => ({ id: c.id, userId: c.userId, jobId: c.jobId, capturedAt: c.capturedAt.toISOString() }));
  const skipRows: SkipRow[] = skips.map((s) => ({ userId: s.userId, jobId: s.jobId, reason: s.reason, capturedAt: s.capturedAt.toISOString() }));

  return NextResponse.json({ data: { jobs: groupByJob(capRows, skipRows, roster), roster } });
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web exec vitest run "src/app/api/v1/classes/[classId]/captures/__tests__/route.test.ts"`
Expected: PASS (4 tests)

- [ ] **Step 5: 커밋**

```bash
git add "apps/web/src/app/api/v1/classes/[classId]/captures/route.ts" "apps/web/src/app/api/v1/classes/[classId]/captures/__tests__"
git commit -m "feat(capture): 클래스 캡쳐 조회 API(날짜별 잡 그룹)"
```

### Task 7: 이미지 프록시 API

**Files:**
- Create: `apps/web/src/app/api/v1/camera-captures/[id]/image/route.ts`
- Test: `apps/web/src/app/api/v1/camera-captures/[id]/image/__tests__/route.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma, mockCanView, mockSend } = vi.hoisted(() => ({
  mockAuth: vi.fn(), mockPrisma: { capture: { findUnique: vi.fn() } },
  mockCanView: vi.fn(), mockSend: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/capture-access', () => ({ canViewCaptures: mockCanView }));
vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: vi.fn(() => ({ send: mockSend })),
  GetObjectCommand: vi.fn((a) => a),
}));
import { GET } from '../route';
function ctx() { return { params: Promise.resolve({ id: 'cap-1' }) }; }

describe('GET capture image', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'm-1', role: 'ADMIN' } });
    mockPrisma.capture.findUnique.mockResolvedValue({ classId: 'c-1', fileKey: 'captures/c-1/x.jpg' });
    mockCanView.mockResolvedValue(true);
    mockSend.mockResolvedValue({ Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) } });
  });

  it('권한 있으면 200 image/jpeg', async () => {
    const res = await GET(new Request('http://x'), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/jpeg');
  });
  it('capture 없으면 404', async () => {
    mockPrisma.capture.findUnique.mockResolvedValue(null);
    expect((await GET(new Request('http://x'), ctx())).status).toBe(404);
  });
  it('권한 없으면 403', async () => {
    mockCanView.mockResolvedValue(false);
    expect((await GET(new Request('http://x'), ctx())).status).toBe(403);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web exec vitest run "src/app/api/v1/camera-captures/[id]/image/__tests__/route.test.ts"`
Expected: FAIL

- [ ] **Step 3: 구현**

```typescript
// apps/web/src/app/api/v1/camera-captures/[id]/image/route.ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { canViewCaptures } from '@/lib/capture-access';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { id } = await params;
  const capture = await prisma.capture.findUnique({ where: { id }, select: { classId: true, fileKey: true } });
  if (!capture) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'capture not found' } }, { status: 404 });
  }
  if (!(await canViewCaptures(session.user, capture.classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'No access' } }, { status: 403 });
  }
  if (!env.oci.namespace || !env.oci.accessKey || !env.oci.secretKey) {
    return NextResponse.json({ error: { code: 'STORAGE_ERROR', message: 'OCI not configured' } }, { status: 500 });
  }
  const { S3Client, GetObjectCommand } = await import('@aws-sdk/client-s3');
  const s3 = new S3Client({
    region: 'us-east-1',
    endpoint: `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`,
    forcePathStyle: true,
    credentials: { accessKeyId: env.oci.accessKey, secretAccessKey: env.oci.secretKey },
  });
  try {
    const obj = await s3.send(new GetObjectCommand({ Bucket: env.oci.bucket, Key: capture.fileKey }));
    const bytes = await (obj.Body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray();
    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=300' },
    });
  } catch {
    return NextResponse.json({ error: { code: 'STORAGE_ERROR', message: 'fetch failed' } }, { status: 502 });
  }
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web exec vitest run "src/app/api/v1/camera-captures/[id]/image/__tests__/route.test.ts"`
Expected: PASS (3 tests)

- [ ] **Step 5: 커밋**

```bash
git add "apps/web/src/app/api/v1/camera-captures/[id]/image"
git commit -m "feat(capture): 이미지 프록시 서빙(매니저/ADMIN 게이트)"
```

### Task 8: 잡 단위 일괄 다운로드 API

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/captures/download/route.ts`

- [ ] **Step 1: 의존성 확인 (archiver)**

Run: `cd /Users/simu/Documents/GitHub/campfire && grep -r "archiver" apps/web/package.json || echo MISSING`
MISSING이면: `pnpm --filter @campfire/web add archiver && pnpm --filter @campfire/web add -D @types/archiver`

- [ ] **Step 2: 구현 (스트리밍 zip)**

```typescript
// apps/web/src/app/api/v1/classes/[classId]/captures/download/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { canViewCaptures } from '@/lib/capture-access';
import archiver from 'archiver';

const SAFE = /^[A-Za-z0-9_-]{1,64}$/;

export async function GET(req: NextRequest, { params }: { params: Promise<{ classId: string }> }): Promise<Response> {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, { status: 401 });
  const { classId } = await params;
  if (!(await canViewCaptures(session.user, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'x' } }, { status: 403 });
  }
  const jobId = req.nextUrl.searchParams.get('jobId');
  if (!jobId || !SAFE.test(jobId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'jobId required' } }, { status: 400 });
  }
  const captures = await prisma.capture.findMany({
    where: { classId, jobId },
    select: { fileKey: true, user: { select: { name: true } } },
  });
  if (captures.length === 0) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'no captures' } }, { status: 404 });
  }

  const { S3Client, GetObjectCommand } = await import('@aws-sdk/client-s3');
  const s3 = new S3Client({
    region: 'us-east-1',
    endpoint: `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`,
    forcePathStyle: true,
    credentials: { accessKeyId: env.oci.accessKey!, secretAccessKey: env.oci.secretKey! },
  });

  const archive = archiver('zip', { zlib: { level: 5 } });
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      archive.on('data', (c: Buffer) => controller.enqueue(new Uint8Array(c)));
      archive.on('end', () => controller.close());
      archive.on('error', (e) => controller.error(e));
      (async () => {
        let i = 0;
        for (const c of captures) {
          const obj = await s3.send(new GetObjectCommand({ Bucket: env.oci.bucket, Key: c.fileKey }));
          const bytes = await (obj.Body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray();
          archive.append(Buffer.from(bytes), { name: `${String(++i).padStart(2, '0')}_${c.user.name}.jpg` });
        }
        await archive.finalize();
      })().catch((e) => controller.error(e));
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${jobId}.zip"`,
    },
  });
}
```

- [ ] **Step 3: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: Done

- [ ] **Step 4: 커밋**

```bash
git add "apps/web/src/app/api/v1/classes/[classId]/captures/download" apps/web/package.json
git commit -m "feat(capture): 잡 단위 이미지 일괄 다운로드(zip)"
```

---

## Phase 4 — UI: 공용 컴포넌트 & 클래스 페이지

### Task 9: 썸네일 오버레이 컴포넌트

**Files:**
- Create: `apps/web/src/features/captures/components/CaptureThumb.tsx`
- Test: `apps/web/src/features/captures/components/__tests__/CaptureThumb.test.tsx`

- [ ] **Step 1: 실패 테스트 작성**

```typescript
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { CaptureThumb } from '../CaptureThumb';

describe('CaptureThumb', () => {
  it('captured: 이름·시각 오버레이 + 이미지', () => {
    const { getByText, container } = render(
      <CaptureThumb index={1} entry={{ userId: 'u1', name: '김민수', status: 'captured', captureId: 'cap-1', capturedAt: '2026-05-26T01:00:33Z' }} />,
    );
    expect(getByText(/김민수/)).toBeTruthy();
    expect(container.querySelector('img')).toBeTruthy();
  });
  it('skipped: 사유 라벨 노출, 이미지 없음', () => {
    const { getByText, container } = render(
      <CaptureThumb index={2} entry={{ userId: 'u2', name: '이서연', status: 'skipped', reason: 'CAMERA_OFF' }} />,
    );
    expect(getByText(/카메라 꺼짐/)).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/features/captures/components/__tests__/CaptureThumb.test.tsx`
Expected: FAIL

- [ ] **Step 3: 구현**

```tsx
// apps/web/src/features/captures/components/CaptureThumb.tsx
'use client';
import type { JobEntry } from '../lib/group-captures';

const REASON_LABEL: Record<string, string> = {
  CAMERA_OFF: '📷 카메라 꺼짐',
  CAPTURE_FAILED: '⚠ 캡쳐 실패',
  UPLOAD_FAILED: '⚠ 업로드 실패',
};

function fmtTime(iso?: string): string {
  if (!iso) return '';
  const kst = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  return kst.toISOString().slice(0, 19).replace('T', ' ');
}

export function CaptureThumb({ index, entry, onOpen }: { index: number; entry: JobEntry; onOpen?: (captureId: string) => void }) {
  const captured = entry.status === 'captured';
  return (
    <div className="relative aspect-[16/10] overflow-hidden rounded-md bg-zinc-800">
      {captured && entry.captureId ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/v1/camera-captures/${entry.captureId}/image`}
          alt={entry.name}
          className="h-full w-full cursor-pointer object-cover"
          onClick={() => entry.captureId && onOpen?.(entry.captureId)}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-xs text-zinc-400">
          {entry.status === 'skipped' ? REASON_LABEL[entry.reason ?? ''] : '무응답'}
        </div>
      )}
      <div className="absolute inset-x-0 top-0 flex justify-between bg-black/55 px-1.5 py-0.5 text-[10px] text-white">
        <span className="truncate">{index} {entry.name}</span>
        <span>{captured ? '✓' : entry.status === 'skipped' ? '✗' : '–'}</span>
      </div>
      <div className="absolute inset-x-0 bottom-0 bg-black/55 px-1.5 py-0.5 text-[9px] text-zinc-200">
        {captured ? fmtTime(entry.capturedAt) : entry.status === 'skipped' ? '스킵' : ''}
      </div>
    </div>
  );
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/features/captures/components/__tests__/CaptureThumb.test.tsx`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/captures/components/CaptureThumb.tsx apps/web/src/features/captures/components/__tests__/CaptureThumb.test.tsx
git commit -m "feat(capture): 썸네일 오버레이 컴포넌트(이름·시각·상태)"
```

### Task 10: fetch 훅 + 모니터 본문(CaptureMonitor)

**Files:**
- Create: `apps/web/src/features/captures/hooks/useCaptures.ts`
- Create: `apps/web/src/features/captures/components/CaptureMonitor.tsx`

- [ ] **Step 1: fetch 훅 구현**

```typescript
// apps/web/src/features/captures/hooks/useCaptures.ts
'use client';
import { useEffect, useState } from 'react';
import type { JobGroup, RosterMember } from '../lib/group-captures';

export interface CapturesData { jobs: JobGroup[]; roster: RosterMember[]; }

/** baseUrl 예: `/api/v1/classes/c-1/captures` (web) 또는 어드민 프록시 경로. */
export function useCaptures(baseUrl: string, date: string) {
  const [data, setData] = useState<CapturesData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(false);
    fetch(`${baseUrl}?date=${date}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j: { data: CapturesData }) => { if (!cancelled) setData(j.data); })
      .catch(() => { if (!cancelled) setError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [baseUrl, date]);
  return { data, loading, error };
}
```

- [ ] **Step 2: CaptureMonitor 구현 (탭·필터·그리드)**

```tsx
// apps/web/src/features/captures/components/CaptureMonitor.tsx
'use client';
import { useMemo, useState } from 'react';
import { useCaptures } from '../hooks/useCaptures';
import { CaptureThumb } from './CaptureThumb';

function todayKst(): string {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

/** baseUrl: 조회 API 경로. downloadUrl: 다운로드 API 경로(없으면 버튼 숨김). */
export function CaptureMonitor({ baseUrl, downloadUrl }: { baseUrl: string; downloadUrl?: string }) {
  const [date, setDate] = useState(todayKst());
  const [tab, setTab] = useState<'slot' | 'user'>('slot');
  const [exclude, setExclude] = useState('');
  const { data, loading, error } = useCaptures(baseUrl, date);

  const excludeSet = useMemo(
    () => new Set(exclude.split(/\s+/).map((s) => s.trim()).filter(Boolean)),
    [exclude],
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-[#202225] px-4 py-3">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
          className="rounded bg-[#2c2e35] px-2 py-1 text-sm text-white" />
        <div className="flex gap-1">
          <button onClick={() => setTab('slot')} className={`rounded px-3 py-1 text-sm ${tab === 'slot' ? 'bg-orange-600/20 text-orange-200' : 'text-zinc-400'}`}>시간대</button>
          <button onClick={() => setTab('user')} className={`rounded px-3 py-1 text-sm ${tab === 'user' ? 'bg-orange-600/20 text-orange-200' : 'text-zinc-400'}`}>학생</button>
        </div>
        <input value={exclude} onChange={(e) => setExclude(e.target.value)} placeholder="제외할 사용자명 (스페이스 구분)"
          className="ml-auto w-64 rounded bg-[#2c2e35] px-2 py-1 text-sm text-white placeholder-zinc-600" />
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {loading && <p className="text-sm text-zinc-400">불러오는 중…</p>}
        {error && <p className="text-sm text-red-400">불러오지 못했습니다.</p>}
        {data && tab === 'slot' && data.jobs.map((job) => (
          <div key={job.jobId} className="mb-4 rounded-lg bg-[#26282d] p-3">
            <div className="mb-2 flex items-center justify-between text-sm font-semibold text-white">
              <span>{job.jobId.slice(-4, -2)}:{job.jobId.slice(-2)} · 캡쳐 {job.summary.captured} / 스킵 {job.summary.skipped} / 무응답 {job.summary.noResponse}</span>
              {downloadUrl && (
                <a href={`${downloadUrl}?jobId=${job.jobId}`} className="rounded bg-orange-600/80 px-2 py-1 text-xs text-white">파일로 다운로드</a>
              )}
            </div>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8">
              {job.entries.filter((e) => !excludeSet.has(e.name)).map((e, i) => (
                <CaptureThumb key={e.userId} index={i + 1} entry={e} />
              ))}
            </div>
          </div>
        ))}
        {data && tab === 'user' && data.roster.filter((m) => !excludeSet.has(m.name)).map((m) => (
          <div key={m.userId} className="mb-3">
            <div className="mb-1 text-sm font-medium text-zinc-200">{m.name}</div>
            <div className="flex gap-2 overflow-x-auto">
              {data.jobs.map((job) => {
                const e = job.entries.find((x) => x.userId === m.userId);
                return e ? <div key={job.jobId} className="w-28 shrink-0"><CaptureThumb index={0} entry={e} /></div> : null;
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 3: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: Done

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/captures/hooks apps/web/src/features/captures/components/CaptureMonitor.tsx
git commit -m "feat(capture): 모니터 본문(시간대/학생 탭·제외필터·다운로드)"
```

### Task 11: 클래스 매니저 페이지 + 사이드바 진입

**Files:**
- Create: `apps/web/src/app/(app)/c/[classId]/captures/page.tsx`
- Modify: `apps/web/src/components/layout/sidebars/ChatSidebar.tsx`

- [ ] **Step 1: 페이지 구현 (매니저 게이트)**

```tsx
// apps/web/src/app/(app)/c/[classId]/captures/page.tsx
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { canViewCaptures } from '@/lib/capture-access';
import { CaptureMonitor } from '@/features/captures/components/CaptureMonitor';

export default async function CapturesPage({ params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (!(await canViewCaptures(session.user, classId))) redirect(`/c/${classId}/chat`);

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-12 items-center border-b border-[#202225] px-4 text-sm font-semibold text-white">📸 캡쳐 모니터링</div>
      <div className="min-h-0 flex-1">
        <CaptureMonitor
          baseUrl={`/api/v1/classes/${classId}/captures`}
          downloadUrl={`/api/v1/classes/${classId}/captures/download`}
        />
      </div>
    </div>
  );
}
```

- [ ] **Step 2: 사이드바 진입 추가 (매니저 한정)**

`ChatSidebar.tsx`에서 "강의 입장" 버튼 근처(상단 액션 영역)에 매니저 전용 링크 추가. 기존 `isManagementRole(userRole)` 가드(`ChatSidebar.tsx:179` 참조)를 재사용:

```tsx
{(userRole === 'ADMIN' || isManagementRole(userRole)) && (
  <a href={`/c/${classId}/captures`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-zinc-400 hover:bg-zinc-700/50 hover:text-zinc-200">
    📸 캡쳐 모니터링
  </a>
)}
```
(정확한 위치: "강의 입장" 버튼을 렌더하는 블록 바로 아래. `classId`가 해당 컴포넌트 scope에 있는지 확인하고, 없으면 props/useParams로 가져온다.)

- [ ] **Step 3: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: Done, 0 errors

- [ ] **Step 4: 런타임 확인 (run 스킬 또는 dev)**

dev에서 매니저 계정으로 `/c/<classId>/captures` 접속 → 헤더·날짜 선택·탭·그리드 렌더 확인. 학생 계정으로 접속 시 chat으로 redirect 확인.

- [ ] **Step 5: 커밋**

```bash
git add "apps/web/src/app/(app)/c/[classId]/captures" apps/web/src/components/layout/sidebars/ChatSidebar.tsx
git commit -m "feat(capture): 클래스 매니저 캡쳐 모니터링 페이지 + 사이드바 진입"
```

---

## Phase 5 — 어드민 횡단

### Task 12: 어드민 조회 API (전 클래스)

**Files:**
- Create: `apps/web/src/app/api/v1/admin/captures/route.ts`
- Test: `apps/web/src/app/api/v1/admin/captures/__tests__/route.test.ts`

> 참고: 어드민 앱(`apps/admin`)은 web API를 basePath로 호출한다. 이미지/다운로드는 Task 7·8 엔드포인트를 그대로 재사용(canViewCaptures가 ADMIN 허용). 본 Task는 "classId 지정 + ADMIN 게이트" 조회만 추가.

- [ ] **Step 1: 실패 테스트 작성**

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: { capture: { findMany: vi.fn() }, captureSkip: { findMany: vi.fn() }, enrollment: { findMany: vi.fn() } },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
import { GET } from '../route';
function req(qs: string) { return new Request(`http://x/api/v1/admin/captures?${qs}`); }

describe('GET admin captures', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'a', role: 'ADMIN' } });
    mockPrisma.capture.findMany.mockResolvedValue([]);
    mockPrisma.captureSkip.findMany.mockResolvedValue([]);
    mockPrisma.enrollment.findMany.mockResolvedValue([]);
  });
  it('ADMIN + classId + date → 200', async () => {
    expect((await GET(req('classId=c-1&date=2026-05-26'))).status).toBe(200);
  });
  it('비ADMIN → 403', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u', role: 'USER' } });
    expect((await GET(req('classId=c-1&date=2026-05-26'))).status).toBe(403);
  });
  it('classId 누락 → 400', async () => {
    expect((await GET(req('date=2026-05-26'))).status).toBe(400);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/app/api/v1/admin/captures/__tests__/route.test.ts`
Expected: FAIL

- [ ] **Step 3: 구현** (Task 6의 조회 로직 재사용, 게이트만 ADMIN + classId 쿼리)

```typescript
// apps/web/src/app/api/v1/admin/captures/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { groupByJob, type CaptureRow, type SkipRow, type RosterMember } from '@/features/captures/lib/group-captures';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SAFE = /^[A-Za-z0-9_-]{1,64}$/;

export async function GET(req: NextRequest): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, { status: 401 });
  if (session.user.role !== 'ADMIN') return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'x' } }, { status: 403 });

  const classId = req.nextUrl.searchParams.get('classId');
  const date = req.nextUrl.searchParams.get('date');
  if (!classId || !SAFE.test(classId)) return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'classId required' } }, { status: 400 });
  if (!date || !DATE_RE.test(date)) return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'date required' } }, { status: 400 });

  const start = new Date(`${date}T00:00:00+09:00`);
  const end = new Date(`${date}T24:00:00+09:00`);
  const [captures, skips, enrollments] = await Promise.all([
    prisma.capture.findMany({ where: { classId, capturedAt: { gte: start, lt: end } }, select: { id: true, userId: true, jobId: true, capturedAt: true }, orderBy: { capturedAt: 'asc' } }),
    prisma.captureSkip.findMany({ where: { classId, capturedAt: { gte: start, lt: end } }, select: { userId: true, jobId: true, reason: true, capturedAt: true } }),
    prisma.enrollment.findMany({ where: { classId }, select: { userId: true, user: { select: { name: true } } } }),
  ]);
  const roster: RosterMember[] = enrollments.map((e) => ({ userId: e.userId, name: e.user.name }));
  const capRows: CaptureRow[] = captures.map((c) => ({ id: c.id, userId: c.userId, jobId: c.jobId, capturedAt: c.capturedAt.toISOString() }));
  const skipRows: SkipRow[] = skips.map((s) => ({ userId: s.userId, jobId: s.jobId, reason: s.reason, capturedAt: s.capturedAt.toISOString() }));
  return NextResponse.json({ data: { jobs: groupByJob(capRows, skipRows, roster), roster } });
}
```

- [ ] **Step 4: 통과 확인 + 커밋**

Run: `pnpm --filter @campfire/web exec vitest run src/app/api/v1/admin/captures/__tests__/route.test.ts`
Expected: PASS (3 tests)
```bash
git add apps/web/src/app/api/v1/admin/captures
git commit -m "feat(capture): 어드민 전 클래스 캡쳐 조회 API(ADMIN 게이트)"
```

### Task 13: 어드민 페이지 + nav

**Files:**
- Create: `apps/admin/src/app/captures/page.tsx`
- Modify: `apps/admin/src/components/AdminSidebar.tsx`

- [ ] **Step 1: 클래스 선택 + CaptureMonitor 재사용 페이지**

> `CaptureMonitor`/`CaptureThumb`/`useCaptures`/`group-captures`를 `packages/shared` 또는 admin에서 import 가능한 위치로 옮길지 결정. 가장 단순: admin에 동일 컴포넌트를 복제하지 말고, **admin 페이지에서 web의 컴포넌트를 상대 경로로 import할 수 없으므로**, `CaptureMonitor`를 `packages/ui`(있으면) 또는 admin 내 복제. 본 프로젝트 구조 확인 후 결정(아래 Step 1a).

- [ ] **Step 1a: 컴포넌트 공유 위치 결정**

Run: `ls packages/` — 공용 UI 패키지가 있으면 거기로 `captures` 컴포넌트를 옮기고 web/admin 양쪽에서 import. 없으면 admin에 `apps/admin/src/features/captures/`로 컴포넌트 복제(클래스 선택 드롭다운만 추가). 결정 사항을 커밋 메시지에 기록.

- [ ] **Step 2: 어드민 페이지 (클래스 드롭다운 + 모니터)**

```tsx
// apps/admin/src/app/captures/page.tsx
'use client';
import { useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { CaptureMonitor } from '@/features/captures/components/CaptureMonitor'; // Step 1a 결정 경로

export default function AdminCapturesPage() {
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [classId, setClassId] = useState('');
  useEffect(() => {
    fetch('/api/v1/admin/classes').then((r) => r.json()).then((j) => {
      const list = (j.data ?? j.classes ?? []) as { id: string; name: string }[];
      setClasses(list);
      if (list[0]) setClassId(list[0].id);
    }).catch(() => {});
  }, []);
  return (
    <div className="flex h-screen">
      <AdminSidebar active="captures" />
      <main className="flex flex-1 flex-col">
        <div className="flex items-center gap-3 border-b border-zinc-800 px-4 py-3">
          <h1 className="text-base font-semibold text-white">📸 캡쳐 모니터링</h1>
          <select value={classId} onChange={(e) => setClassId(e.target.value)} className="rounded bg-zinc-800 px-2 py-1 text-sm text-white">
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="min-h-0 flex-1">
          {classId && <CaptureMonitor baseUrl={`/api/v1/admin/captures&classId=${classId}`.replace('&', '?')} downloadUrl={`/api/v1/classes/${classId}/captures/download`} />}
        </div>
      </main>
    </div>
  );
}
```
> 주의: `useCaptures`가 `${baseUrl}?date=` 를 붙이므로, 어드민은 baseUrl에 classId가 이미 쿼리로 들어가야 한다. `useCaptures`를 querystring 병합 가능하게 살짝 보완하거나, admin 전용으로 `?classId=X&date=Y` 형태를 만들도록 baseUrl 규칙을 정한다(Step 2a).

- [ ] **Step 2a: useCaptures가 추가 쿼리와 공존하도록 보완**

`useCaptures`의 fetch를 `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}date=${date}` 로 수정. (web `baseUrl`은 쿼리 없음, admin은 `?classId=` 포함 → 둘 다 정상.)

- [ ] **Step 3: AdminSidebar nav 추가**

`AdminSidebar.tsx`의 `NAV_ITEMS`에 추가(적절한 아이콘 import):
```tsx
  { id: 'captures', label: '캡쳐 모니터링', href: '/captures', icon: Camera, badge: 0 },
```

- [ ] **Step 4: typecheck (web + admin) + 커밋**

Run: `pnpm --filter @campfire/web --filter @campfire/admin typecheck`
Expected: Done
```bash
git add apps/admin/src/app/captures apps/admin/src/components/AdminSidebar.tsx apps/web/src/features/captures/hooks/useCaptures.ts
git commit -m "feat(capture): 어드민 횡단 캡쳐 모니터링 페이지 + nav"
```

---

## Phase 6 — 최종 검증

### Task 14: 전체 검증 & 통합 확인

- [ ] **Step 1: 전체 verify**

Run: `pnpm verify`
Expected: lint + typecheck + test 통과(기존 실패 3건 외 신규 테스트 모두 통과).

- [ ] **Step 2: 도메인 audit (있으면)**

Run: `bash scripts/audit/run.sh camera 2>/dev/null || echo "audit skip"`

- [ ] **Step 3: 런타임 스모크 (run/verify 스킬)**

dev 또는 운영 QA로: 매니저 계정 `/c/<classId>/captures` → 시간대/학생 탭·이미지 로드·다운로드. 어드민 `/captures` → 클래스 선택·동일 동작. 학생 계정 접근 차단 확인.
카메라 모달: 카메라 끈 채 캡쳐 트리거(또는 `setPendingCaptureModal` 강제 호출) → 모달 표시 → "카메라 켜기"로 채팅/룸 카메라 ON, "넘어가기"로 스킵 기록 확인. **멀티 디바이스**: 한 기기 카메라 ON + 다른 기기 OFF → OFF 기기에 모달 안 뜨는지 확인(status=captured).

- [ ] **Step 4: WORKLOG 갱신 + ESCALATION 마이그레이션 승인 항목 확인**

`WORKLOG.md`에 작업 기록. Task 1 마이그레이션은 owner 승인 후 deploy에서 적용됨을 명시.

---

## Self-Review 결과 (작성자 점검)
- **Spec 커버리지:** 스킵로깅(Task 3·4), 데이터모델(1), 조회(6), 이미지프록시(7), 다운로드(8), 오버레이(9), 시간대/학생 뷰(10·11), 제외필터(10), 어드민 횡단(12·13). 얼굴인식 제외·nullable 예약(1). **카메라 켜기 모달(§4-A): status 엔드포인트(Task 3b), 카메라 OFF 흐름(Task 4), 모달 컴포넌트+AppShell 마운트(Task 4b), 채팅/룸 카메라 켜기 핸들러(Task 4c)** — 모두 매핑됨.
- **Placeholder:** 없음(모든 코드 스텝에 실제 코드). Task 4c Step2(VoiceRoom 카메라 publish 가능 여부)·Task 11 Step2·13 Step1a는 코드베이스 구조 확인 후 위치/fallback 결정이 필요한 지점이라 명시적 분기로 표기.
- **타입 일관성:** `JobEntry`/`JobGroup`/`CaptureRow`/`SkipRow`/`RosterMember`가 group-captures에서 정의되고 API·컴포넌트에서 동일 사용. `canViewCaptures(user, classId)` 시그니처 일관. `pendingCaptureModal: { jobId, classId } | null`이 store·useCameraCapture·CameraPromptModal에서 동일 형태.
- **멀티 디바이스:** `(userId, jobId)` 유니크 기반 status 체크로 다른 기기 캡쳐 시 모달·스킵 모두 억제. 유예 6초로 업로드 지연 흡수.
