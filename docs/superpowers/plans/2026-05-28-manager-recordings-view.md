# 매니저용 클래스 녹화 보기 (읽기 전용) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 클래스 매니저(+ADMIN)가 캠프파이어 웹의 모니터링 화면에서 자기 클래스 녹화를 목록·재생·다운로드(읽기 전용)할 수 있게 한다.

**Architecture:** 기존 캡쳐 모니터링 화면(`/c/{classId}/captures`)을 탭 래퍼(`ClassMonitoringView`)로 감싸 `[캡쳐 모니터링][녹화]` 탭을 두고, 녹화 탭은 신규 `RecordingsView`가 클래스 스코프 web API(`/api/v1/classes/{classId}/recordings`)에서 목록·presigned 다운로드 URL을 받아 표시한다. 어드민 앱·녹화 파이프라인·DB 스키마는 변경하지 않는다.

**Tech Stack:** Next.js 14 App Router, React, TypeScript, Prisma(PostgreSQL), `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`(OCI Object Storage S3 호환), vitest + @testing-library/react.

**Spec:** `docs/superpowers/specs/2026-05-28-manager-recordings-view-design.md`

---

## 파일 구조

- **Create**
  - `apps/web/src/lib/recording-access.ts` — `canViewRecordings(user, classId)` 권한 게이트(MANAGER+ADMIN).
  - `apps/web/src/lib/recording-download.ts` — OCI presigned URL 발급 헬퍼.
  - `apps/web/src/features/recordings/_lib.ts` (+ `_lib.test.ts`) — 순수 표시 헬퍼(상태/시간/용량/playable) + `RecordingListItem` 타입.
  - `apps/web/src/app/api/v1/classes/[classId]/recordings/route.ts` (+ `__tests__/route.test.ts`) — 목록 GET.
  - `apps/web/src/app/api/v1/classes/[classId]/recordings/[id]/download/route.ts` (+ `__tests__/route.test.ts`) — presigned 다운로드 GET.
  - `apps/web/src/features/recordings/hooks/useRecordings.ts` — 목록 fetch 훅.
  - `apps/web/src/features/recordings/components/RecordingsView.tsx` — 녹화 탭 UI.
  - `apps/web/src/features/recordings/components/ClassMonitoringView.tsx` — 탭 래퍼.
- **Modify**
  - `apps/web/package.json` — `@aws-sdk/s3-request-presigner` 의존성 추가.
  - `apps/web/src/components/layout/AppShell.tsx` — `capturesActive` 렌더를 `ClassMonitoringView`로 교체.
  - `apps/web/src/components/layout/ProfileFooter.tsx` — Monitor 아이콘 라벨 "클래스 모니터링"으로 일반화.

각 Task는 독립 커밋. 순수 로직(`_lib`)·API 라우트는 TDD(라우트는 prisma/auth/env/S3를 mock해 DB 불필요). 컴포넌트는 완전 코드 + typecheck/lint, 런타임은 배포 후 chrome-devtools.

---

## Task 1: 권한 게이트 `canViewRecordings`

**Files:**
- Create: `apps/web/src/lib/recording-access.ts`

캡쳐와 동일 역할셋(ADMIN 전역 또는 클래스 management role=MANAGER). `capture-access.ts`를 그대로 미러. DB 의존이라 단위테스트 대신 typecheck + 후속 라우트 테스트(mock)에서 검증.

- [ ] **Step 1: 구현 작성**

```ts
import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';

/** 녹화 열람 권한: 시스템 ADMIN 또는 해당 클래스의 management role(매니저). 캡쳐와 동일 게이트. */
export async function canViewRecordings(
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

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/lib/recording-access.ts
git commit -m "feat(recordings): 매니저 녹화 열람 권한 게이트 canViewRecordings 추가"
```

---

## Task 2: 표시 헬퍼 `_lib.ts` (TDD)

**Files:**
- Create: `apps/web/src/features/recordings/_lib.ts`
- Test: `apps/web/src/features/recordings/_lib.test.ts`

어드민 `recordings/_lib.ts`의 표시 로직 중 매니저 화면에 필요한 순수 함수만 web 피처 로컬로 옮긴다(별도 앱이라 직접 import 불가). 매니저는 삭제/abort가 없으므로 `isInFlight`·`getStatusSuffix`·`buildRecordingsListUrl`은 제외.

- [ ] **Step 1: 실패하는 테스트 작성**

`apps/web/src/features/recordings/_lib.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import {
  getStatusMeta,
  formatFileSize,
  formatDurationMs,
  isPlayable,
} from './_lib';

describe('getStatusMeta', () => {
  it('COMPLETED는 완료 라벨', () => {
    expect(getStatusMeta('COMPLETED').text).toBe('완료');
  });
  it('ACTIVE는 녹화 중 라벨', () => {
    expect(getStatusMeta('ACTIVE').text).toBe('녹화 중');
  });
});

describe('formatFileSize', () => {
  it('null이면 em-dash', () => {
    expect(formatFileSize(null)).toBe('—');
  });
  it('1.5MB', () => {
    expect(formatFileSize(String(1024 * 1024 * 1.5))).toBe('1.5 MB');
  });
  it('비정상 값은 em-dash', () => {
    expect(formatFileSize('abc')).toBe('—');
  });
});

describe('formatDurationMs', () => {
  it('null/0은 em-dash', () => {
    expect(formatDurationMs(null)).toBe('—');
    expect(formatDurationMs(0)).toBe('—');
  });
  it('1시간 초과는 h:mm:ss', () => {
    expect(formatDurationMs((3661) * 1000)).toBe('1:01:01');
  });
  it('1시간 미만은 m:ss', () => {
    expect(formatDurationMs(65 * 1000)).toBe('1:05');
  });
});

describe('isPlayable', () => {
  it('COMPLETED + fileKey면 재생 가능', () => {
    expect(isPlayable('COMPLETED', true)).toBe(true);
  });
  it('COMPLETED라도 파일 없으면 불가', () => {
    expect(isPlayable('COMPLETED', false)).toBe(false);
  });
  it('진행 중은 불가', () => {
    expect(isPlayable('ACTIVE', true)).toBe(false);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test src/features/recordings/_lib`
Expected: FAIL — `./_lib` 모듈/함수 미존재.

- [ ] **Step 3: `_lib.ts` 구현**

```ts
// 매니저 녹화 보기 표시 헬퍼. 순수 함수만 — 단위테스트 대상.
// 어드민 recordings/_lib.ts의 표시 로직 중 읽기 전용 화면에 필요한 부분만 미러.

export type RecordingStatus =
  | 'STARTING'
  | 'ACTIVE'
  | 'ENDING'
  | 'COMPLETED'
  | 'FAILED'
  | 'ABORTED';

export interface RecordingStatusMeta {
  text: string;
  className: string;
}

/** API 응답 data.recordings[] 1건. fileKey 원문은 노출하지 않고 playable boolean으로 대체. */
export interface RecordingListItem {
  id: string;
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  status: RecordingStatus;
  fileSize: string | null;
  errorReason: string | null;
  playable: boolean;
}

export const STATUS_LABEL: Record<RecordingStatus, RecordingStatusMeta> = {
  STARTING: { text: '시작 중', className: 'bg-zinc-700/40 text-zinc-300' },
  ACTIVE: { text: '녹화 중', className: 'bg-red-900/40 text-red-300 animate-pulse' },
  ENDING: { text: '종료 중', className: 'bg-zinc-700/40 text-zinc-300' },
  COMPLETED: { text: '완료', className: 'bg-emerald-900/40 text-emerald-300' },
  FAILED: { text: '실패', className: 'bg-amber-900/40 text-amber-300' },
  ABORTED: { text: '응급 정지', className: 'bg-orange-900/40 text-orange-300' },
};

export function getStatusMeta(status: RecordingStatus): RecordingStatusMeta {
  return STATUS_LABEL[status];
}

export function formatFileSize(raw: string | null): string {
  if (!raw) return '—';
  const bytes = Number(raw);
  if (!Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function formatDurationMs(ms: number | null): string {
  if (!ms || ms <= 0) return '—';
  const seconds = Math.floor(ms / 1000);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** "5월 9일 오후 3:30" — 클라이언트 로컬(KST) 기준. */
export function formatStartedAt(iso: string): string {
  const d = new Date(iso);
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const ampm = hours < 12 ? '오전' : '오후';
  const displayHour = hours % 12 || 12;
  return `${month}월 ${day}일 ${ampm} ${displayHour}:${minutes}`;
}

/** 재생 가능 = 완료(또는 응급정지)되어 파일이 저장된 녹화. */
export function isPlayable(status: RecordingStatus, hasFile: boolean): boolean {
  return (status === 'COMPLETED' || status === 'ABORTED') && hasFile;
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test src/features/recordings/_lib`
Expected: PASS (전부).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/recordings/_lib.ts apps/web/src/features/recordings/_lib.test.ts
git commit -m "feat(recordings): 표시 헬퍼·RecordingListItem 타입 추가 (TDD)"
```

---

## Task 3: presigned 다운로드 헬퍼 + 의존성 추가

**Files:**
- Modify: `apps/web/package.json` (의존성)
- Create: `apps/web/src/lib/recording-download.ts`

web에는 `@aws-sdk/client-s3`만 있고 presigner가 없다(admin엔 있음). presigner 추가 후 OCI presigned URL 헬퍼 작성. `env.oci`(config 모듈)와 dynamic import는 기존 captures download 라우트 패턴을 그대로 따른다.

- [ ] **Step 1: presigner 의존성 추가**

Run: `pnpm --filter @campfire/web add @aws-sdk/s3-request-presigner`
Expected: `apps/web/package.json`에 `@aws-sdk/s3-request-presigner` 추가, 설치 성공.

- [ ] **Step 2: 헬퍼 구현**

`apps/web/src/lib/recording-download.ts`:

```ts
import { env } from '@/lib/env';

/**
 * 녹화 파일(OCI Object Storage)의 presigned 다운로드 URL(15분) 발급.
 * captures download 라우트와 동일하게 env.oci(config 모듈) + dynamic import 사용.
 */
export async function getRecordingDownloadUrl(fileKey: string): Promise<string> {
  const { S3Client, GetObjectCommand } = await import('@aws-sdk/client-s3');
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
  const s3 = new S3Client({
    region: env.oci.region,
    endpoint: `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`,
    forcePathStyle: true,
    credentials: { accessKeyId: env.oci.accessKey, secretAccessKey: env.oci.secretKey },
  });
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: env.oci.bucket, Key: fileKey }), { expiresIn: 900 });
}
```

- [ ] **Step 3: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0.

- [ ] **Step 4: Commit**

```bash
# 워크트리/리포 루트에서 실행 (lockfile은 루트에 있음)
git add apps/web/package.json pnpm-lock.yaml apps/web/src/lib/recording-download.ts
git commit -m "feat(recordings): OCI presigned 다운로드 URL 헬퍼 + presigner 의존성 추가"
```

---

## Task 4: 목록 API `GET /api/v1/classes/[classId]/recordings` (TDD)

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/recordings/route.ts`
- Test: `apps/web/src/app/api/v1/classes/[classId]/recordings/__tests__/route.test.ts`

해당 classId 녹화 목록(최신순, 최대 100건). `fileKey` 원문 미노출 — `playable` boolean으로 대체. 라우트 테스트는 auth/prisma/recording-access를 mock해 DB 없이 검증.

- [ ] **Step 1: 실패하는 테스트 작성**

`apps/web/src/app/api/v1/classes/[classId]/recordings/__tests__/route.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma, mockCanView } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: { recording: { findMany: vi.fn() } },
  mockCanView: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/recording-access', () => ({ canViewRecordings: mockCanView }));
import { GET } from '../route';

function ctx() { return { params: Promise.resolve({ classId: 'c-1' }) }; }

describe('GET class recordings', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'm-1', role: 'USER' } });
    mockCanView.mockResolvedValue(true);
    mockPrisma.recording.findMany.mockResolvedValue([
      {
        id: 'r-1', startedAt: new Date('2026-05-28T05:00:00Z'), endedAt: new Date('2026-05-28T06:00:00Z'),
        durationMs: 3600000, status: 'COMPLETED', fileKey: 'recordings/c-1/x.mp4', fileSize: BigInt(123), errorReason: null,
      },
      {
        id: 'r-2', startedAt: new Date('2026-05-28T04:00:00Z'), endedAt: null,
        durationMs: null, status: 'ACTIVE', fileKey: null, fileSize: null, errorReason: null,
      },
    ]);
  });

  it('미인증이면 401', async () => {
    mockAuth.mockResolvedValue(null);
    expect((await GET(new Request('http://x'), ctx())).status).toBe(401);
  });

  it('권한 없으면 403', async () => {
    mockCanView.mockResolvedValue(false);
    expect((await GET(new Request('http://x'), ctx())).status).toBe(403);
  });

  it('해당 classId로만 조회', async () => {
    await GET(new Request('http://x'), ctx());
    expect(mockPrisma.recording.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { classId: 'c-1' } }),
    );
  });

  it('playable 계산 + fileKey 미노출', async () => {
    const res = await GET(new Request('http://x'), ctx());
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.recordings[0]).toMatchObject({ id: 'r-1', status: 'COMPLETED', playable: true, fileSize: '123' });
    expect(json.data.recordings[0]).not.toHaveProperty('fileKey');
    expect(json.data.recordings[1]).toMatchObject({ id: 'r-2', status: 'ACTIVE', playable: false });
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test src/app/api/v1/classes/\[classId\]/recordings`
Expected: FAIL — `../route` 미존재.

- [ ] **Step 3: 라우트 구현**

`apps/web/src/app/api/v1/classes/[classId]/recordings/route.ts`:

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canViewRecordings } from '@/lib/recording-access';
import { isPlayable } from '@/features/recordings/_lib';

const LIST_LIMIT = 100;

export async function GET(_req: Request, { params }: { params: Promise<{ classId: string }> }): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  if (!(await canViewRecordings(session.user, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'No access' } }, { status: 403 });
  }

  const rows = await prisma.recording.findMany({
    where: { classId },
    orderBy: { startedAt: 'desc' },
    take: LIST_LIMIT,
    select: {
      id: true, startedAt: true, endedAt: true, durationMs: true,
      status: true, fileKey: true, fileSize: true, errorReason: true,
    },
  });

  const recordings = rows.map((r) => ({
    id: r.id,
    startedAt: r.startedAt.toISOString(),
    endedAt: r.endedAt?.toISOString() ?? null,
    durationMs: r.durationMs,
    status: r.status,
    fileSize: r.fileSize?.toString() ?? null,
    errorReason: r.errorReason,
    playable: isPlayable(r.status, !!r.fileKey),
  }));

  return NextResponse.json({ data: { recordings } });
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test src/app/api/v1/classes/\[classId\]/recordings`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/api/v1/classes/\[classId\]/recordings/route.ts apps/web/src/app/api/v1/classes/\[classId\]/recordings/__tests__/route.test.ts
git commit -m "feat(recordings): 클래스 녹화 목록 API (매니저 스코프, TDD)"
```

---

## Task 5: 다운로드 API `GET .../recordings/[id]/download` (TDD)

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/recordings/[id]/download/route.ts`
- Test: `apps/web/src/app/api/v1/classes/[classId]/recordings/[id]/download/__tests__/route.test.ts`

presigned URL 발급. classId 일치 검증(타 클래스 id 차단) + 재생 가능 상태 확인. presign 헬퍼는 mock.

- [ ] **Step 1: 실패하는 테스트 작성**

`apps/web/src/app/api/v1/classes/[classId]/recordings/[id]/download/__tests__/route.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma, mockCanView, mockGetUrl } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: { recording: { findUnique: vi.fn() } },
  mockCanView: vi.fn(),
  mockGetUrl: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/recording-access', () => ({ canViewRecordings: mockCanView }));
vi.mock('@/lib/recording-download', () => ({ getRecordingDownloadUrl: mockGetUrl }));
import { GET } from '../route';

function ctx() { return { params: Promise.resolve({ classId: 'c-1', id: 'r-1' }) }; }

describe('GET recording download', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'm-1', role: 'USER' } });
    mockCanView.mockResolvedValue(true);
    mockGetUrl.mockResolvedValue('https://signed.example/x.mp4');
    mockPrisma.recording.findUnique.mockResolvedValue({
      id: 'r-1', classId: 'c-1', status: 'COMPLETED', fileKey: 'recordings/c-1/x.mp4',
    });
  });

  it('권한 없으면 403', async () => {
    mockCanView.mockResolvedValue(false);
    expect((await GET(new Request('http://x'), ctx())).status).toBe(403);
  });

  it('다른 클래스 녹화면 404', async () => {
    mockPrisma.recording.findUnique.mockResolvedValue({ id: 'r-1', classId: 'OTHER', status: 'COMPLETED', fileKey: 'k' });
    expect((await GET(new Request('http://x'), ctx())).status).toBe(404);
  });

  it('없으면 404', async () => {
    mockPrisma.recording.findUnique.mockResolvedValue(null);
    expect((await GET(new Request('http://x'), ctx())).status).toBe(404);
  });

  it('재생 불가 상태면 409', async () => {
    mockPrisma.recording.findUnique.mockResolvedValue({ id: 'r-1', classId: 'c-1', status: 'ACTIVE', fileKey: null });
    expect((await GET(new Request('http://x'), ctx())).status).toBe(409);
  });

  it('정상이면 presigned url 반환', async () => {
    const res = await GET(new Request('http://x'), ctx());
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.url).toBe('https://signed.example/x.mp4');
    expect(mockGetUrl).toHaveBeenCalledWith('recordings/c-1/x.mp4');
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test src/app/api/v1/classes/\[classId\]/recordings/\[id\]/download`
Expected: FAIL — `../route` 미존재.

- [ ] **Step 3: 라우트 구현**

`apps/web/src/app/api/v1/classes/[classId]/recordings/[id]/download/route.ts`:

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canViewRecordings } from '@/lib/recording-access';
import { getRecordingDownloadUrl } from '@/lib/recording-download';
import { isPlayable } from '@/features/recordings/_lib';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ classId: string; id: string }> },
): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId, id } = await params;
  if (!(await canViewRecordings(session.user, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'No access' } }, { status: 403 });
  }

  const recording = await prisma.recording.findUnique({
    where: { id },
    select: { id: true, classId: true, status: true, fileKey: true },
  });
  // classId 불일치/부재는 모두 404 — 존재 은닉(타 클래스 id 끼워넣기 차단).
  if (!recording || recording.classId !== classId) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Recording not found' } }, { status: 404 });
  }
  if (!isPlayable(recording.status, !!recording.fileKey) || !recording.fileKey) {
    return NextResponse.json({ error: { code: 'NOT_PLAYABLE', message: '재생 가능한 파일이 없습니다' } }, { status: 409 });
  }

  const url = await getRecordingDownloadUrl(recording.fileKey);
  return NextResponse.json({ data: { url, expiresIn: 900 } });
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test src/app/api/v1/classes/\[classId\]/recordings/\[id\]/download`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/api/v1/classes/\[classId\]/recordings/\[id\]/download/route.ts apps/web/src/app/api/v1/classes/\[classId\]/recordings/\[id\]/download/__tests__/route.test.ts
git commit -m "feat(recordings): 녹화 presigned 다운로드 API (classId 검증, TDD)"
```

---

## Task 6: `useRecordings` 훅 + `RecordingsView` 컴포넌트

**Files:**
- Create: `apps/web/src/features/recordings/hooks/useRecordings.ts`
- Create: `apps/web/src/features/recordings/components/RecordingsView.tsx`

녹화 탭 UI. 목록 fetch → 표(시작시각/상태/재생시간/크기/액션). 재생은 presigned URL을 받아 `<video>` 모달, 다운로드는 같은 URL로 새 탭/받기. 삭제·중지 없음.

- [ ] **Step 1: `useRecordings` 훅 작성**

`apps/web/src/features/recordings/hooks/useRecordings.ts`:

```ts
'use client';

import { useCallback, useEffect, useState } from 'react';
import type { RecordingListItem } from '../_lib';

interface UseRecordingsResult {
  recordings: RecordingListItem[];
  isLoading: boolean;
  error: boolean;
  reload: () => void;
}

export function useRecordings(classId: string): UseRecordingsResult {
  const [recordings, setRecordings] = useState<RecordingListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    setError(false);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/recordings`, { signal });
      if (!res.ok) { setError(true); return; }
      const json = await res.json() as { data: { recordings: RecordingListItem[] } };
      setRecordings(json.data.recordings);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      setError(true);
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, [classId]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  return { recordings, isLoading, error, reload: () => { void load(); } };
}
```

- [ ] **Step 2: `RecordingsView` 작성**

`apps/web/src/features/recordings/components/RecordingsView.tsx`:

```tsx
'use client';

import { useState } from 'react';
import { Play, Download, Film, X } from 'lucide-react';
import {
  formatDurationMs,
  formatFileSize,
  formatStartedAt,
  getStatusMeta,
} from '../_lib';
import { useRecordings } from '../hooks/useRecordings';

interface RecordingsViewProps {
  classId: string;
}

export function RecordingsView({ classId }: RecordingsViewProps) {
  const { recordings, isLoading, error, reload } = useRecordings(classId);
  const [playUrl, setPlayUrl] = useState<string | null>(null);
  const [actionError, setActionError] = useState(false);

  async function fetchUrl(id: string): Promise<string | null> {
    setActionError(false);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/recordings/${id}/download`);
      if (!res.ok) { setActionError(true); return null; }
      const json = await res.json() as { data: { url: string } };
      return json.data.url;
    } catch {
      setActionError(true);
      return null;
    }
  }

  async function handlePlay(id: string) {
    const url = await fetchUrl(id);
    if (url) setPlayUrl(url);
  }

  async function handleDownload(id: string) {
    const url = await fetchUrl(id);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  }

  return (
    <div className="flex h-full flex-col bg-[#313338]">
      {actionError && (
        <div className="bg-red-900/40 px-4 py-2 text-xs text-red-300">재생 URL을 가져오지 못했습니다. 다시 시도해 주세요.</div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {error && (
          <div className="flex flex-col items-center justify-center py-16 text-zinc-500">
            <p className="text-sm font-medium text-red-400">녹화 목록을 불러오지 못했습니다.</p>
            <button onClick={reload} className="mt-3 rounded bg-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-600">다시 시도</button>
          </div>
        )}

        {!error && !isLoading && recordings.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-zinc-500">
            <Film size={32} className="mb-3 opacity-30" />
            <p className="text-sm font-medium">녹화가 없습니다</p>
          </div>
        )}

        {recordings.length > 0 && (
          <table className="w-full text-left text-sm text-zinc-300">
            <thead className="sticky top-0 bg-[#2b2d31] text-[11px] uppercase text-zinc-500">
              <tr>
                <th className="px-4 py-2 font-medium">시작 시각</th>
                <th className="px-4 py-2 font-medium">상태</th>
                <th className="px-4 py-2 font-medium">재생시간</th>
                <th className="px-4 py-2 font-medium">크기</th>
                <th className="px-4 py-2 text-right font-medium">재생/다운로드</th>
              </tr>
            </thead>
            <tbody>
              {recordings.map((r) => {
                const meta = getStatusMeta(r.status);
                return (
                  <tr key={r.id} className="border-b border-[#202225]/50">
                    <td className="px-4 py-2.5">{formatStartedAt(r.startedAt)}</td>
                    <td className="px-4 py-2.5">
                      <span className={`rounded px-2 py-0.5 text-[11px] ${meta.className}`}>{meta.text}</span>
                    </td>
                    <td className="px-4 py-2.5 tabular-nums">{formatDurationMs(r.durationMs)}</td>
                    <td className="px-4 py-2.5 tabular-nums">{formatFileSize(r.fileSize)}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex justify-end gap-1.5">
                        {r.playable ? (
                          <>
                            <button onClick={() => { void handlePlay(r.id); }} className="rounded bg-zinc-700 p-1.5 text-zinc-200 hover:bg-zinc-600" title="재생" aria-label="재생">
                              <Play size={14} />
                            </button>
                            <button onClick={() => { void handleDownload(r.id); }} className="rounded bg-zinc-700 p-1.5 text-zinc-200 hover:bg-zinc-600" title="다운로드" aria-label="다운로드">
                              <Download size={14} />
                            </button>
                          </>
                        ) : (
                          <span className="text-[11px] text-zinc-600">{r.status === 'FAILED' ? '실패' : '준비 중'}</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {isLoading && (
          <div className="flex items-center justify-center gap-2 py-6 text-sm text-zinc-500">불러오는 중...</div>
        )}
      </div>

      {playUrl && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 p-4" onClick={() => setPlayUrl(null)}>
          <div className="relative w-full max-w-4xl" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setPlayUrl(null)} className="absolute -top-9 right-0 rounded p-1.5 text-zinc-300 hover:text-white" aria-label="닫기">
              <X size={20} />
            </button>
            {/* eslint-disable-next-line jsx-a11y/media-has-caption -- 녹화 영상은 자막 트랙 없음 */}
            <video src={playUrl} controls autoPlay className="max-h-[80vh] w-full rounded-lg bg-black" />
          </div>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 3: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/recordings/components/RecordingsView.tsx src/features/recordings/hooks/useRecordings.ts`
Expected: exit 0, lint 출력 없음. (lint가 `media-has-caption` 등으로 막으면 해당 줄 비활성 주석은 위에 포함됨.)

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/features/recordings/hooks/useRecordings.ts apps/web/src/features/recordings/components/RecordingsView.tsx
git commit -m "feat(recordings): RecordingsView·useRecordings — 목록·재생·다운로드 UI"
```

---

## Task 7: 탭 래퍼 `ClassMonitoringView` + AppShell/ProfileFooter 배선

**Files:**
- Create: `apps/web/src/features/recordings/components/ClassMonitoringView.tsx`
- Modify: `apps/web/src/components/layout/AppShell.tsx`
- Modify: `apps/web/src/components/layout/ProfileFooter.tsx`

`/captures` 화면을 `[캡쳐 모니터링][녹화]` 탭으로 감싼다. 탭은 URL 쿼리 `?tab=recordings`에 반영(새로고침/딥링크 유지). 기본=캡쳐.

- [ ] **Step 1: `ClassMonitoringView` 작성**

`apps/web/src/features/recordings/components/ClassMonitoringView.tsx`:

```tsx
'use client';

import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CaptureMonitor } from '@/features/captures/components/CaptureMonitor';
import { RecordingsView } from './RecordingsView';

type Tab = 'captures' | 'recordings';

interface ClassMonitoringViewProps {
  classId: string;
}

export function ClassMonitoringView({ classId }: ClassMonitoringViewProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const initial: Tab = searchParams.get('tab') === 'recordings' ? 'recordings' : 'captures';
  const [tab, setTab] = useState<Tab>(initial);

  function selectTab(next: Tab) {
    setTab(next);
    const qs = next === 'recordings' ? '?tab=recordings' : '';
    router.replace(`${pathname}${qs}`);
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-[#202225] bg-[#2b2d31] px-3">
        {([['captures', '캡쳐 모니터링'], ['recordings', '녹화']] as const).map(([id, label]) => (
          <button
            key={id}
            onClick={() => selectTab(id)}
            className={`-mb-px border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
              tab === id ? 'border-orange-500 text-white' : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        {tab === 'captures' ? (
          <CaptureMonitor
            baseUrl={`/api/v1/classes/${classId}/captures`}
            downloadUrl={`/api/v1/classes/${classId}/captures/download`}
          />
        ) : (
          <RecordingsView classId={classId} />
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: AppShell 렌더 교체**

`apps/web/src/components/layout/AppShell.tsx`의 import에 추가:

```ts
import { ClassMonitoringView } from '@/features/recordings/components/ClassMonitoringView';
```

그리고 `capturesActive` 블록(현재 AppShell:898–905)을 아래로 교체:

```tsx
          {capturesActive && selectedClassId && (
            <div className="h-full">
              <ClassMonitoringView classId={selectedClassId} />
            </div>
          )}
```

(기존 `CaptureMonitor` import가 AppShell에서 더 이상 직접 쓰이지 않으면 lint no-unused가 잡는다 → 그 import 줄 제거. ClassMonitoringView가 CaptureMonitor를 대신 렌더.)

- [ ] **Step 3: ProfileFooter 라벨 일반화**

`apps/web/src/components/layout/ProfileFooter.tsx`의 Monitor 링크(ProfileFooter:142–151)에서 문구를 교체:

```tsx
            <a
              href={`/c/${selectedClassId}/captures`}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-1 rounded p-2 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              title="클래스 모니터링 (새 탭)"
              aria-label="클래스 모니터링 열기"
            >
              <Monitor size={16} />
            </a>
```

- [ ] **Step 4: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/recordings/components/ClassMonitoringView.tsx src/components/layout/AppShell.tsx src/components/layout/ProfileFooter.tsx`
Expected: exit 0, lint 출력 없음.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/recordings/components/ClassMonitoringView.tsx apps/web/src/components/layout/AppShell.tsx apps/web/src/components/layout/ProfileFooter.tsx
git commit -m "feat(recordings): 클래스 모니터링 탭(캡쳐|녹화) 래퍼 + AppShell 배선"
```

---

## Task 8: 전체 검증

**Files:** 없음(검증 전용).

- [ ] **Step 1: 전체 verify**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test src/features/recordings src/app/api/v1/classes/\[classId\]/recordings && pnpm --filter @campfire/web lint`
Expected: typecheck exit 0, 신규 테스트 전부 통과, lint 0.

> 참고: 전체 `pnpm --filter @campfire/web test`에는 테스트 DB·소켓이 필요한 기존 실패군(api/*, useClassRoom)이 있으나 본 작업과 무관. 본 작업 신규 테스트는 위 경로 한정 실행으로 확인.

- [ ] **Step 2: 런타임 검증(배포 후, chrome-devtools)**

배포 후 운영(campfire.likelion.net, 매니저 계정)에서:
1. 프로필 풋터 Monitor 아이콘 → 새 탭 → 상단 `[캡쳐 모니터링][녹화]` 탭 노출.
2. 녹화 탭 → 자기 클래스 녹화 목록(최신순)·상태 배지 표시.
3. 완료 녹화 재생 버튼 → `<video>` 모달 재생. 다운로드 → 파일 받기.
4. 진행 중/실패 녹화는 액션 없이 상태만 표시.
5. 일반 수강생 계정으로 `/c/{classId}/captures` 직접 접근 → 기존대로 `/chat` 리다이렉트(목록 API도 403).
6. `?tab=recordings`로 새로고침 → 녹화 탭 유지.

---

## 자체 점검 결과

- **Spec 커버리지**: 진입점/탭(T7)·녹화 목록 UI(T6)·읽기전용 재생·다운로드(T6+다운로드 API T5)·클래스 스코프 목록 API(T4)·권한 게이트(T1)·presign(T3)·표시 헬퍼 TDD(T2)·classId 교차 차단(T5) — 전 항목 매핑.
- **타입 일관성**: `RecordingListItem`/`RecordingStatus`/`isPlayable`는 T2 `_lib.ts`에서 단일 정의 → T4·T5·T6가 import. API 응답 `{ data: { recordings } }` 형태 T4 정의 ↔ T6 `useRecordings` 소비 일치. `getRecordingDownloadUrl(fileKey)` 시그니처 T3 ↔ T5 호출 일치.
- **Review Gate**: livekit 토큰/webhook·auth 코어·prisma migration 미변경. 읽기 전용 → 파괴적 작업 없음(Tier 2 이하).
- **빌드 그린 순서**: T1→T8 순차로 각 Task 종료 시 typecheck 그린(컴포넌트는 T6·T7에서 import 대상이 이미 존재). T7의 AppShell 교체로 CaptureMonitor 직접 import 제거 → lint 통과.
```
