# Lounge (Spatial Audio) — Phase 1a Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 본강의(강의 탭)와 별개로 spatial audio 라운지 탭을 출시한다. Phase 1a 끝에서 학생이 라운지에 입장해 위치를 이동하고 근접 사용자의 음성·비디오를 들을 수 있어야 한다.

**Architecture:** 클래스 레벨 탭(채팅/강의/라운지) 추가, LiveKit room `class-{classId}-lounge` 단일, Web Audio PannerNode(desktop)/GainNode(mobile) 기반 spatial audio, LiveKit DataChannel `LOSSY`로 100ms 위치 broadcast, Canvas 2D viewport + 본인 중심 카메라 follow, 강의 탭과 상호 배타.

**Tech Stack:** Next.js 14 App Router, TypeScript strict, Prisma 6.x, LiveKit (server-sdk + client + components-react), Web Audio API, Canvas 2D, Tailwind CSS, vitest.

**Scope (Phase 1a):** 데이터 모델 + 서버 API + spatial audio 코어 + 기본 viewport(임시 색상 원 캐릭터, 회색 단조 맵) + 학생용 UI + 탭 통합 + 상호 배타. **권한자 도구(메가폰·조감 grid)와 캐릭터 picker·Kenney 자산·맵 프리셋은 Phase 1b**.

**Spec:** `docs/superpowers/specs/2026-05-12-lounge-spatial-audio-design.md`

---

## File Map

### 새 파일
- `prisma/migrations/<timestamp>_add_lounge_profile_and_map/migration.sql` (auto-generated)
- `apps/web/src/features/lounge/lib/spatial-defaults.ts`
- `apps/web/src/features/lounge/lib/geometry.ts`
- `apps/web/src/features/lounge/lib/lounge-presets.ts`
- `packages/shared/src/permissions/lounge-powers.ts`
- `apps/web/src/app/api/v1/livekit/lounge/token/route.ts`
- `apps/web/src/app/api/v1/users/me/lounge-profile/route.ts`
- `apps/web/src/app/api/v1/classes/[classId]/lounge-roster/route.ts`
- `apps/web/src/features/lounge/hooks/useLoungeRoster.ts`
- `apps/web/src/features/lounge/hooks/useLoungeProfile.ts`
- `apps/web/src/features/lounge/hooks/useLoungeConnection.ts`
- `apps/web/src/features/lounge/controllers/useTrackPositions.tsx`
- `apps/web/src/features/lounge/controllers/PositionSyncController.tsx`
- `apps/web/src/features/lounge/controllers/SpatialAudioController.tsx`
- `apps/web/src/features/lounge/controllers/MyCharacterController.tsx`
- `apps/web/src/features/lounge/controllers/RemoteCharactersController.tsx`
- `apps/web/src/features/lounge/components/LoungeViewport.tsx`
- `apps/web/src/features/lounge/components/NearbyVideoPanel.tsx`
- `apps/web/src/features/lounge/components/LoungeControlBar.tsx`
- `apps/web/src/features/lounge/components/LoungePanel.tsx`
- `apps/web/src/features/lounge/components/LoungeRoom.tsx`

### 수정 파일
- `prisma/schema.prisma` (User/Class 컬럼 추가)
- `apps/web/src/app/api/v1/livekit/webhook/route.ts` (라운지 룸 녹화 skip)
- `apps/web/src/components/layout/TabBar.tsx` (`TabId` 확장 + 라운지 탭)
- `apps/web/src/components/layout/AppShell.tsx` (LoungePanel 분기, 상호 배타)

---

## Phase 1a Tasks

### Task 1: Prisma migration — Class + User에 라운지 필드 추가

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_add_lounge_profile_and_map/migration.sql` (auto)

- [ ] **Step 1: schema.prisma에 컬럼 추가**

Class 모델에 추가:
```prisma
  loungeMapPreset  String   @default("garden") @map("lounge_map_preset")
  loungeMapCustom  String?  @map("lounge_map_custom")
```

User 모델에 추가:
```prisma
  loungeCharacter  String  @default("char-01") @map("lounge_character")
  loungeColorHue   Int     @default(0) @map("lounge_color_hue")
```

- [ ] **Step 2: migration 생성**

```bash
cd /tmp/<worktree> && pnpm prisma migrate dev --name add_lounge_profile_and_map --skip-seed
```

Expected: `prisma/migrations/2026..._add_lounge_profile_and_map/migration.sql` 생성

- [ ] **Step 3: typecheck (Prisma client 재생성 확인)**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0

- [ ] **Step 4: 커밋**

```bash
git add prisma/schema.prisma prisma/migrations/
git commit -m "feat(prisma): lounge map preset + user lounge profile"
```

---

### Task 2: spatial-defaults.ts — 임계값 상수

**Files:**
- Create: `apps/web/src/features/lounge/lib/spatial-defaults.ts`
- Test: `apps/web/src/features/lounge/lib/spatial-defaults.test.ts`

- [ ] **Step 1: 실패하는 test 작성**

```ts
import { describe, it, expect } from 'vitest';
import { SPATIAL_DEFAULTS } from './spatial-defaults';

describe('SPATIAL_DEFAULTS', () => {
  it('맵 크기·청취 거리·이동 속도 상수 노출', () => {
    expect(SPATIAL_DEFAULTS.mapWidth).toBe(6400);
    expect(SPATIAL_DEFAULTS.mapHeight).toBe(3600);
    expect(SPATIAL_DEFAULTS.maxHearableDistance).toBe(300);
    expect(SPATIAL_DEFAULTS.moveSpeedPxPerSec).toBe(350);
    expect(SPATIAL_DEFAULTS.spawnMargin).toBe(50);
    expect(SPATIAL_DEFAULTS.hysteresisIn).toBe(280);
    expect(SPATIAL_DEFAULTS.hysteresisOut).toBe(320);
    expect(SPATIAL_DEFAULTS.panner.refDistance).toBe(120);
    expect(SPATIAL_DEFAULTS.panner.maxDistance).toBe(600);
  });
});
```

- [ ] **Step 2: 실행, 실패 확인**

```bash
pnpm --filter @campfire/web vitest run src/features/lounge/lib/spatial-defaults.test.ts
```

Expected: FAIL (`Cannot find module './spatial-defaults'`)

- [ ] **Step 3: 구현**

```ts
// apps/web/src/features/lounge/lib/spatial-defaults.ts
export const SPATIAL_DEFAULTS = {
  mapWidth: 6400,
  mapHeight: 3600,
  spawnMargin: 50,
  moveSpeedPxPerSec: 350,
  maxHearableDistance: 300,
  hysteresisIn: 280,
  hysteresisOut: 320,
  positionBroadcastIntervalMs: 100,
  characterSize: 32,
  panner: {
    refDistance: 120,
    maxDistance: 600,
    rolloffFactor: 2,
    distanceModel: 'exponential' as const,
  },
  mobileGain: {
    fullVolumeBelow: 60,
    fadeEnd: 300,
  },
  nearbyVideoCapDesktop: 8,
  nearbyVideoCapMobile: 4,
} as const;
```

- [ ] **Step 4: test 통과 확인**

```bash
pnpm --filter @campfire/web vitest run src/features/lounge/lib/spatial-defaults.test.ts
```

Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/lounge/lib/spatial-defaults.ts apps/web/src/features/lounge/lib/spatial-defaults.test.ts
git commit -m "feat(lounge): spatial-defaults — 맵/거리/이동 임계값 상수"
```

---

### Task 3: geometry.ts — 거리·임의 좌표·hysteresis 헬퍼

**Files:**
- Create: `apps/web/src/features/lounge/lib/geometry.ts`
- Test: `apps/web/src/features/lounge/lib/geometry.test.ts`

- [ ] **Step 1: 실패하는 test 작성**

```ts
import { describe, it, expect } from 'vitest';
import { distance, randomSpawn, shouldHear } from './geometry';

describe('geometry', () => {
  it('distance — 유클리드 거리 계산', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });

  it('randomSpawn — 안전 영역 안 임의 좌표', () => {
    for (let i = 0; i < 100; i++) {
      const p = randomSpawn(6400, 3600, 50);
      expect(p.x).toBeGreaterThanOrEqual(50);
      expect(p.x).toBeLessThanOrEqual(6350);
      expect(p.y).toBeGreaterThanOrEqual(50);
      expect(p.y).toBeLessThanOrEqual(3550);
    }
  });

  it('shouldHear — hysteresis: 임계값 안쪽이면 true, 바깥쪽이면 false, 사이 영역은 직전 상태 유지', () => {
    expect(shouldHear(250, false, 280, 320)).toBe(true);   // in 임계값 안쪽 → 청취 시작
    expect(shouldHear(350, true, 280, 320)).toBe(false);   // out 임계값 바깥쪽 → 청취 종료
    expect(shouldHear(300, false, 280, 320)).toBe(false);  // 사이 + 직전 미청취 → 유지
    expect(shouldHear(300, true, 280, 320)).toBe(true);    // 사이 + 직전 청취 → 유지
  });
});
```

- [ ] **Step 2: 실행, 실패 확인**

```bash
pnpm --filter @campfire/web vitest run src/features/lounge/lib/geometry.test.ts
```

Expected: FAIL

- [ ] **Step 3: 구현**

```ts
// apps/web/src/features/lounge/lib/geometry.ts
export interface Vec2 { x: number; y: number; }

export function distance(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

export function randomSpawn(width: number, height: number, margin: number): Vec2 {
  const x = margin + Math.random() * (width - 2 * margin);
  const y = margin + Math.random() * (height - 2 * margin);
  return { x, y };
}

/**
 * Hysteresis: in 임계값 안쪽이면 true 반환, out 임계값 바깥쪽이면 false 반환,
 * 사이 영역은 직전 상태 유지 — subscribe toggle bouncing 방지.
 */
export function shouldHear(dist: number, wasHearing: boolean, hystIn: number, hystOut: number): boolean {
  if (dist <= hystIn) return true;
  if (dist >= hystOut) return false;
  return wasHearing;
}
```

- [ ] **Step 4: test 통과**

```bash
pnpm --filter @campfire/web vitest run src/features/lounge/lib/geometry.test.ts
```

Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/lounge/lib/geometry.ts apps/web/src/features/lounge/lib/geometry.test.ts
git commit -m "feat(lounge): geometry — 거리·spawn·hysteresis 헬퍼"
```

---

### Task 4: lounge-presets.ts — 맵 enum + 캐릭터 enum (Phase 1a placeholder)

**Files:**
- Create: `apps/web/src/features/lounge/lib/lounge-presets.ts`
- Test: `apps/web/src/features/lounge/lib/lounge-presets.test.ts`

Phase 1a는 자산 미존재 — enum과 메타데이터 슬롯만 정의. asset path는 Phase 1b에서 실제 경로 채움.

- [ ] **Step 1: 실패하는 test**

```ts
import { describe, it, expect } from 'vitest';
import { MAP_PRESETS, CHARACTER_PRESETS, isValidMapPreset, isValidCharacter } from './lounge-presets';

describe('lounge-presets', () => {
  it('맵 프리셋 5종', () => {
    expect(MAP_PRESETS.length).toBe(5);
    expect(MAP_PRESETS.map((m) => m.id)).toEqual(['garden', 'cafe', 'office', 'library', 'hub']);
  });

  it('캐릭터 프리셋 12종', () => {
    expect(CHARACTER_PRESETS.length).toBe(12);
    expect(CHARACTER_PRESETS[0]?.id).toBe('char-01');
  });

  it('isValidMapPreset', () => {
    expect(isValidMapPreset('garden')).toBe(true);
    expect(isValidMapPreset('unknown')).toBe(false);
  });

  it('isValidCharacter', () => {
    expect(isValidCharacter('char-01')).toBe(true);
    expect(isValidCharacter('char-99')).toBe(false);
  });
});
```

- [ ] **Step 2: 실행, 실패 확인**

```bash
pnpm --filter @campfire/web vitest run src/features/lounge/lib/lounge-presets.test.ts
```

Expected: FAIL

- [ ] **Step 3: 구현**

```ts
// apps/web/src/features/lounge/lib/lounge-presets.ts
export interface MapPreset {
  id: string;
  label: string;
  imagePath: string | null;  // Phase 1a는 null (회색 단조 배경). Phase 1b에서 실제 경로
}

export interface CharacterPreset {
  id: string;
  label: string;
  spritePath: string | null;  // Phase 1a는 null (색상 원). Phase 1b에서 sprite sheet 경로
}

export const MAP_PRESETS: MapPreset[] = [
  { id: 'garden', label: '잔디밭', imagePath: null },
  { id: 'cafe', label: '카페', imagePath: null },
  { id: 'office', label: '사무실', imagePath: null },
  { id: 'library', label: '도서관', imagePath: null },
  { id: 'hub', label: '허브', imagePath: null },
];

export const CHARACTER_PRESETS: CharacterPreset[] = Array.from({ length: 12 }, (_, i) => ({
  id: `char-${String(i + 1).padStart(2, '0')}`,
  label: `캐릭터 ${i + 1}`,
  spritePath: null,
}));

const MAP_IDS = new Set(MAP_PRESETS.map((m) => m.id));
const CHARACTER_IDS = new Set(CHARACTER_PRESETS.map((c) => c.id));

export function isValidMapPreset(id: string): boolean {
  return MAP_IDS.has(id);
}

export function isValidCharacter(id: string): boolean {
  return CHARACTER_IDS.has(id);
}
```

- [ ] **Step 4: test 통과**

```bash
pnpm --filter @campfire/web vitest run src/features/lounge/lib/lounge-presets.test.ts
```

Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/lounge/lib/lounge-presets.ts apps/web/src/features/lounge/lib/lounge-presets.test.ts
git commit -m "feat(lounge): map·character preset enum (Phase 1a placeholder)"
```

---

### Task 5: lounge-powers.ts — 권한 가드 헬퍼

**Files:**
- Create: `packages/shared/src/permissions/lounge-powers.ts`
- Test: `packages/shared/src/permissions/lounge-powers.test.ts`

- [ ] **Step 1: 실패하는 test**

```ts
import { describe, it, expect } from 'vitest';
import { canUseLoungePowerTools } from './lounge-powers';

describe('canUseLoungePowerTools', () => {
  it('관리 권한자 true', () => {
    expect(canUseLoungePowerTools('INSTRUCTOR')).toBe(true);
    expect(canUseLoungePowerTools('ASSISTANT')).toBe(true);
    expect(canUseLoungePowerTools('MANAGER')).toBe(true);
    expect(canUseLoungePowerTools('ADMIN')).toBe(true);
  });

  it('STUDENT false', () => {
    expect(canUseLoungePowerTools('STUDENT')).toBe(false);
  });

  it('MENTOR false (라운지는 management 권한 기준)', () => {
    expect(canUseLoungePowerTools('MENTOR')).toBe(false);
  });

  it('null/undefined false', () => {
    expect(canUseLoungePowerTools(null)).toBe(false);
    expect(canUseLoungePowerTools(undefined)).toBe(false);
  });
});
```

- [ ] **Step 2: 실행, 실패 확인**

```bash
pnpm --filter @campfire/shared vitest run src/permissions/lounge-powers.test.ts
```

Expected: FAIL

- [ ] **Step 3: 구현**

```ts
// packages/shared/src/permissions/lounge-powers.ts
import { isManagementRole } from '../role-presentation';

/**
 * 라운지에서 메가폰·조감 grid·zoom out·영역 청취·텔레포트 등
 * 권한자 전용 도구 사용 가능 여부. 클래스 management 권한자 + ADMIN만 허용.
 */
export function canUseLoungePowerTools(role: string | null | undefined): boolean {
  if (!role) return false;
  if (role === 'ADMIN') return true;
  return isManagementRole(role);
}
```

- [ ] **Step 4: test 통과**

```bash
pnpm --filter @campfire/shared vitest run src/permissions/lounge-powers.test.ts
```

Expected: PASS

- [ ] **Step 5: shared package 빌드 + 커밋**

```bash
pnpm --filter @campfire/shared build 2>/dev/null || true
git add packages/shared/src/permissions/lounge-powers.ts packages/shared/src/permissions/lounge-powers.test.ts
git commit -m "feat(shared): lounge-powers — 권한자 도구 가드"
```

---

### Task 6: /api/v1/livekit/lounge/token — 토큰 발급 API

**Files:**
- Create: `apps/web/src/app/api/v1/livekit/lounge/token/route.ts`
- Test: `apps/web/src/app/api/v1/livekit/lounge/token/__tests__/route.test.ts`

- [ ] **Step 1: 실패하는 test 작성**

```ts
// apps/web/src/app/api/v1/livekit/lounge/token/__tests__/route.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn(),
}));
vi.mock('@/lib/prisma', () => ({
  prisma: { enrollment: { findUnique: vi.fn() }, user: { findUnique: vi.fn() } },
}));
vi.mock('@/lib/env', () => ({
  env: { livekit: { apiKey: () => 'k', apiSecret: () => 'sssssssssssssssssssssssssssssssssss', host: 'http://livekit:7880' } },
}));

import { POST } from '../route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

describe('POST /api/v1/livekit/lounge/token', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('미인증 401', async () => {
    (auth as any).mockResolvedValue(null);
    const req = new NextRequest('http://t', { method: 'POST', body: JSON.stringify({ classId: 'c1' }) });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it('수강 안 함 403', async () => {
    (auth as any).mockResolvedValue({ user: { id: 'u1' } });
    (prisma.enrollment.findUnique as any).mockResolvedValue(null);
    const req = new NextRequest('http://t', { method: 'POST', body: JSON.stringify({ classId: 'c1' }) });
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  it('정상 — token + roomName 반환, metadata에 loungeRole/character/colorHue 포함', async () => {
    (auth as any).mockResolvedValue({ user: { id: 'u1' } });
    (prisma.enrollment.findUnique as any).mockResolvedValue({ role: 'STUDENT' });
    (prisma.user.findUnique as any).mockResolvedValue({ id: 'u1', name: 'Alice', loungeCharacter: 'char-03', loungeColorHue: 120 });
    const req = new NextRequest('http://t', { method: 'POST', body: JSON.stringify({ classId: 'c1' }) });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.token).toBeTruthy();
    expect(json.data.roomName).toBe('class-c1-lounge');
    expect(json.data.serverUrl).toBeTruthy();
  });
});
```

- [ ] **Step 2: 실행, 실패 확인**

```bash
pnpm --filter @campfire/web vitest run src/app/api/v1/livekit/lounge/token
```

Expected: FAIL

- [ ] **Step 3: 구현**

```ts
// apps/web/src/app/api/v1/livekit/lounge/token/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { AccessToken } from 'livekit-server-sdk';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';

/**
 * 라운지(spatial audio) LiveKit 토큰 발급.
 * 룸명: `class-{classId}-lounge`. 자동 녹화 OFF (webhook에서 분기).
 * metadata: loungeRole + loungeCharacter + loungeColorHue — 클라이언트가 캐릭터 렌더 및 권한 가드.
 */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const body = (await req.json()) as { classId?: string };
  const classId = body.classId;
  if (!classId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'classId is required' } }, { status: 400 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, loungeCharacter: true, loungeColorHue: true },
  });
  if (!user) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'User missing' } }, { status: 404 });
  }

  let apiKey: string;
  let apiSecret: string;
  try {
    apiKey = env.livekit.apiKey();
    apiSecret = env.livekit.apiSecret();
  } catch {
    return NextResponse.json({ error: { code: 'SERVER_ERROR', message: 'LiveKit not configured' } }, { status: 500 });
  }

  const roomName = `class-${classId}-lounge`;
  const loungeRole = session.user.role === 'ADMIN' ? 'admin' : enrollment.role.toLowerCase();

  const at = new AccessToken(apiKey, apiSecret, {
    identity: user.id,
    name: user.name,
    metadata: JSON.stringify({
      loungeRole,
      loungeCharacter: user.loungeCharacter,
      loungeColorHue: user.loungeColorHue,
    }),
  });
  at.addGrant({
    roomJoin: true,
    room: roomName,
    canPublish: true,
    canPublishData: true,
    canSubscribe: true,
  });

  const token = await at.toJwt();

  return NextResponse.json({
    data: {
      token,
      roomName,
      serverUrl: env.livekit.host ?? 'http://livekit:7880',
    },
  });
}
```

- [ ] **Step 4: test 통과**

```bash
pnpm --filter @campfire/web vitest run src/app/api/v1/livekit/lounge/token
```

Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/app/api/v1/livekit/lounge/token/
git commit -m "feat(lounge): livekit lounge token endpoint"
```

---

### Task 7: /api/v1/users/me/lounge-profile — character/color 저장 API

**Files:**
- Create: `apps/web/src/app/api/v1/users/me/lounge-profile/route.ts`
- Test: `apps/web/src/app/api/v1/users/me/lounge-profile/__tests__/route.test.ts`

- [ ] **Step 1: 실패하는 test**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: { user: { update: vi.fn() } } }));

import { PUT } from '../route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

describe('PUT /api/v1/users/me/lounge-profile', () => {
  beforeEach(() => vi.clearAllMocks());

  it('미인증 401', async () => {
    (auth as any).mockResolvedValue(null);
    const req = new NextRequest('http://t', { method: 'PUT', body: '{}' });
    const res = await PUT(req);
    expect(res.status).toBe(401);
  });

  it('잘못된 character id 400', async () => {
    (auth as any).mockResolvedValue({ user: { id: 'u1' } });
    const req = new NextRequest('http://t', { method: 'PUT', body: JSON.stringify({ loungeCharacter: 'char-99', loungeColorHue: 0 }) });
    const res = await PUT(req);
    expect(res.status).toBe(400);
  });

  it('hue 범위 외 400', async () => {
    (auth as any).mockResolvedValue({ user: { id: 'u1' } });
    const req = new NextRequest('http://t', { method: 'PUT', body: JSON.stringify({ loungeCharacter: 'char-01', loungeColorHue: 400 }) });
    const res = await PUT(req);
    expect(res.status).toBe(400);
  });

  it('정상 200 — User update 호출', async () => {
    (auth as any).mockResolvedValue({ user: { id: 'u1' } });
    (prisma.user.update as any).mockResolvedValue({});
    const req = new NextRequest('http://t', { method: 'PUT', body: JSON.stringify({ loungeCharacter: 'char-05', loungeColorHue: 180 }) });
    const res = await PUT(req);
    expect(res.status).toBe(200);
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { loungeCharacter: 'char-05', loungeColorHue: 180 },
    });
  });
});
```

- [ ] **Step 2: 실패 확인**

```bash
pnpm --filter @campfire/web vitest run src/app/api/v1/users/me/lounge-profile
```

Expected: FAIL

- [ ] **Step 3: 구현**

```ts
// apps/web/src/app/api/v1/users/me/lounge-profile/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isValidCharacter } from '@/features/lounge/lib/lounge-presets';

export async function PUT(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const body = (await req.json()) as { loungeCharacter?: string; loungeColorHue?: number };
  const character = body.loungeCharacter;
  const hue = body.loungeColorHue;

  if (typeof character !== 'string' || !isValidCharacter(character)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid character' } }, { status: 400 });
  }
  if (typeof hue !== 'number' || hue < 0 || hue > 360) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'hue out of range' } }, { status: 400 });
  }

  await prisma.user.update({
    where: { id: session.user.id },
    data: { loungeCharacter: character, loungeColorHue: hue },
  });

  return NextResponse.json({ data: { ok: true } });
}
```

- [ ] **Step 4: test 통과**

```bash
pnpm --filter @campfire/web vitest run src/app/api/v1/users/me/lounge-profile
```

Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/app/api/v1/users/me/lounge-profile/
git commit -m "feat(lounge): user lounge profile PUT endpoint"
```

---

### Task 8: /api/v1/classes/[classId]/lounge-roster — 현재 인원수 API

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/lounge-roster/route.ts`
- Test: `apps/web/src/app/api/v1/classes/[classId]/lounge-roster/__tests__/route.test.ts`

- [ ] **Step 1: 실패 test**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: { enrollment: { findUnique: vi.fn() } } }));
vi.mock('livekit-server-sdk', () => ({
  RoomServiceClient: vi.fn().mockImplementation(() => ({
    listParticipants: vi.fn().mockResolvedValue([{ identity: 'u1' }, { identity: 'u2' }]),
  })),
}));
vi.mock('@/lib/env', () => ({
  env: { livekit: { apiKey: () => 'k', apiSecret: () => 's', host: 'http://livekit:7880' } },
}));

import { GET } from '../route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

describe('GET /api/v1/classes/[classId]/lounge-roster', () => {
  beforeEach(() => vi.clearAllMocks());

  it('미인증 401', async () => {
    (auth as any).mockResolvedValue(null);
    const req = new NextRequest('http://t');
    const res = await GET(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(401);
  });

  it('수강 X 403', async () => {
    (auth as any).mockResolvedValue({ user: { id: 'u1' } });
    (prisma.enrollment.findUnique as any).mockResolvedValue(null);
    const req = new NextRequest('http://t');
    const res = await GET(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(403);
  });

  it('정상 — count 반환', async () => {
    (auth as any).mockResolvedValue({ user: { id: 'u1' } });
    (prisma.enrollment.findUnique as any).mockResolvedValue({ role: 'STUDENT' });
    const req = new NextRequest('http://t');
    const res = await GET(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.count).toBe(2);
  });
});
```

- [ ] **Step 2: 실패 확인**

```bash
pnpm --filter @campfire/web vitest run src/app/api/v1/classes/\[classId\]/lounge-roster
```

Expected: FAIL

- [ ] **Step 3: 구현**

```ts
// apps/web/src/app/api/v1/classes/[classId]/lounge-roster/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { RoomServiceClient } from 'livekit-server-sdk';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ classId: string }> }) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  let count = 0;
  try {
    const client = new RoomServiceClient(env.livekit.host ?? 'http://livekit:7880', env.livekit.apiKey(), env.livekit.apiSecret());
    const participants = await client.listParticipants(`class-${classId}-lounge`);
    count = participants.length;
  } catch {
    // 룸이 아직 없으면 count 0
    count = 0;
  }

  return NextResponse.json({ data: { count } });
}
```

- [ ] **Step 4: test 통과**

```bash
pnpm --filter @campfire/web vitest run src/app/api/v1/classes/\[classId\]/lounge-roster
```

Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add 'apps/web/src/app/api/v1/classes/[classId]/lounge-roster/'
git commit -m "feat(lounge): lounge roster (active participant count) endpoint"
```

---

### Task 9: webhook 패치 — 라운지 룸 자동 녹화 skip

**Files:**
- Modify: `apps/web/src/app/api/v1/livekit/webhook/route.ts`

- [ ] **Step 1: 현재 file에서 녹화 trigger 부분 확인**

```bash
grep -n "class-\|recording\|class-{" apps/web/src/app/api/v1/livekit/webhook/route.ts | head -10
```

녹화 트리거는 `roomName.startsWith('class-')` 같은 패턴 사용 중. 라운지 룸명 `class-{classId}-lounge`는 prefix 일치하지만 suffix `-lounge`로 분기 필요.

- [ ] **Step 2: 분기 가드 추가**

녹화 트리거 함수 위에 가드:

```ts
function isLoungeRoom(roomName: string): boolean {
  return roomName.endsWith('-lounge');
}
```

녹화 호출부 (room_started 또는 participant_joined 핸들러)에:

```ts
if (isLoungeRoom(roomName)) {
  // 라운지 룸은 자동 녹화 대상 아님
  return;
}
```

- [ ] **Step 3: 기존 테스트 통과 확인**

```bash
pnpm --filter @campfire/web vitest run src/app/api/v1/livekit/webhook
```

Expected: PASS (기존 케이스 모두 그대로)

- [ ] **Step 4: 추가 test — lounge 룸은 녹화 skip**

`apps/web/src/app/api/v1/livekit/webhook/__tests__/recording-sync.test.ts`에 케이스 추가:

```ts
it('lounge 룸 — recording trigger skip', async () => {
  // 기존 케이스 형식과 동일 구조 — roomName 'class-c1-lounge'로 호출, recording 호출 0회 검증
  // (구체 mock 형식은 기존 테스트의 패턴 따라가기)
});
```

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/app/api/v1/livekit/webhook/
git commit -m "fix(livekit): lounge 룸 자동 녹화 skip"
```

---

### Task 10: useLoungeRoster hook — 인원수 polling

**Files:**
- Create: `apps/web/src/features/lounge/hooks/useLoungeRoster.ts`

UI hook은 unit test 부담 큼 — 직접 구현 + Phase 1a 끝 수동 검증.

- [ ] **Step 1: 구현**

```ts
'use client';
import { useEffect, useState } from 'react';

/**
 * 라운지 현재 인원수 polling (10초 간격). LoungePanel CTA용.
 */
export function useLoungeRoster(classId: string | null): { count: number; isLoading: boolean } {
  const [count, setCount] = useState(0);
  const [isLoading, setIsLoading] = useState<boolean>(!!classId);

  useEffect(() => {
    if (!classId) { setIsLoading(false); return; }

    let cancelled = false;
    async function fetchOnce() {
      try {
        const res = await fetch(`/api/v1/classes/${classId}/lounge-roster`);
        if (cancelled) return;
        if (!res.ok) return;
        const json = await res.json() as { data: { count: number } };
        setCount(json.data.count);
      } catch { /* network — non-critical */ }
      finally { if (!cancelled) setIsLoading(false); }
    }
    fetchOnce();
    const interval = setInterval(fetchOnce, 10000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [classId]);

  return { count, isLoading };
}
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/lounge/hooks/useLoungeRoster.ts
git commit -m "feat(lounge): useLoungeRoster — 인원수 polling hook"
```

---

### Task 11: useLoungeProfile hook — character/color 상태 + REST 저장

**Files:**
- Create: `apps/web/src/features/lounge/hooks/useLoungeProfile.ts`

- [ ] **Step 1: 구현**

```ts
'use client';
import { useCallback, useState } from 'react';

export interface LoungeProfile {
  character: string;
  colorHue: number;
}

/**
 * 본인 라운지 profile (캐릭터·색상) 상태 + 서버 저장.
 * 초기값은 session.user.loungeCharacter / loungeColorHue에서 props로 받음.
 */
export function useLoungeProfile(initial: LoungeProfile): {
  profile: LoungeProfile;
  setProfile: (next: LoungeProfile) => Promise<void>;
  isSaving: boolean;
} {
  const [profile, setLocalProfile] = useState<LoungeProfile>(initial);
  const [isSaving, setIsSaving] = useState(false);

  const setProfile = useCallback(async (next: LoungeProfile) => {
    setLocalProfile(next);  // optimistic
    setIsSaving(true);
    try {
      const res = await fetch('/api/v1/users/me/lounge-profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loungeCharacter: next.character, loungeColorHue: next.colorHue }),
      });
      if (!res.ok) {
        // 실패 시 rollback X — 사용자가 다시 시도. 토스트는 호출처에서.
        throw new Error('save failed');
      }
    } finally {
      setIsSaving(false);
    }
  }, []);

  return { profile, setProfile, isSaving };
}
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/lounge/hooks/useLoungeProfile.ts
git commit -m "feat(lounge): useLoungeProfile — character/color 상태"
```

---

### Task 12: useLoungeConnection hook — token fetch + 상호 배타 가드

**Files:**
- Create: `apps/web/src/features/lounge/hooks/useLoungeConnection.ts`

- [ ] **Step 1: 구현**

```ts
'use client';
import { useCallback, useState } from 'react';

interface LoungeConnection {
  token: string;
  roomName: string;
  serverUrl: string;
}

/**
 * 라운지 토큰 fetch. 호출처가 connect/disconnect 토글.
 * 강의 탭과의 상호 배타는 호출처(AppShell)에서 활성 LiveKitRoom 상태로 가드.
 */
export function useLoungeConnection(classId: string | null) {
  const [connection, setConnection] = useState<LoungeConnection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);

  const connect = useCallback(async () => {
    if (!classId) return;
    setIsConnecting(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/livekit/lounge/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null) as { error?: { message?: string } } | null;
        setError(j?.error?.message ?? '연결 실패');
        return;
      }
      const json = await res.json() as { data: LoungeConnection };
      setConnection(json.data);
    } catch {
      setError('네트워크 오류');
    } finally {
      setIsConnecting(false);
    }
  }, [classId]);

  const disconnect = useCallback(() => {
    setConnection(null);
    setError(null);
  }, []);

  return { connection, error, isConnecting, connect, disconnect };
}
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/lounge/hooks/useLoungeConnection.ts
git commit -m "feat(lounge): useLoungeConnection — token fetch hook"
```

---

(계속 — Task 13~24는 다음 섹션에서)

---

### Task 13: useTrackPositions hook — track + position 결합

**Files:**
- Create: `apps/web/src/features/lounge/controllers/useTrackPositions.tsx`

- [ ] **Step 1: 구현**

```tsx
'use client';
import { useMemo } from 'react';
import { useTracks } from '@livekit/components-react';
import { Track, type TrackPublication } from 'livekit-client';

export interface TrackPosition {
  trackPublication: TrackPublication;
  identity: string;
  position: { x: number; y: number };
}

/**
 * remote audio/video tracks + 외부에서 받은 position map → TrackPosition[].
 * SpatialAudioController·NearbyVideoPanel에서 공통 사용.
 */
export function useTrackPositions(
  positions: Map<string, { x: number; y: number }>,
  source: Track.Source,
): TrackPosition[] {
  const tracks = useTracks([source], { onlySubscribed: false });
  return useMemo(() => {
    return tracks
      .map((t) => {
        const identity = t.participant.identity;
        const position = positions.get(identity);
        if (!position) return null;
        return { trackPublication: t.publication, identity, position };
      })
      .filter((x): x is TrackPosition => x !== null);
  }, [tracks, positions]);
}
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/lounge/controllers/useTrackPositions.tsx
git commit -m "feat(lounge): useTrackPositions — track+position 결합"
```

---

### Task 14: PositionSyncController — DataChannel 100ms broadcast

**Files:**
- Create: `apps/web/src/features/lounge/controllers/PositionSyncController.tsx`

- [ ] **Step 1: 구현**

```tsx
'use client';
import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { useLocalParticipant, useRemoteParticipants, useRoomContext } from '@livekit/components-react';
import { DataPacket_Kind, RoomEvent, type RemoteParticipant } from 'livekit-client';
import { SPATIAL_DEFAULTS } from '../lib/spatial-defaults';

interface Props {
  myPosition: { x: number; y: number };
  setRemotePositions: Dispatch<SetStateAction<Map<string, { x: number; y: number }>>>;
}

/**
 * 내 좌표를 100ms 간격으로 LOSSY broadcast.
 * 원격 좌표 수신 시 setRemotePositions로 부모에 알림.
 * 본인 좌표는 ref로 추적 (state로 매 100ms re-render 방지).
 */
export function PositionSyncController({ myPosition, setRemotePositions }: Props) {
  const roomCtx = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  const remoteParticipants = useRemoteParticipants({});
  const myPosRef = useRef(myPosition);
  myPosRef.current = myPosition;
  const sendLockRef = useRef(false);
  const remoteMapRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const encoder = useRef(new TextEncoder());
  const decoder = useRef(new TextDecoder());

  // 원격 수신
  useEffect(() => {
    function onData(payload: Uint8Array, participant?: RemoteParticipant) {
      if (!participant) return;
      try {
        const data = JSON.parse(decoder.current.decode(payload)) as { channelId?: string; payload?: { x: number; y: number } };
        if (data.channelId !== 'lounge:position' || !data.payload) return;
        remoteMapRef.current.set(participant.identity, { x: data.payload.x, y: data.payload.y });
      } catch { /* malformed packet ignored */ }
    }
    roomCtx.on(RoomEvent.DataReceived, onData);
    return () => { roomCtx.off(RoomEvent.DataReceived, onData); };
  }, [roomCtx]);

  // 떠난 참가자 cleanup
  useEffect(() => {
    const liveIds = new Set(remoteParticipants.map((p) => p.identity));
    for (const id of remoteMapRef.current.keys()) {
      if (!liveIds.has(id)) remoteMapRef.current.delete(id);
    }
  }, [remoteParticipants]);

  // 내 좌표 송신
  const sendPosition = useCallback(async () => {
    if (sendLockRef.current) return;
    sendLockRef.current = true;
    try {
      const payload = encoder.current.encode(JSON.stringify({ channelId: 'lounge:position', payload: myPosRef.current }));
      await localParticipant.publishData(payload, { reliable: false });
    } catch { /* publish 실패 — non-critical, 다음 tick 재시도 */ }
    finally { sendLockRef.current = false; }
  }, [localParticipant]);

  // tick: 송신 + 부모에 원격 좌표 sync
  useEffect(() => {
    const interval = setInterval(() => {
      sendPosition();
      setRemotePositions(new Map(remoteMapRef.current));
    }, SPATIAL_DEFAULTS.positionBroadcastIntervalMs);
    return () => clearInterval(interval);
  }, [sendPosition, setRemotePositions]);

  return null;
}
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/lounge/controllers/PositionSyncController.tsx
git commit -m "feat(lounge): PositionSyncController — 100ms DataChannel broadcast"
```

---

### Task 15: SpatialAudioController — PannerNode + GainNode fallback

**Files:**
- Create: `apps/web/src/features/lounge/controllers/SpatialAudioController.tsx`

- [ ] **Step 1: 구현**

```tsx
'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LocalTrackPublication, RemoteTrackPublication, Track, type TrackPublication } from 'livekit-client';
import { SPATIAL_DEFAULTS } from '../lib/spatial-defaults';
import { distance, shouldHear, type Vec2 } from '../lib/geometry';
import type { TrackPosition } from './useTrackPositions';

interface Props {
  trackPositions: TrackPosition[];
  myPosition: Vec2;
  audioContext: AudioContext;
  isMobile: boolean;
}

/**
 * 거리 기반 spatial audio. desktop은 PannerNode, mobile은 GainNode fallback.
 * setSubscribed로 selective subscription — hysteresis로 toggle bounce 방지.
 */
export function SpatialAudioController({ trackPositions, myPosition, audioContext, isMobile }: Props) {
  return (
    <>
      {trackPositions.map((tp) => (
        <SpatialPlayback
          key={tp.trackPublication.trackSid}
          trackPublication={tp.trackPublication}
          remotePosition={tp.position}
          myPosition={myPosition}
          audioContext={audioContext}
          isMobile={isMobile}
        />
      ))}
    </>
  );
}

interface PlaybackProps {
  trackPublication: TrackPublication;
  remotePosition: Vec2;
  myPosition: Vec2;
  audioContext: AudioContext;
  isMobile: boolean;
}

function SpatialPlayback({ trackPublication, remotePosition, myPosition, audioContext, isMobile }: PlaybackProps) {
  const audioEl = useRef<HTMLAudioElement | null>(null);
  const sourceNode = useRef<MediaStreamAudioSourceNode | null>(null);
  const panner = useRef<PannerNode | null>(null);
  const gain = useRef<GainNode | null>(null);
  const wasHearingRef = useRef(false);

  const dist = useMemo(() => distance(myPosition, remotePosition), [myPosition.x, myPosition.y, remotePosition.x, remotePosition.y]);
  const hearable = shouldHear(dist, wasHearingRef.current, SPATIAL_DEFAULTS.hysteresisIn, SPATIAL_DEFAULTS.hysteresisOut);
  wasHearingRef.current = hearable;

  // setSubscribed (LiveKit remote만)
  useEffect(() => {
    if (!(trackPublication instanceof RemoteTrackPublication)) return;
    trackPublication.setSubscribed(hearable);
  }, [hearable, trackPublication]);

  const cleanup = useCallback(() => {
    panner.current?.disconnect(); panner.current = null;
    gain.current?.disconnect(); gain.current = null;
    sourceNode.current?.disconnect(); sourceNode.current = null;
  }, []);

  // 매번 mediaStream 변경 시 audio graph 재구성
  const mediaStream = useMediaStream(trackPublication);
  useEffect(() => {
    cleanup();
    if (!hearable || !mediaStream || mediaStream.getAudioTracks().length === 0) return;

    sourceNode.current = audioContext.createMediaStreamSource(mediaStream);
    if (isMobile) {
      gain.current = audioContext.createGain();
      gain.current.gain.value = 1;
      sourceNode.current.connect(gain.current).connect(audioContext.destination);
    } else {
      panner.current = audioContext.createPanner();
      const p = panner.current;
      p.coneOuterAngle = 360;
      p.coneInnerAngle = 360;
      p.coneOuterGain = 1;
      p.refDistance = SPATIAL_DEFAULTS.panner.refDistance;
      p.maxDistance = SPATIAL_DEFAULTS.panner.maxDistance;
      p.rolloffFactor = SPATIAL_DEFAULTS.panner.rolloffFactor;
      p.distanceModel = SPATIAL_DEFAULTS.panner.distanceModel;
      p.positionX.setValueAtTime(remotePosition.x - myPosition.x, 0);
      p.positionY.setValueAtTime(0, 0);
      p.positionZ.setValueAtTime(remotePosition.y - myPosition.y, 0);
      sourceNode.current.connect(panner.current).connect(audioContext.destination);
      if (audioEl.current) {
        audioEl.current.srcObject = mediaStream;
        audioEl.current.muted = true;
        audioEl.current.play().catch(() => {});
      }
    }
    return cleanup;
  }, [hearable, mediaStream, audioContext, isMobile, cleanup, remotePosition.x, remotePosition.y, myPosition.x, myPosition.y]);

  // 매 좌표 변경 시 PannerNode 위치 / Mobile GainNode 볼륨 업데이트 (smooth)
  useEffect(() => {
    if (isMobile) {
      const g = gain.current;
      if (!g) return;
      const d = distance(myPosition, remotePosition);
      const { fullVolumeBelow, fadeEnd } = SPATIAL_DEFAULTS.mobileGain;
      let target = 0;
      if (d <= fullVolumeBelow) target = 1;
      else if (d >= fadeEnd) target = 0;
      else target = 1 - (d - fullVolumeBelow) / (fadeEnd - fullVolumeBelow);
      g.gain.setTargetAtTime(target, audioContext.currentTime, 0.1);
    } else {
      const p = panner.current;
      if (!p) return;
      p.positionX.setTargetAtTime(remotePosition.x - myPosition.x, audioContext.currentTime, 0.05);
      p.positionZ.setTargetAtTime(remotePosition.y - myPosition.y, audioContext.currentTime, 0.05);
    }
  }, [myPosition.x, myPosition.y, remotePosition.x, remotePosition.y, isMobile, audioContext]);

  return <audio ref={audioEl} muted hidden />;
}

function useMediaStream(trackPublication: TrackPublication): MediaStream | null {
  const [stream, setStream] = useState<MediaStream | null>(null);
  useEffect(() => {
    function refresh() {
      const track = trackPublication.track;
      if (!track || track.kind !== Track.Kind.Audio) { setStream(null); return; }
      const ms = track.mediaStream;
      if (!ms || ms.getAudioTracks().length === 0) {
        if (trackPublication instanceof LocalTrackPublication) {
          setStream(new MediaStream([track.mediaStreamTrack]));
        } else {
          setStream(null);
        }
        return;
      }
      setStream(ms);
    }
    refresh();
    const onSub = () => refresh();
    trackPublication.on('subscribed', onSub);
    trackPublication.on('unsubscribed', onSub);
    return () => {
      trackPublication.off('subscribed', onSub);
      trackPublication.off('unsubscribed', onSub);
    };
  }, [trackPublication]);
  return stream;
}
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/lounge/controllers/SpatialAudioController.tsx
git commit -m "feat(lounge): SpatialAudioController — panner/gain + selective subscribe"
```

---

### Task 16: MyCharacterController — 입력 → 본인 좌표 업데이트

**Files:**
- Create: `apps/web/src/features/lounge/controllers/MyCharacterController.tsx`

- [ ] **Step 1: 구현**

```tsx
'use client';
import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { SPATIAL_DEFAULTS } from '../lib/spatial-defaults';
import type { Vec2 } from '../lib/geometry';

interface Props {
  inputs: { dx: number; dy: number };  // -1..1 each
  setMyPosition: Dispatch<SetStateAction<Vec2>>;
}

/**
 * RAF 루프로 inputs을 본인 좌표에 적용.
 * 맵 경계 clamp (외곽 마진 0 = 0~map width/height).
 */
export function MyCharacterController({ inputs, setMyPosition }: Props) {
  const inputRef = useRef(inputs);
  inputRef.current = inputs;
  const rafRef = useRef<number | null>(null);
  const lastFrameTime = useRef<number | null>(null);

  useEffect(() => {
    function tick(now: number) {
      const last = lastFrameTime.current ?? now;
      const dt = (now - last) / 1000;  // sec
      lastFrameTime.current = now;
      const { dx, dy } = inputRef.current;
      if (dx !== 0 || dy !== 0) {
        const speed = SPATIAL_DEFAULTS.moveSpeedPxPerSec;
        // 대각선 정규화
        const mag = Math.sqrt(dx * dx + dy * dy) || 1;
        const vx = (dx / mag) * speed * dt;
        const vy = (dy / mag) * speed * dt;
        setMyPosition((prev) => ({
          x: Math.max(0, Math.min(SPATIAL_DEFAULTS.mapWidth, prev.x + vx)),
          y: Math.max(0, Math.min(SPATIAL_DEFAULTS.mapHeight, prev.y + vy)),
        }));
      }
      rafRef.current = requestAnimationFrame(tick);
    }
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      lastFrameTime.current = null;
    };
  }, [setMyPosition]);

  return null;
}
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/lounge/controllers/MyCharacterController.tsx
git commit -m "feat(lounge): MyCharacterController — RAF 입력→좌표"
```

---

### Task 17: RemoteCharactersController — 원격 좌표 외부 노출

**Files:**
- Create: `apps/web/src/features/lounge/controllers/RemoteCharactersController.tsx`

Phase 1a에서는 PositionSyncController가 직접 setRemotePositions를 부모로 올려주므로
별도 컴포넌트 불필요. 본 task는 단순 re-export wrapper로 추상화 유지.

- [ ] **Step 1: 구현**

```tsx
'use client';
import type { Vec2 } from '../lib/geometry';

/**
 * 원격 캐릭터 좌표 type. PositionSyncController가 Map<identity, Vec2>로 부모에 전달.
 * 본 모듈은 그 타입의 export 표면.
 */
export type RemotePositions = Map<string, Vec2>;

/**
 * 미래 확장 여지: 원격 사용자 character/colorHue 통합 view.
 * Phase 1a는 좌표만 다룸. character/colorHue는 LiveKit metadata에서 별도 fetch.
 */
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/lounge/controllers/RemoteCharactersController.tsx
git commit -m "feat(lounge): RemoteCharactersController — 좌표 타입 re-export"
```

---

### Task 18: LoungeViewport — Canvas 2D 렌더링

**Files:**
- Create: `apps/web/src/features/lounge/components/LoungeViewport.tsx`

Phase 1a는 캐릭터를 색상 원으로 렌더 + 회색 단조 배경. 자산은 Phase 1b에서 통합.

- [ ] **Step 1: 구현**

```tsx
'use client';
import { useEffect, useRef, useState } from 'react';
import { useLocalParticipant, useRemoteParticipants, useSpeakingParticipants } from '@livekit/components-react';
import { SPATIAL_DEFAULTS } from '../lib/spatial-defaults';
import type { Vec2 } from '../lib/geometry';
import type { RemotePositions } from '../controllers/RemoteCharactersController';

interface ParticipantMetadata {
  loungeRole?: string;
  loungeCharacter?: string;
  loungeColorHue?: number;
}

function parseMetadata(raw: string | undefined): ParticipantMetadata {
  if (!raw) return {};
  try { return JSON.parse(raw) as ParticipantMetadata; } catch { return {}; }
}

interface Props {
  myPosition: Vec2;
  remotePositions: RemotePositions;
}

/**
 * Phase 1a: Canvas 2D. 회색 배경 + 본인/원격 캐릭터(색상 원).
 * 본인 중심 카메라 follow, 맵 가장자리 stop.
 * 좌상단에 본인 좌표 floating.
 */
export function LoungeViewport({ myPosition, remotePositions }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ w: 1280, h: 720 });
  const { localParticipant } = useLocalParticipant();
  const remoteParticipants = useRemoteParticipants({});
  const speaking = useSpeakingParticipants();
  const speakingSet = new Set(speaking.map((p) => p.identity));

  // resize observe
  useEffect(() => {
    if (!wrapperRef.current) return;
    const el = wrapperRef.current;
    const obs = new ResizeObserver(() => {
      setViewportSize({ w: el.clientWidth, h: el.clientHeight });
    });
    obs.observe(el);
    setViewportSize({ w: el.clientWidth, h: el.clientHeight });
    return () => obs.disconnect();
  }, []);

  // render
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    c.width = viewportSize.w;
    c.height = viewportSize.h;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    // 카메라: 본인 중심, 맵 가장자리 clamp
    const camX = Math.max(0, Math.min(SPATIAL_DEFAULTS.mapWidth - viewportSize.w, myPosition.x - viewportSize.w / 2));
    const camY = Math.max(0, Math.min(SPATIAL_DEFAULTS.mapHeight - viewportSize.h, myPosition.y - viewportSize.h / 2));

    // 배경 (회색 단조 — Phase 1b에서 실제 맵 이미지로 교체)
    ctx.fillStyle = '#2a2c33';
    ctx.fillRect(0, 0, viewportSize.w, viewportSize.h);

    // 맵 경계
    ctx.strokeStyle = '#3a3c43';
    ctx.lineWidth = 2;
    ctx.strokeRect(-camX, -camY, SPATIAL_DEFAULTS.mapWidth, SPATIAL_DEFAULTS.mapHeight);

    // 원격 캐릭터들
    for (const [identity, pos] of remotePositions) {
      const meta = parseMetadata(remoteParticipants.find((p) => p.identity === identity)?.metadata);
      const hue = meta.loungeColorHue ?? 0;
      drawCharacter(ctx, pos.x - camX, pos.y - camY, hue, speakingSet.has(identity), remoteParticipants.find((p) => p.identity === identity)?.name ?? identity);
    }

    // 본인 (최상위)
    const myMeta = parseMetadata(localParticipant?.metadata);
    drawCharacter(ctx, myPosition.x - camX, myPosition.y - camY, myMeta.loungeColorHue ?? 0, speakingSet.has(localParticipant?.identity ?? ''), localParticipant?.name ?? '나', true);

    // 좌상단 좌표 floating
    ctx.fillStyle = 'rgba(161, 161, 170, 0.9)';  // zinc-400
    ctx.font = '12px ui-monospace, monospace';
    ctx.fillText(`(x: ${Math.round(myPosition.x)}, y: ${Math.round(myPosition.y)})`, 12, 24);
  }, [myPosition, remotePositions, viewportSize, remoteParticipants, localParticipant, speakingSet]);

  return (
    <div ref={wrapperRef} className="relative h-full w-full overflow-hidden bg-[#1e1f22]">
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}

function drawCharacter(ctx: CanvasRenderingContext2D, x: number, y: number, hue: number, isSpeaking: boolean, name: string, isSelf = false) {
  const r = SPATIAL_DEFAULTS.characterSize / 2;
  // ring (speaking → orange, 본인 → 파랑, 다른 사람 → 회색)
  if (isSpeaking) {
    ctx.strokeStyle = '#f97316';  // orange-500
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, r + 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  // body (hue-rotate equivalent: HSL)
  ctx.fillStyle = `hsl(${hue}, 60%, 55%)`;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  // 본인 표시 outline
  if (isSelf) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  // 닉네임
  ctx.fillStyle = '#e4e4e7';  // zinc-200
  ctx.font = '12px ui-sans-serif, system-ui';
  ctx.textAlign = 'center';
  ctx.fillText(name, x, y - r - 6);
  ctx.textAlign = 'start';
}
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/lounge/components/LoungeViewport.tsx
git commit -m "feat(lounge): LoungeViewport — Canvas 2D 임시 색상 원 + 카메라"
```

---

### Task 19: NearbyVideoPanel — 거리순 8명(데스크톱)/4명(모바일)

**Files:**
- Create: `apps/web/src/features/lounge/components/NearbyVideoPanel.tsx`

- [ ] **Step 1: 구현**

```tsx
'use client';
import { useEffect, useMemo } from 'react';
import { ParticipantTile, useRemoteParticipants } from '@livekit/components-react';
import { RemoteTrackPublication, Track } from 'livekit-client';
import { SPATIAL_DEFAULTS } from '../lib/spatial-defaults';
import { distance } from '../lib/geometry';
import type { RemotePositions } from '../controllers/RemoteCharactersController';

interface Props {
  myPosition: { x: number; y: number };
  remotePositions: RemotePositions;
  isMobile: boolean;
}

export function NearbyVideoPanel({ myPosition, remotePositions, isMobile }: Props) {
  const remoteParticipants = useRemoteParticipants({});
  const cap = isMobile ? SPATIAL_DEFAULTS.nearbyVideoCapMobile : SPATIAL_DEFAULTS.nearbyVideoCapDesktop;

  const sorted = useMemo(() => {
    return remoteParticipants
      .map((p) => {
        const pos = remotePositions.get(p.identity);
        if (!pos) return null;
        return { participant: p, dist: distance(myPosition, pos) };
      })
      .filter((x): x is { participant: typeof remoteParticipants[0]; dist: number } => x !== null)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, cap);
  }, [remoteParticipants, remotePositions, myPosition.x, myPosition.y, cap]);

  const visibleIds = new Set(sorted.map((s) => s.participant.identity));

  // 비디오 selective subscribe — visible만 ON
  useEffect(() => {
    for (const p of remoteParticipants) {
      const pub = p.getTrackPublication(Track.Source.Camera);
      if (pub instanceof RemoteTrackPublication) {
        pub.setSubscribed(visibleIds.has(p.identity));
      }
    }
  }, [remoteParticipants, visibleIds]);

  return (
    <aside className="flex h-full w-72 flex-col gap-2 overflow-y-auto border-l border-[#202225] bg-[#2a2c33] p-2">
      <div className="text-[10px] uppercase tracking-wide text-zinc-500">근접 사용자 ({sorted.length}/{cap})</div>
      {sorted.map(({ participant }) => {
        const pub = participant.getTrackPublication(Track.Source.Camera);
        if (!pub) return null;
        return (
          <div key={participant.identity} className="aspect-video overflow-hidden rounded-lg bg-zinc-900">
            <ParticipantTile trackRef={{ participant, publication: pub, source: Track.Source.Camera }} />
          </div>
        );
      })}
      {sorted.length === 0 && <div className="text-xs text-zinc-500">근처에 사용자가 없습니다</div>}
    </aside>
  );
}
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/lounge/components/NearbyVideoPanel.tsx
git commit -m "feat(lounge): NearbyVideoPanel — 거리순 비디오"
```

---

### Task 20: LoungeControlBar — 마이크/카메라/나가기

**Files:**
- Create: `apps/web/src/features/lounge/components/LoungeControlBar.tsx`

- [ ] **Step 1: 구현**

```tsx
'use client';
import { Mic, MicOff, Video as VideoIcon, VideoOff, LogOut } from 'lucide-react';
import { useLocalParticipant } from '@livekit/components-react';
import { Track } from 'livekit-client';

interface Props {
  onLeave: () => void;
}

export function LoungeControlBar({ onLeave }: Props) {
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();

  return (
    <div className="flex h-12 items-center justify-center gap-3 border-t border-[#202225] bg-[#2c2e35]">
      <button
        onClick={() => localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)}
        className={`rounded-lg p-2 transition-colors ${isMicrophoneEnabled ? 'text-zinc-300 hover:bg-zinc-700' : 'text-red-400 hover:bg-zinc-700'}`}
        aria-label={isMicrophoneEnabled ? '마이크 끄기' : '마이크 켜기'}
      >
        {isMicrophoneEnabled ? <Mic size={18} /> : <MicOff size={18} />}
      </button>
      <button
        onClick={() => localParticipant.setCameraEnabled(!isCameraEnabled)}
        className={`rounded-lg p-2 transition-colors ${isCameraEnabled ? 'text-zinc-300 hover:bg-zinc-700' : 'text-zinc-500 hover:bg-zinc-700'}`}
        aria-label={isCameraEnabled ? '카메라 끄기' : '카메라 켜기'}
      >
        {isCameraEnabled ? <VideoIcon size={18} /> : <VideoOff size={18} />}
      </button>
      <button
        onClick={onLeave}
        className="rounded-lg bg-red-700/80 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-600"
      >
        <span className="inline-flex items-center gap-1"><LogOut size={14} />나가기</span>
      </button>
    </div>
  );
}
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/lounge/components/LoungeControlBar.tsx
git commit -m "feat(lounge): LoungeControlBar — 마이크/카메라/나가기"
```

---

### Task 21: LoungePanel — 미연결 진입 화면

**Files:**
- Create: `apps/web/src/features/lounge/components/LoungePanel.tsx`

- [ ] **Step 1: 구현**

```tsx
'use client';
import { Coffee } from 'lucide-react';
import { useLoungeRoster } from '../hooks/useLoungeRoster';

interface Props {
  classId: string;
  onEnter: () => void;
  isVideoTabConnected: boolean;
  isConnecting: boolean;
  error: string | null;
}

export function LoungePanel({ classId, onEnter, isVideoTabConnected, isConnecting, error }: Props) {
  const { count } = useLoungeRoster(classId);
  const disabled = isVideoTabConnected || isConnecting;

  return (
    <div className="flex h-full flex-col items-center justify-center gap-4">
      <Coffee size={48} className="text-zinc-600" />
      <h2 className="text-lg font-semibold text-zinc-200">라운지</h2>
      <p className="text-zinc-400">근접 사용자끼리 음성·비디오로 자유롭게 대화할 수 있습니다</p>
      <p className="text-xs text-zinc-500">현재 {count}명 활동 중</p>
      {isVideoTabConnected && (
        <p className="text-sm text-yellow-400">강의 탭에서 먼저 나가주세요</p>
      )}
      {error && <p className="text-sm text-red-400">{error}</p>}
      <button
        onClick={onEnter}
        disabled={disabled}
        className="rounded-lg bg-orange-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isConnecting ? '연결 중...' : '라운지 입장'}
      </button>
    </div>
  );
}
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/lounge/components/LoungePanel.tsx
git commit -m "feat(lounge): LoungePanel — 미연결 진입 CTA"
```

---

### Task 22: LoungeRoom — LiveKitRoom + 컨트롤러 통합

**Files:**
- Create: `apps/web/src/features/lounge/components/LoungeRoom.tsx`

- [ ] **Step 1: 구현**

```tsx
'use client';
import { useEffect, useMemo, useState } from 'react';
import { LiveKitRoom, RoomAudioRenderer, useLocalParticipant } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { LoungeViewport } from './LoungeViewport';
import { NearbyVideoPanel } from './NearbyVideoPanel';
import { LoungeControlBar } from './LoungeControlBar';
import { PositionSyncController } from '../controllers/PositionSyncController';
import { SpatialAudioController } from '../controllers/SpatialAudioController';
import { MyCharacterController } from '../controllers/MyCharacterController';
import { useTrackPositions } from '../controllers/useTrackPositions';
import type { RemotePositions } from '../controllers/RemoteCharactersController';
import type { Vec2 } from '../lib/geometry';
import { randomSpawn } from '../lib/geometry';
import { SPATIAL_DEFAULTS } from '../lib/spatial-defaults';

interface Props {
  token: string;
  serverUrl: string;
  onLeave: () => void;
}

export function LoungeRoom({ token, serverUrl, onLeave }: Props) {
  return (
    <LiveKitRoom
      token={token}
      serverUrl={serverUrl}
      connect={true}
      onDisconnected={onLeave}
      audio={true}
      video={true}
      className="relative flex h-full flex-col"
    >
      <RoomAudioRenderer />
      <LoungeRoomBody onLeave={onLeave} />
    </LiveKitRoom>
  );
}

function LoungeRoomBody({ onLeave }: { onLeave: () => void }) {
  const [myPosition, setMyPosition] = useState<Vec2>(() => randomSpawn(SPATIAL_DEFAULTS.mapWidth, SPATIAL_DEFAULTS.mapHeight, SPATIAL_DEFAULTS.spawnMargin));
  const [remotePositions, setRemotePositions] = useState<RemotePositions>(new Map());
  const [inputs, setInputs] = useState({ dx: 0, dy: 0 });

  // 키보드 입력
  useEffect(() => {
    const keys = new Set<string>();
    function update() {
      let dx = 0, dy = 0;
      if (keys.has('ArrowLeft') || keys.has('a') || keys.has('A')) dx -= 1;
      if (keys.has('ArrowRight') || keys.has('d') || keys.has('D')) dx += 1;
      if (keys.has('ArrowUp') || keys.has('w') || keys.has('W')) dy -= 1;
      if (keys.has('ArrowDown') || keys.has('s') || keys.has('S')) dy += 1;
      setInputs({ dx, dy });
    }
    function down(e: KeyboardEvent) { keys.add(e.key); update(); }
    function up(e: KeyboardEvent) { keys.delete(e.key); update(); }
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // Web Audio context (사용자 first interaction 후 생성)
  const audioContext = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const ACtor = window.AudioContext || (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    return ACtor ? new ACtor() : null;
  }, []);

  const isMobile = useMemo(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches, []);

  const audioTrackPositions = useTrackPositions(remotePositions, Track.Source.Microphone);

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-1 overflow-hidden">
        <div className="flex-1">
          <LoungeViewport myPosition={myPosition} remotePositions={remotePositions} />
        </div>
        {!isMobile && <NearbyVideoPanel myPosition={myPosition} remotePositions={remotePositions} isMobile={false} />}
      </div>
      <LoungeControlBar onLeave={onLeave} />
      <MyCharacterController inputs={inputs} setMyPosition={setMyPosition} />
      <PositionSyncController myPosition={myPosition} setRemotePositions={setRemotePositions} />
      {audioContext && (
        <SpatialAudioController
          trackPositions={audioTrackPositions}
          myPosition={myPosition}
          audioContext={audioContext}
          isMobile={isMobile}
        />
      )}
    </div>
  );
}
```

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/lounge/components/LoungeRoom.tsx
git commit -m "feat(lounge): LoungeRoom — LiveKitRoom + controllers 통합"
```

---

### Task 23: TabBar — 'lounge' 추가

**Files:**
- Modify: `apps/web/src/components/layout/TabBar.tsx`

- [ ] **Step 1: TabId 확장 + 'lounge' tab 정의**

기존 TABS 배열에 `{ id: 'lounge', label: '라운지', icon: Coffee }` 추가. `TabId` 타입에 `'lounge'` 유니온 추가.

```tsx
import { MessageSquare, Video, Coffee } from 'lucide-react';

export type TabId = 'chat' | 'video' | 'lounge';

const TABS = [
  { id: 'chat' as const, label: '채팅', icon: MessageSquare },
  { id: 'video' as const, label: '강의', icon: Video },
  { id: 'lounge' as const, label: '라운지', icon: Coffee },
] as const;
```

- [ ] **Step 2: typecheck (AppShell의 activeTab state도 'lounge' 허용해야 함)**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0 (또는 AppShell 쪽 분기 누락 에러 — Task 24에서 처리)

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/components/layout/TabBar.tsx
git commit -m "feat(lounge): TabBar에 '라운지' 탭 추가"
```

---

### Task 24: AppShell — LoungePanel 분기 + 상호 배타 가드

**Files:**
- Modify: `apps/web/src/components/layout/AppShell.tsx`

- [ ] **Step 1: 라운지 connection state + tab 분기 추가**

AppShell 상단(다른 hooks 옆)에 추가:

```tsx
import { useLoungeConnection } from '@/features/lounge/hooks/useLoungeConnection';
import { LoungePanel } from '@/features/lounge/components/LoungePanel';
import { LoungeRoom } from '@/features/lounge/components/LoungeRoom';
```

state 영역:

```tsx
const { connection: loungeConn, error: loungeError, isConnecting: loungeConnecting, connect: loungeConnect, disconnect: loungeDisconnect } = useLoungeConnection(selectedClassId);
const isVideoTabConnected = activeTab === 'video' && /* 강의 탭 LiveKitRoom 연결 여부 — 기존 상태 활용 */ false;  // TODO: 강의 탭 연결 상태 prop 전달
```

main 영역 분기:

```tsx
{activeTab === 'lounge' && selectedClassId && (
  loungeConn
    ? <LoungeRoom token={loungeConn.token} serverUrl={loungeConn.serverUrl} onLeave={loungeDisconnect} />
    : <LoungePanel
        classId={selectedClassId}
        onEnter={loungeConnect}
        isVideoTabConnected={isVideoTabConnected}
        isConnecting={loungeConnecting}
        error={loungeError}
      />
)}
```

상호 배타: 강의 탭에서 라운지로 전환할 때 강의 connection이 활성이면 toast 안내 + 차단. 또는 라운지 들어가면 강의 자동 disconnect (기존 useVoiceChannel 패턴과 유사).

MVP 간단: 탭 클릭으로 전환 시 양쪽 disconnect 자동 (LiveKitRoom unmount → 자동 leave). 추가 가드 없이 동작 가능.

- [ ] **Step 2: typecheck**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: exit 0

- [ ] **Step 3: 로컬 dev 서버 기동**

```bash
pnpm dev > /tmp/dev-lounge.log 2>&1 &
sleep 8
```

브라우저로 `http://localhost:3000/channels/<classId>/<channelId>` → 라운지 탭 클릭 → 입장 → 화살표 키 이동 → 다른 탭/세션에서 동일 라운지 입장 → 가까이 가면 서로 소리 들리는지 검증.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(lounge): AppShell — LoungePanel/LoungeRoom 분기 + 탭 전환 자동 leave"
```

---

## Self-Review (작성자 체크)

### 1. Spec coverage
- ✅ 4.1 LiveKit 룸 (`class-{classId}-lounge`) — Task 6
- ✅ 4.2 위치 동기화 (DataChannel, 100ms) — Task 14
- ✅ 4.3 맵 사양 (6400×3600, 카메라, 이동 350 px/sec) — Task 2, 16, 18
- ✅ 4.4 Spatial Audio (PannerNode + GainNode + hysteresis) — Task 15
- ✅ 4.5 비디오 (selective subscribe, 거리 sort) — Task 19
- ✅ 4.6 탭 구조 — Task 23
- ✅ 4.7 상호 배타 — Task 24 (탭 전환 자동 leave로 단순화)
- ✅ 캐릭터 metadata 전파 (LiveKit participant.metadata) — Task 6 + Task 18
- ✅ 랜덤 스폰 — Task 3, 22
- ✅ 좌표 floating 표시 — Task 18

**Phase 1a 미포함 (Phase 1b로):**
- 메가폰, 조감 grid 등 권한자 도구
- Kenney 자산 통합, 실제 sprite/맵 PNG
- LoungeCharacterPicker 모달
- 클래스 설정 hub에 라운지 맵 드롭다운
- LICENSE.md

### 2. Placeholder scan
- Task 9에 "구체 mock 형식은 기존 테스트의 패턴 따라가기" — 약한 placeholder. 구현 단계에서 기존 webhook test 보고 패턴 재현 OK. 일단 두되 implementer가 의문 시 ask.
- Task 24에 `isVideoTabConnected = ... false  // TODO` — placeholder. 강의 탭 connection state는 AppShell에서 이미 추적 중일 가능성. implementer가 grep으로 찾아 prop 전달. 명시.

### 3. Type 일관성
- `Vec2`는 geometry.ts에서 정의, 모든 controller/component에서 import — 일관
- `RemotePositions = Map<string, Vec2>` — RemoteCharactersController에서 export, 통일
- `TrackPosition` (useTrackPositions에서 export) — SpatialAudioController에서 import
- `LoungeProfile`, `LoungeConnection` 인터페이스 일관

## 다음 단계

Phase 1a 24 task 완료 후:
1. **로컬 PoC 30명 stress test** (스크립트로 fake 클라이언트 시뮬 또는 베타 사용자 모집)
2. **운영 배포** (별도 worktree, deploy.sh 활용)
3. **Phase 1b plan 작성**: LoungeCharacterPicker, Kenney 자산 통합, 맵 프리셋, 권한자 도구(메가폰·조감 grid), 클래스 설정 hub
