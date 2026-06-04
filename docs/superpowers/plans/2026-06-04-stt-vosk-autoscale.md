# STT Vosk 온디맨드 자동 증설 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 슬롯이 부족해지면 STT 호스트에서 Vosk 컨테이너를 자동으로 한 대 더 띄워 연결하고, 한가해지면 안전하게 회수한다.

**Architecture:** 컨트롤 플레인(Campfire API)이 live 슬롯 사용량으로 "희망 컨테이너 집합"을 계산하고, STT 호스트의 리코실러 데몬(systemd, ~15초)이 HMAC으로 이를 조회해 `docker compose` start/stop으로 수렴시킨다. nginx/컨테이너는 `daglo-1..M`을 미리 정적 등록해 reload가 영구 불필요하다. 데이터 플레인(브라우저↔Vosk WSS 직결)과 `allocateSlot()`은 건드리지 않는다 — 희망수는 폴링 시점에 live 사용량으로 계산하므로 슬롯 할당 핫패스에 코드를 얹지 않는다(스펙 대비 더 안전한 정제).

**Tech Stack:** TypeScript(Next.js App Router, vitest), Redis(`redis` 클라이언트), bash + systemd + docker compose, nginx.

**Spec:** `docs/superpowers/specs/2026-06-04-stt-vosk-autoscale-design.md`

---

## File Structure

**앱(컨트롤 플레인):**
- Create `apps/web/src/lib/stt-autoscale.ts` — 순수 계산 함수(희망수/수렴 액션/스케일다운 가드). Redis 무의존.
- Create `apps/web/src/lib/stt-autoscale.test.ts` — 순수 함수 테이블 테스트.
- Modify `apps/web/src/lib/env.ts` — STT autoscale env 5종 추가.
- Modify `apps/web/src/lib/stt-pool.ts` — `seedAutoscaleStatuses()`, `computeScaleTarget()` 추가(기존 함수 무수정).
- Create `apps/web/src/app/api/v1/stt/scale-target/route.ts` + `route.test.ts`
- Create `apps/web/src/app/api/v1/stt/scale-status/route.ts` + `route.test.ts`

**인프라(데이터 플레인 호스트):**
- Modify `infra/docker/docker-compose.stt.yml` — `daglo-vosk-server-2..4` 추가.
- Modify `infra/nginx/stt.conf` — upstream/location `daglo-2..4` 추가.
- Create `infra/terraform-stt/stt-autoscaler.sh` — 리코실러 스크립트(리뷰/배포 미러).
- Modify `infra/terraform-stt/cloud-init-stt.yml` — 위 전부 인라인 + systemd 등록.

**측정/문서:**
- Create `scripts/stt-loadtest/` — 용량 측정 하니스.
- Modify `infra/terraform-stt/terraform.tfvars.example` — 신규 var 예시.

---

## Task 1: Autoscale env 추가

**Files:**
- Modify: `apps/web/src/lib/env.ts:77-99` (stt 블록)
- Test: 기존 env 로딩에 포함 (별도 테스트 없음 — optional() 기본값 패턴)

- [ ] **Step 1: stt 블록에 autoscale env 5종 추가**

`apps/web/src/lib/env.ts`의 `stt: { ... }` 안, `publicEnabled` 줄 **앞**에 추가:

```typescript
    /** 자동 증설 마스터 스위치. 'true'가 아니면 리코실러 no-op(기존 정적 동작). */
    autoscaleEnabled: optional('STT_AUTOSCALE_ENABLED', 'false'),
    /** S — Vosk 컨테이너 1개가 동시에 처리하는 강의(슬롯) 수. 측정값. */
    slotsPerContainer: optional('STT_SLOTS_PER_CONTAINER', '3'),
    /** M — 호스트 1대에 띄울 수 있는 최대 컨테이너 수. 측정값. */
    maxContainers: optional('STT_MAX_CONTAINERS', '4'),
    /** 웜 스페어(여유) 슬롯. '' 이면 slotsPerContainer 값으로 폴백(한 컨테이너분). */
    warmSpareSlots: optional('STT_WARM_SPARE_SLOTS', ''),
    /** 스케일다운 쿨다운(초). 여유가 이 시간 지속돼야 한 대 감축. */
    scaledownCooldownSec: optional('STT_SCALEDOWN_COOLDOWN_SEC', '600'),
```

- [ ] **Step 2: 타입체크로 검증**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS (exit 0)

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/lib/env.ts
git commit -m "feat(stt): ⚙️ autoscale env 5종 추가 (enabled/S/M/spare/cooldown)"
```

---

## Task 2: 순수 계산 함수 (희망수/수렴/스케일다운 가드)

**Files:**
- Create: `apps/web/src/lib/stt-autoscale.ts`
- Test: `apps/web/src/lib/stt-autoscale.test.ts`

- [ ] **Step 1: 실패하는 테스트 작성**

`apps/web/src/lib/stt-autoscale.test.ts`:

```typescript
/**
 * stt-autoscale 순수 함수 단위 테스트.
 * Redis/시간 의존 없음 — 전부 입력→출력 결정적.
 */
import { describe, expect, it } from 'vitest';
import { computeDesiredCount, applyScaleDownGuard } from './stt-autoscale';

describe('computeDesiredCount', () => {
  const base = { slotsPerContainer: 3, maxContainers: 4, warmSpareSlots: 3 };

  it('강의 0개 — 베이스 1대만 (스페어가 베이스 여유로 흡수)', () => {
    expect(computeDesiredCount({ ...base, activeClasses: 0 })).toBe(1);
  });

  it('강의가 베이스 용량(3)에 차면 미리 2대', () => {
    expect(computeDesiredCount({ ...base, activeClasses: 3 })).toBe(2);
  });

  it('강의 6개 — 3대', () => {
    expect(computeDesiredCount({ ...base, activeClasses: 6 })).toBe(3);
  });

  it('M(4) 천장 — 강의 100개여도 4대', () => {
    expect(computeDesiredCount({ ...base, activeClasses: 100 })).toBe(4);
  });

  it('최소 1대 보장', () => {
    expect(computeDesiredCount({ ...base, activeClasses: 0, warmSpareSlots: 0 })).toBe(1);
  });

  it('slotsPerContainer 0 방어 — 0으로 나누지 않음', () => {
    expect(
      computeDesiredCount({ activeClasses: 2, slotsPerContainer: 0, maxContainers: 4, warmSpareSlots: 0 }),
    ).toBe(2);
  });
});

describe('applyScaleDownGuard', () => {
  const base = { busyContainerCount: 1, msSinceLastChange: 999_999, cooldownMs: 600_000 };

  it('스케일업은 쿨다운 무관 즉시 허용', () => {
    expect(
      applyScaleDownGuard({ ...base, proposedCount: 3, currentRunningCount: 1 }),
    ).toBe(3);
  });

  it('쿨다운 미경과 — 현재 유지(감축 보류)', () => {
    expect(
      applyScaleDownGuard({ ...base, proposedCount: 1, currentRunningCount: 3, msSinceLastChange: 1000 }),
    ).toBe(3);
  });

  it('쿨다운 경과 — 한 번에 1대만 감축', () => {
    expect(
      applyScaleDownGuard({ ...base, proposedCount: 1, currentRunningCount: 3 }),
    ).toBe(2);
  });

  it('바쁜 컨테이너 수 미만으로는 절대 감축 안 함', () => {
    expect(
      applyScaleDownGuard({ ...base, proposedCount: 1, currentRunningCount: 3, busyContainerCount: 3 }),
    ).toBe(3);
  });

  it('최소 1대 보장', () => {
    expect(
      applyScaleDownGuard({ ...base, proposedCount: 0, currentRunningCount: 1, busyContainerCount: 0 }),
    ).toBe(1);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test stt-autoscale`
Expected: FAIL ("Cannot find module './stt-autoscale'")

- [ ] **Step 3: 구현 작성**

`apps/web/src/lib/stt-autoscale.ts`:

```typescript
/**
 * STT 자동 증설 순수 계산 (docs/superpowers/specs/2026-06-04-stt-vosk-autoscale-design.md § 6).
 *
 * Redis/시간 의존 없음 — 입력→출력 결정적. Redis 연동은 stt-pool.computeScaleTarget()이 담당.
 */

export interface DesiredCountParams {
  /** 현재 활성 강의(슬롯) 수 — 풀 전체 합. */
  activeClasses: number;
  /** S — 컨테이너당 슬롯. */
  slotsPerContainer: number;
  /** M — 호스트당 최대 컨테이너. */
  maxContainers: number;
  /** 웜 스페어 슬롯. */
  warmSpareSlots: number;
}

/** 희망 컨테이너 수 = clamp(ceil((active + spare)/S), 1, M). */
export function computeDesiredCount(p: DesiredCountParams): number {
  const denom = Math.max(1, p.slotsPerContainer);
  const raw = Math.ceil((p.activeClasses + p.warmSpareSlots) / denom);
  return Math.min(p.maxContainers, Math.max(1, raw));
}

export interface ScaleDownGuardParams {
  /** computeDesiredCount가 제안한 수. */
  proposedCount: number;
  /** 현재 가동 중인 컨테이너 수. */
  currentRunningCount: number;
  /** 활성 슬롯이 1개 이상인(=비어있지 않은) 컨테이너 수. */
  busyContainerCount: number;
  /** 마지막 running 집합 변경 후 경과(ms). */
  msSinceLastChange: number;
  /** 쿨다운(ms). */
  cooldownMs: number;
}

/**
 * 스케일다운 안전 가드.
 * - 스케일업(proposed >= current): 즉시 허용.
 * - 스케일다운: 쿨다운 경과 시에만, 한 틱에 1대씩, busy 컨테이너 수 미만 금지, 최소 1대.
 */
export function applyScaleDownGuard(p: ScaleDownGuardParams): number {
  const floor = Math.max(1, p.busyContainerCount);
  if (p.proposedCount >= p.currentRunningCount) {
    return Math.max(floor, p.proposedCount);
  }
  if (p.msSinceLastChange < p.cooldownMs) {
    return p.currentRunningCount; // 쿨다운 미경과 — 감축 보류
  }
  return Math.max(floor, p.proposedCount, p.currentRunningCount - 1);
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test stt-autoscale`
Expected: PASS (전체 green)

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/stt-autoscale.ts apps/web/src/lib/stt-autoscale.test.ts
git commit -m "feat(stt): ✨ 자동 증설 순수 계산 함수 + 테이블 테스트"
```

---

## Task 3: Redis 연동 — 상태 시드 + 희망상태 계산

**Files:**
- Modify: `apps/web/src/lib/stt-pool.ts` (신규 export 2개 추가, 기존 함수 무수정)

**배경:** `getStatus()`는 키가 없으면 'up' 기본값(stt-pool.ts:149-152). autoscale ON일 때 `daglo-2..M`이 가동 전인데 'up'으로 잡혀 `allocateSlot`이 미가동 컨테이너로 라우팅하면 안 된다. 그래서 부팅/첫 계산 시 베이스(첫 인스턴스)를 제외한 나머지를 명시적으로 'down' 시드한다.

- [ ] **Step 1: import 추가**

`apps/web/src/lib/stt-pool.ts` 상단 import 블록(18행 `import { env } from './env';` 뒤)에 추가:

```typescript
import {
  computeDesiredCount,
  applyScaleDownGuard,
} from './stt-autoscale';
```

- [ ] **Step 2: 파일 끝에 시드 + 계산 함수 추가**

`apps/web/src/lib/stt-pool.ts` 맨 끝에 append:

```typescript
const AUTOSCALE_DESIRED_KEY = 'stt:autoscale:desired'; // JSON string[] — 마지막 희망 running 집합
const AUTOSCALE_CHANGED_KEY = 'stt:autoscale:changed-at'; // epoch ms (running 집합 마지막 변경)

/** env 숫자 파싱 헬퍼 (NaN/음수 방어). */
function envInt(raw: string, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

/**
 * autoscale ON일 때 베이스(첫 인스턴스) 외 나머지를 'down'으로 시드 (멱등, NX).
 * 이미 status 키가 있으면 건드리지 않음.
 */
export async function seedAutoscaleStatuses(): Promise<void> {
  if (env.stt.autoscaleEnabled !== 'true') return;
  const client = await getClient();
  const pool = await getPool();
  for (let i = 1; i < pool.length; i++) {
    await client.set(STATUS_KEY(pool[i].id), 'down', { NX: true });
  }
}

export interface ScaleTarget {
  enabled: boolean;
  /** 가동해야 할 daglo id 집합(순서 보존). enabled=false면 null(리코실러 no-op). */
  running: string[] | null;
  desiredCount: number;
  activeClasses: number;
}

/**
 * 리코실러가 폴링할 희망상태를 live 슬롯 사용량으로 계산.
 * allocateSlot 핫패스를 건드리지 않기 위해 폴링 시점에 산출한다.
 */
export async function computeScaleTarget(): Promise<ScaleTarget> {
  if (env.stt.autoscaleEnabled !== 'true') {
    return { enabled: false, running: null, desiredCount: 0, activeClasses: 0 };
  }
  await seedAutoscaleStatuses();
  const client = await getClient();
  const pool = await getPool();
  const orderedIds = pool.map((p) => p.id);

  let activeClasses = 0;
  let busyContainerCount = 0;
  let currentRunningCount = 0;
  for (const inst of pool) {
    const used = await client.sCard(SLOTS_KEY(inst.id));
    activeClasses += used;
    if (used > 0) busyContainerCount += 1;
    if ((await getStatus(client, inst.id)) === 'up') currentRunningCount += 1;
  }

  const slotsPerContainer = envInt(env.stt.slotsPerContainer, 3);
  const maxContainers = Math.min(envInt(env.stt.maxContainers, 4), orderedIds.length);
  const warmSpareSlots =
    env.stt.warmSpareSlots.trim() === ''
      ? slotsPerContainer
      : envInt(env.stt.warmSpareSlots, slotsPerContainer);
  const cooldownMs = envInt(env.stt.scaledownCooldownSec, 600) * 1000;

  const proposed = computeDesiredCount({
    activeClasses,
    slotsPerContainer,
    maxContainers,
    warmSpareSlots,
  });

  const changedAtRaw = await client.get(AUTOSCALE_CHANGED_KEY);
  const changedAt = changedAtRaw ? Number(changedAtRaw) : 0;
  const now = Date.now();
  const allowed = applyScaleDownGuard({
    proposedCount: proposed,
    currentRunningCount: Math.max(1, currentRunningCount),
    busyContainerCount,
    msSinceLastChange: changedAt === 0 ? Number.MAX_SAFE_INTEGER : now - changedAt,
    cooldownMs,
  });

  const running = orderedIds.slice(0, allowed);

  // running 집합이 바뀌었으면 변경 시각 갱신 (쿨다운 기준점).
  const prev = await client.get(AUTOSCALE_DESIRED_KEY);
  const next = JSON.stringify(running);
  if (prev !== next) {
    await client.set(AUTOSCALE_DESIRED_KEY, next);
    await client.set(AUTOSCALE_CHANGED_KEY, String(now));
  }

  return { enabled: true, running, desiredCount: allowed, activeClasses };
}
```

- [ ] **Step 3: 타입체크 + 기존 테스트 회귀 확인**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test stt-pool`
Expected: PASS (기존 stt-pool 테스트 green, 타입 0 에러)

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/lib/stt-pool.ts
git commit -m "feat(stt): ✨ 희망상태 계산 computeScaleTarget + 상태 시드"
```

---

## Task 4: API — POST /scale-target

**Files:**
- Create: `apps/web/src/app/api/v1/stt/scale-target/route.ts`
- Test: `apps/web/src/app/api/v1/stt/scale-target/route.test.ts`

**계약:** 리코실러가 HMAC 서명된 빈 JSON 바디로 POST. 응답에 가동해야 할 daglo 집합. HMAC은 기존 `verifyCallbackSignature`(`sha256(secret:rawBody)` hex, 헤더 `x-stt-signature`)를 그대로 재사용.

- [ ] **Step 1: 실패하는 테스트 작성**

`apps/web/src/app/api/v1/stt/scale-target/route.test.ts`:

```typescript
import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('@/lib/stt-pool', () => ({
  verifyCallbackSignature: vi.fn(),
  computeScaleTarget: vi.fn(),
}));

import { POST } from './route';
import { verifyCallbackSignature, computeScaleTarget } from '@/lib/stt-pool';

function reqWith(body: string): Request {
  return new Request('http://localhost/api/v1/stt/scale-target', {
    method: 'POST',
    body,
    headers: { 'x-stt-signature': 'sig', 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  vi.mocked(verifyCallbackSignature).mockReset();
  vi.mocked(computeScaleTarget).mockReset();
});

describe('POST /api/v1/stt/scale-target', () => {
  it('서명 실패 — 403', async () => {
    vi.mocked(verifyCallbackSignature).mockReturnValue(false);
    const res = await POST(reqWith('{}'));
    expect(res.status).toBe(403);
  });

  it('서명 통과 — 희망 집합 반환', async () => {
    vi.mocked(verifyCallbackSignature).mockReturnValue(true);
    vi.mocked(computeScaleTarget).mockResolvedValue({
      enabled: true,
      running: ['daglo-1', 'daglo-2'],
      desiredCount: 2,
      activeClasses: 4,
    });
    const res = await POST(reqWith('{}'));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: { running: string[] } };
    expect(json.data.running).toEqual(['daglo-1', 'daglo-2']);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test scale-target`
Expected: FAIL ("Cannot find module './route'")

- [ ] **Step 3: 구현 작성**

`apps/web/src/app/api/v1/stt/scale-target/route.ts`:

```typescript
/**
 * POST /api/v1/stt/scale-target
 *
 * STT 호스트 리코실러가 폴링하는 희망상태 엔드포인트.
 * 인증: HMAC (X-Stt-Signature, STT_CALLBACK_SECRET) — upload-complete와 동일.
 *
 * 응답 200: { data: { enabled, running, desiredCount, activeClasses } }
 *   - enabled=false 또는 running=null이면 리코실러는 아무것도 하지 않음.
 */
import { NextResponse } from 'next/server';
import { computeScaleTarget, verifyCallbackSignature } from '@/lib/stt-pool';

export async function POST(req: Request): Promise<NextResponse> {
  const rawBody = await req.text();
  const signature = req.headers.get('x-stt-signature');
  if (!verifyCallbackSignature(rawBody, signature)) {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'Invalid signature' } },
      { status: 403 },
    );
  }
  const target = await computeScaleTarget();
  return NextResponse.json({ data: target });
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test scale-target`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/api/v1/stt/scale-target/
git commit -m "feat(stt): ✨ POST /scale-target — 리코실러 희망상태 조회 (HMAC)"
```

---

## Task 5: API — POST /scale-status

**Files:**
- Create: `apps/web/src/app/api/v1/stt/scale-status/route.ts`
- Test: `apps/web/src/app/api/v1/stt/scale-status/route.test.ts`

**계약:** 리코실러가 컨테이너 헬스 확인 후 up/down을 보고. 바디 `{ statuses: [{ dagloId, status }] }`.

- [ ] **Step 1: 실패하는 테스트 작성**

`apps/web/src/app/api/v1/stt/scale-status/route.test.ts`:

```typescript
import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('@/lib/stt-pool', () => ({
  verifyCallbackSignature: vi.fn(),
  markDagloUp: vi.fn(),
  markDagloDown: vi.fn(),
}));

import { POST } from './route';
import { verifyCallbackSignature, markDagloUp, markDagloDown } from '@/lib/stt-pool';

function reqWith(body: string): Request {
  return new Request('http://localhost/api/v1/stt/scale-status', {
    method: 'POST',
    body,
    headers: { 'x-stt-signature': 'sig', 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  vi.mocked(verifyCallbackSignature).mockReset().mockReturnValue(true);
  vi.mocked(markDagloUp).mockReset().mockResolvedValue(undefined);
  vi.mocked(markDagloDown).mockReset().mockResolvedValue(undefined);
});

describe('POST /api/v1/stt/scale-status', () => {
  it('서명 실패 — 403', async () => {
    vi.mocked(verifyCallbackSignature).mockReturnValue(false);
    const res = await POST(reqWith('{}'));
    expect(res.status).toBe(403);
  });

  it('up/down 보고 — 각각 mark 호출', async () => {
    const body = JSON.stringify({
      statuses: [
        { dagloId: 'daglo-2', status: 'up' },
        { dagloId: 'daglo-3', status: 'down' },
      ],
    });
    const res = await POST(reqWith(body));
    expect(res.status).toBe(200);
    expect(markDagloUp).toHaveBeenCalledWith('daglo-2');
    expect(markDagloDown).toHaveBeenCalledWith('daglo-3');
    const json = (await res.json()) as { data: { updated: number } };
    expect(json.data.updated).toBe(2);
  });

  it('잘못된 status 값은 무시', async () => {
    const body = JSON.stringify({ statuses: [{ dagloId: 'daglo-2', status: 'weird' }] });
    const res = await POST(reqWith(body));
    expect(res.status).toBe(200);
    expect(markDagloUp).not.toHaveBeenCalled();
    expect(markDagloDown).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test scale-status`
Expected: FAIL ("Cannot find module './route'")

- [ ] **Step 3: 구현 작성**

`apps/web/src/app/api/v1/stt/scale-status/route.ts`:

```typescript
/**
 * POST /api/v1/stt/scale-status
 *
 * STT 호스트 리코실러가 컨테이너 헬스 확인 후 up/down을 보고.
 * 인증: HMAC (X-Stt-Signature, STT_CALLBACK_SECRET).
 *
 * 요청: { statuses: [{ dagloId: string, status: 'up'|'down' }, ...] }
 * 응답 200: { data: { updated: number } }
 */
import { NextResponse } from 'next/server';
import { markDagloDown, markDagloUp, verifyCallbackSignature } from '@/lib/stt-pool';

interface StatusItem {
  dagloId?: string;
  status?: string;
}
interface ScaleStatusBody {
  statuses?: StatusItem[];
}

export async function POST(req: Request): Promise<NextResponse> {
  const rawBody = await req.text();
  const signature = req.headers.get('x-stt-signature');
  if (!verifyCallbackSignature(rawBody, signature)) {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'Invalid signature' } },
      { status: 403 },
    );
  }

  let body: ScaleStatusBody;
  try {
    body = JSON.parse(rawBody) as ScaleStatusBody;
  } catch {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Invalid JSON body' } },
      { status: 400 },
    );
  }

  let updated = 0;
  for (const item of body.statuses ?? []) {
    if (!item.dagloId) continue;
    if (item.status === 'up') {
      await markDagloUp(item.dagloId);
      updated += 1;
    } else if (item.status === 'down') {
      await markDagloDown(item.dagloId);
      updated += 1;
    }
  }

  return NextResponse.json({ data: { updated } });
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test scale-status`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/api/v1/stt/scale-status/
git commit -m "feat(stt): ✨ POST /scale-status — 리코실러 up/down 보고 (HMAC)"
```

---

## Task 6: docker-compose — daglo-vosk-server-2..4 추가

**Files:**
- Modify: `infra/docker/docker-compose.stt.yml`

**매핑:** `daglo-1` = `daglo-vosk-server`(포트 2700, 기존), `daglo-N`(N≥2) = `daglo-vosk-server-N`(포트 2699+N). 리코실러가 개별 start/stop 하도록 `restart: "no"` (베이스만 `unless-stopped`).

- [ ] **Step 1: Phase 2 주석 블록(35-52행)을 실제 서비스 3개로 교체**

`infra/docker/docker-compose.stt.yml`에서 `# Phase 2 증설 시 주석 해제...`부터 `#     service: daglo-vosk-server-2`까지(35-52행)를 아래로 교체:

```yaml
  # daglo-2..4 — 자동 증설 대상. 부팅 시엔 미가동(리코실러가 docker compose up/stop).
  daglo-vosk-server-2:
    image: public.ecr.aws/d2o0f9y6/glob/daglo-vosk:0.0.6
    container_name: daglo-vosk-server-2
    restart: "no"
    env_file:
      - /opt/stt/.env
    environment:
      - WEBSOCKET_HOST=0.0.0.0
      - WEBSOCKET_PORT=2701
    expose:
      - "2701"
    volumes:
      - /opt/stt/conversations:/app/conversations
    networks:
      - stt-net
    labels:
      service: daglo-vosk-server-2

  daglo-vosk-server-3:
    image: public.ecr.aws/d2o0f9y6/glob/daglo-vosk:0.0.6
    container_name: daglo-vosk-server-3
    restart: "no"
    env_file:
      - /opt/stt/.env
    environment:
      - WEBSOCKET_HOST=0.0.0.0
      - WEBSOCKET_PORT=2702
    expose:
      - "2702"
    volumes:
      - /opt/stt/conversations:/app/conversations
    networks:
      - stt-net
    labels:
      service: daglo-vosk-server-3

  daglo-vosk-server-4:
    image: public.ecr.aws/d2o0f9y6/glob/daglo-vosk:0.0.6
    container_name: daglo-vosk-server-4
    restart: "no"
    env_file:
      - /opt/stt/.env
    environment:
      - WEBSOCKET_HOST=0.0.0.0
      - WEBSOCKET_PORT=2703
    expose:
      - "2703"
    volumes:
      - /opt/stt/conversations:/app/conversations
    networks:
      - stt-net
    labels:
      service: daglo-vosk-server-4
```

- [ ] **Step 2: compose 문법 검증**

Run: `docker compose -f infra/docker/docker-compose.stt.yml config -q && echo OK`
Expected: `OK` (문법 에러 없음). *docker 미설치 환경이면 이 검증은 호스트/CI에서 수행하고 스킵.*

- [ ] **Step 3: Commit**

```bash
git add infra/docker/docker-compose.stt.yml
git commit -m "feat(stt): 🐳 daglo-vosk-server-2..4 추가 (자동 증설 대상, 미가동 시작)"
```

---

## Task 7: nginx — daglo-2..4 upstream/location 추가

**Files:**
- Modify: `infra/nginx/stt.conf`

- [ ] **Step 1: upstream 추가 (25-26행)**

`infra/nginx/stt.conf`의 25-26행을 교체:

```nginx
  upstream daglo-1 { server daglo-vosk-server:2700; }
  upstream daglo-2 { server daglo-vosk-server-2:2701; }
  upstream daglo-3 { server daglo-vosk-server-3:2702; }
  upstream daglo-4 { server daglo-vosk-server-4:2703; }
```

- [ ] **Step 2: location 추가 (Phase 2 주석 블록 50-57행 교체)**

`# Phase 2 증설 시 주석 해제.`부터 닫는 `# }`까지(50-57행)를 교체:

```nginx
    location /daglo-2 {
      rewrite ^/daglo-2/?(.*)$ /$1 break;
      proxy_pass http://daglo-2;
      proxy_http_version 1.1;
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection $connection_upgrade;
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    location /daglo-3 {
      rewrite ^/daglo-3/?(.*)$ /$1 break;
      proxy_pass http://daglo-3;
      proxy_http_version 1.1;
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection $connection_upgrade;
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    location /daglo-4 {
      rewrite ^/daglo-4/?(.*)$ /$1 break;
      proxy_pass http://daglo-4;
      proxy_http_version 1.1;
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection $connection_upgrade;
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
```

> ⚠️ nginx는 upstream의 `server` 호스트명을 시작 시 DNS 해석한다. `daglo-vosk-server-2..4`가 미가동이면 docker DNS에 없어 nginx가 기동 실패할 수 있다. 이를 막기 위해 Task 9 cloud-init에서 **베이스 4개 컨테이너를 `create`(미start)** 하거나, nginx `resolver` + 변수 proxy_pass를 쓴다. 아래 Step 3에서 검증 시 이 점을 반영(컨테이너가 compose에 정의돼 있으면 docker 내부 DNS에 등록되므로 `create` 상태로도 해석 가능).

- [ ] **Step 3: nginx 문법 검증**

Run: `docker run --rm -v "$PWD/infra/nginx/stt.conf:/etc/nginx/nginx.conf:ro" nginx:1.27-alpine nginx -t 2>&1 | tail -3`
Expected: `syntax is ok` / `test is successful` (TLS cert 부재 경고는 무시 — config 문법만 검증). *docker 미설치면 호스트/CI에서 수행.*

- [ ] **Step 4: Commit**

```bash
git add infra/nginx/stt.conf
git commit -m "feat(stt): 🔀 nginx daglo-2..4 upstream/location 정적 등록"
```

---

## Task 8: 리코실러 스크립트 (리뷰/배포 미러)

**Files:**
- Create: `infra/terraform-stt/stt-autoscaler.sh`

**동작:** 15초마다 `POST /scale-target`(HMAC) → 희망 집합 수신 → `docker ps`와 비교 → `docker compose up -d/stop` → WS 포트 헬스 확인 후 `POST /scale-status` 보고. `enabled=false`/`running=null`이면 no-op.

- [ ] **Step 1: 스크립트 작성**

`infra/terraform-stt/stt-autoscaler.sh`:

```bash
#!/usr/bin/env bash
# STT 자동 증설 리코실러.
# Campfire API 희망상태를 폴링해 docker compose 컨테이너를 수렴시킨다.
# 환경변수(/opt/stt/autoscaler.env): CAMPFIRE_API_BASE, STT_CALLBACK_SECRET
# 이 파일은 cloud-init이 /opt/stt/stt-autoscaler.sh 로 인라인 배포하는 미러본.
set -euo pipefail

ENV_FILE=/opt/stt/autoscaler.env
# shellcheck source=/dev/null
[ -f "$ENV_FILE" ] && source "$ENV_FILE"

API_BASE="${CAMPFIRE_API_BASE:?CAMPFIRE_API_BASE required}"
SECRET="${STT_CALLBACK_SECRET:?STT_CALLBACK_SECRET required}"
COMPOSE_DIR=/opt/stt

# daglo id -> compose service 매핑.
svc_for() {
  case "$1" in
    daglo-1) echo "daglo-vosk-server" ;;
    daglo-2) echo "daglo-vosk-server-2" ;;
    daglo-3) echo "daglo-vosk-server-3" ;;
    daglo-4) echo "daglo-vosk-server-4" ;;
    *) return 1 ;;
  esac
}
# daglo id -> WS 포트.
port_for() {
  case "$1" in
    daglo-1) echo 2700 ;; daglo-2) echo 2701 ;;
    daglo-3) echo 2702 ;; daglo-4) echo 2703 ;;
    *) return 1 ;;
  esac
}

# verifyCallbackSignature 호환: sha256(secret:body) hex.
sign() { printf '%s' "${SECRET}:$1" | sha256sum | awk '{print $1}'; }

api_post() { # $1=path $2=body
  local sig; sig="$(sign "$2")"
  curl -fsS -X POST "${API_BASE}$1" \
    -H "content-type: application/json" -H "x-stt-signature: ${sig}" \
    --data "$2" --max-time 10
}

# 1) 희망상태 조회
RESP="$(api_post /api/v1/stt/scale-target '{}')" || { echo "scale-target 호출 실패"; exit 0; }
ENABLED="$(echo "$RESP" | jq -r '.data.enabled')"
if [ "$ENABLED" != "true" ]; then echo "autoscale disabled — no-op"; exit 0; fi
mapfile -t WANT < <(echo "$RESP" | jq -r '.data.running[]?')
if [ "${#WANT[@]}" -eq 0 ]; then echo "running 비어있음 — no-op"; exit 0; fi

# 2) 수렴 — 희망에 있는 건 up, 없는 건(베이스 제외) 활성 슬롯 0일 때만 stop
ALL_IDS=(daglo-1 daglo-2 daglo-3 daglo-4)
declare -A WANTED; for id in "${WANT[@]}"; do WANTED[$id]=1; done

STATUS_ITEMS=()
for id in "${ALL_IDS[@]}"; do
  svc="$(svc_for "$id")" || continue
  port="$(port_for "$id")"
  running=false
  docker inspect -f '{{.State.Running}}' "$svc" 2>/dev/null | grep -q true && running=true
  if [ "${WANTED[$id]:-0}" = "1" ]; then
    if [ "$running" != true ]; then
      echo "start $svc"; (cd "$COMPOSE_DIR" && docker compose up -d "$svc")
    fi
    # WS 포트 헬스 — 컨테이너 내부에서 TCP 확인
    if docker exec "$svc" sh -c "nc -z 127.0.0.1 ${port}" 2>/dev/null; then
      STATUS_ITEMS+=("{\"dagloId\":\"$id\",\"status\":\"up\"}")
    else
      STATUS_ITEMS+=("{\"dagloId\":\"$id\",\"status\":\"down\"}")
    fi
  else
    # 베이스(daglo-1)는 절대 중지 안 함
    if [ "$id" != "daglo-1" ] && [ "$running" = true ]; then
      echo "stop $svc (희망 집합 밖)"; (cd "$COMPOSE_DIR" && docker compose stop "$svc")
    fi
    STATUS_ITEMS+=("{\"dagloId\":\"$id\",\"status\":\"down\"}")
  fi
done

# 3) 상태 보고
BODY="{\"statuses\":[$(IFS=,; echo "${STATUS_ITEMS[*]}")]}"
api_post /api/v1/stt/scale-status "$BODY" >/dev/null || echo "scale-status 보고 실패"
echo "reconcile done — want=${WANT[*]}"
```

- [ ] **Step 2: shellcheck + 실행권한**

Run: `shellcheck infra/terraform-stt/stt-autoscaler.sh && chmod +x infra/terraform-stt/stt-autoscaler.sh && echo OK`
Expected: `OK` (shellcheck 경고 0, 또는 SC1091 source 경고만 — 허용)

- [ ] **Step 3: Commit**

```bash
git add infra/terraform-stt/stt-autoscaler.sh
git commit -m "feat(stt): 🤖 리코실러 스크립트 — 희망상태 폴링→docker 수렴"
```

---

## Task 9: cloud-init — 인라인 배포 + systemd 등록

**Files:**
- Modify: `infra/terraform-stt/cloud-init-stt.yml`

**참고:** 기존 `docker-compose.yml`(69행), `nginx.conf`(160행), uploader systemd(314-341행), `runcmd`(347행~)을 본떠 동일 패턴으로 추가.

- [ ] **Step 1: write_files — daglo-2..4 서비스를 인라인 docker-compose에 추가**

`/opt/stt/docker-compose.yml`(69행 시작) 안의 services에 Task 6과 동일한 `daglo-vosk-server-2/3/4` 3블록을 nginx 서비스 앞에 추가. 포트 2701/2702/2703, `restart: "no"`, `labels.service` 포함. (Task 6 Step 1 YAML을 그대로 인라인)

- [ ] **Step 2: write_files — nginx.conf에 daglo-2..4 추가**

`/opt/stt/nginx.conf`(160행) 안에 Task 7과 동일한 upstream 3줄 + location 3블록 추가.

- [ ] **Step 3: write_files — autoscaler.env 추가**

uploader.env(216행) 블록 뒤에 추가:

```yaml
  - path: /opt/stt/autoscaler.env
    permissions: '0600'
    owner: root:root
    content: |
      CAMPFIRE_API_BASE=${campfire_api_base}
      STT_CALLBACK_SECRET=${stt_callback_secret}
```

- [ ] **Step 4: write_files — autoscaler 스크립트 인라인**

`upload-stt-oci.sh`(242행) 블록 뒤에 `/opt/stt/stt-autoscaler.sh`를 `permissions: '0755'`로 추가하고 Task 8 스크립트 본문을 인라인.

- [ ] **Step 5: write_files — systemd service + timer**

uploader timer(330행) 뒤에 추가:

```yaml
  - path: /etc/systemd/system/stt-autoscaler.service
    content: |
      [Unit]
      Description=STT autoscaler reconciler (oneshot)
      After=docker.service
      Requires=docker.service
      [Service]
      Type=oneshot
      ExecStart=/opt/stt/stt-autoscaler.sh

  - path: /etc/systemd/system/stt-autoscaler.timer
    content: |
      [Unit]
      Description=Run stt-autoscaler periodically (15s)
      [Timer]
      OnBootSec=90s
      OnUnitActiveSec=15s
      AccuracySec=1s
      Unit=stt-autoscaler.service
      [Install]
      WantedBy=timers.target
```

- [ ] **Step 6: runcmd — jq/netcat 설치 + 타이머 활성화**

`runcmd`에서 apt 설치 줄(357행)에 `jq netcat-openbsd` 추가, 그리고 uploader 타이머 활성화(399행) 뒤에 추가:

```yaml
  - systemctl enable --now stt-autoscaler.timer
```

- [ ] **Step 7: terraform 변수 선언 추가**

`infra/terraform-stt/` 변수 정의 파일(`variables.tf` 또는 `stt_hosts.tf` 내)에 `campfire_api_base` 변수가 없으면 추가하고, cloud-init 템플릿 `templatefile(...)` 호출 인자에 `campfire_api_base`와 `stt_callback_secret`을 넘기도록 매핑. (기존 `stt_callback_secret`은 terraform.tfvars.example:25에 이미 존재 — 동일 패턴)

```hcl
variable "campfire_api_base" {
  description = "Campfire API base URL (예: https://campfire.likelion.net)"
  type        = string
}
```

- [ ] **Step 8: cloud-init YAML 문법 검증**

Run: `python3 -c "import yaml,sys; yaml.safe_load(open('infra/terraform-stt/cloud-init-stt.yml'))" && echo OK`
Expected: `OK` (단, `${...}` terraform 보간이 yaml로는 유효하므로 통과). 보간 검증은 `terraform validate`(terraform 설치 시)로 별도 수행.

- [ ] **Step 9: Commit**

```bash
git add infra/terraform-stt/cloud-init-stt.yml infra/terraform-stt/variables.tf
git commit -m "feat(stt): 🚀 cloud-init 자동 증설 인라인 + stt-autoscaler.timer 등록"
```

---

## Task 10: STT_DAGLO_POOL 예시 + tfvars 갱신

**Files:**
- Modify: `infra/terraform-stt/terraform.tfvars.example`

- [ ] **Step 1: tfvars 예시에 autoscale 변수 추가**

`infra/terraform-stt/terraform.tfvars.example`에 추가:

```hcl
# 자동 증설 — 리코실러가 호출할 Campfire API base.
campfire_api_base = "https://campfire.likelion.net"
```

그리고 앱 측 env 예시(있으면 `.env.example` STT 섹션)에 `STT_DAGLO_POOL`이 daglo-1..4를 포함하도록 주석 예시 추가:

```bash
# 자동 증설 시 M=4 전부 등록 (status는 런타임 관리, daglo-1만 부팅 시 up)
# STT_DAGLO_POOL=[{"id":"daglo-1","url":"wss://stt.campfire.likelion.net/daglo-1","maxSlots":3},{"id":"daglo-2","url":"wss://stt.campfire.likelion.net/daglo-2","maxSlots":3},{"id":"daglo-3","url":"wss://stt.campfire.likelion.net/daglo-3","maxSlots":3},{"id":"daglo-4","url":"wss://stt.campfire.likelion.net/daglo-4","maxSlots":3}]
# STT_AUTOSCALE_ENABLED=false   # 측정·검증 끝나면 true
```

- [ ] **Step 2: Commit**

```bash
git add infra/terraform-stt/terraform.tfvars.example
git commit -m "docs(stt): 📝 autoscale tfvars/env 예시 (M=4 풀, campfire_api_base)"
```

---

## Task 11: 용량 측정 하니스 (Phase 0 — 기준 숫자 확보)

**Files:**
- Create: `scripts/stt-loadtest/load.mjs`
- Create: `scripts/stt-loadtest/README.md`

**목적:** S·M 측정. 단일 Vosk 컨테이너에 동시 WS 연결 N개를 열어 48kHz raw 0.5초 청크를 루프 전송, 응답 지연/에러를 CSV로 기록. `docker stats`는 호스트에서 병행 캡처.

- [ ] **Step 1: 부하 생성기 작성**

`scripts/stt-loadtest/load.mjs`:

```javascript
#!/usr/bin/env node
/**
 * STT 용량 측정 부하 생성기.
 * 사용: node load.mjs --url wss://host/daglo-1 --streams 3 --sample sample.raw --seconds 120
 * 출력: stdout CSV (ts_ms,stream,event,latency_ms)
 *
 * STT 오디오 계약(memory: stt-daglo-audio-contract): 48kHz raw PCM, 0.5초 청크.
 * 48000 * 2bytes * 0.5s = 48000 bytes/청크.
 */
import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, arr) => {
    if (cur.startsWith('--')) acc.push([cur.slice(2), arr[i + 1]]);
    return acc;
  }, []),
);
const url = args.url;
const streams = Number(args.streams ?? 1);
const seconds = Number(args.seconds ?? 60);
const CHUNK_BYTES = 48000; // 48kHz * 2byte * 0.5s
const audio = readFileSync(args.sample);

function log(stream, event, latency) {
  process.stdout.write(`${Date.now()},${stream},${event},${latency ?? ''}\n`);
}

function runStream(i) {
  return new Promise((resolve) => {
    const ws = new WebSocket(url);
    let offset = 0;
    let lastSentAt = 0;
    let timer;
    ws.on('open', () => {
      log(i, 'open');
      timer = setInterval(() => {
        if (offset + CHUNK_BYTES > audio.length) offset = 0; // 루프
        lastSentAt = Date.now();
        ws.send(audio.subarray(offset, offset + CHUNK_BYTES));
        offset += CHUNK_BYTES;
      }, 500);
    });
    ws.on('message', () => log(i, 'recv', Date.now() - lastSentAt));
    ws.on('error', (e) => log(i, `error:${e.message}`));
    ws.on('close', () => { clearInterval(timer); log(i, 'close'); resolve(); });
    setTimeout(() => ws.close(), seconds * 1000);
  });
}

log('-', 'config', `streams=${streams},seconds=${seconds}`);
await Promise.all(Array.from({ length: streams }, (_, i) => runStream(i + 1)));
log('-', 'done');
```

- [ ] **Step 2: README 작성 (측정 프로토콜)**

`scripts/stt-loadtest/README.md`:

```markdown
# STT 용량 측정 하니스

목적: 현재 호스트(4vCPU/8GB)에서 S(컨테이너당 강의)·M(호스트당 컨테이너)을 측정.

## 준비
- `npm i ws` (또는 워크스페이스 ws 사용)
- 48kHz raw PCM 샘플 `sample.raw` 준비 (기존 STT 픽스처 재사용, 없으면 짧은 음성 한 토막을 48kHz mono 16bit raw로 변환: `ffmpeg -i in.wav -ar 48000 -ac 1 -f s16le sample.raw`)

## S 측정 (컨테이너 1개)
스트림을 1→2→3…로 올리며 recv 지연/error 관찰. 지연이 급증하거나 error가 나오기 직전 = S.
```
node load.mjs --url wss://stt.campfire.likelion.net/daglo-1 --streams 3 --seconds 120 --sample sample.raw > s3.csv
```
호스트에서 병행: `docker stats daglo-vosk-server --no-stream` 주기 캡처.

## M 측정 (컨테이너 N개)
daglo-1..N을 띄우고 각각 S개 스트림 부하. 호스트 RAM/CPU가 포화되기 직전 = M.

## 결과 → env 반영
`STT_SLOTS_PER_CONTAINER=S`, `STT_MAX_CONTAINERS=M`으로 교체 후 재배포(코드 수정 없음).
```

- [ ] **Step 3: 문법 확인 (lint/parse)**

Run: `node --check scripts/stt-loadtest/load.mjs && echo OK`
Expected: `OK`

- [ ] **Step 4: Commit**

```bash
git add scripts/stt-loadtest/
git commit -m "feat(stt): 🧪 용량 측정 하니스 (S·M 부하 테스트 + 프로토콜)"
```

---

## Task 12: 전체 검증 + 문서 상태 갱신

**Files:**
- Modify: `docs/superpowers/specs/2026-06-04-stt-vosk-autoscale-design.md` (상태 갱신)

- [ ] **Step 1: 앱 전체 검증**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test stt`
Expected: PASS (stt-autoscale, scale-target, scale-status, stt-pool 전부 green)

- [ ] **Step 2: lint**

Run: `pnpm --filter @campfire/web lint`
Expected: PASS (exit 0)

- [ ] **Step 3: spec 상태 줄 갱신**

`docs/superpowers/specs/2026-06-04-stt-vosk-autoscale-design.md`의 `- 상태:` 줄을 `구현 완료 (측정·검증 후 STT_AUTOSCALE_ENABLED=true 전환 대기)`로 수정.

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/specs/2026-06-04-stt-vosk-autoscale-design.md
git commit -m "docs(stt): 📝 자동 증설 설계 상태 — 구현 완료로 갱신"
```

---

## 검증 / 롤아웃 순서 (구현 후)

1. 앱 배포 (env는 아직 `STT_AUTOSCALE_ENABLED=false` → 동작 변화 0, 정적 그대로)
2. STT 호스트 재프로비저닝(cloud-init) — daglo-2..4 정의 + 리코실러 타이머 배포 (disabled라 no-op)
3. **Task 11 측정** 실행 → S·M 확정 → env 교체
4. 스테이징/저부하 시간대에 `STT_AUTOSCALE_ENABLED=true` → `GET /api/v1/stt/health`로 슬롯 증가 시 daglo-2 자동 기동 확인
5. 천장(M) 도달 시 클라이언트 failover 흡수 + 알림 로그 확인
6. 스케일다운: 강의 종료 후 쿨다운(600s) 경과 시 daglo-2 자동 stop 확인

## 주의 / 민감 영역

- `allocateSlot()`(stt-pool.ts) **무수정** — 희망수는 폴링 시점 계산. 슬롯 할당 핫패스 영향 0.
- 데이터 플레인(브라우저↔Vosk WSS) 무수정. LiveKit 토큰/웹훅, Socket.io 무관.
- `deploy.sh`·`.env` 직접 수정 없음. nginx/docker-compose/cloud-init만 변경.
- HMAC은 기존 `verifyCallbackSignature`(`sha256(secret:rawBody)`) 재사용 — 새 인증 스킴 도입 안 함.
