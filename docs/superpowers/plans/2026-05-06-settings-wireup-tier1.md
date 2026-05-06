# Settings Wire-Up 1차 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 어드민 시스템 설정 페이지의 5개 키 (`site.maxUploadSize`, `site.allowedFileTypes`, `site.maxMessageLength`, `recording.enabled`, `auth.maxLoginAttempts`)를 실제 서버 코드에 연결하고, 미연결 키는 UI에 명확히 표시한다.

**Architecture:** `apps/web`/`apps/admin` 양쪽에 in-process TTL 캐시(`system-settings.ts`) helper 추가. `PATCH /admin/api/v1/admin/settings`에서 invalidate. 모든 키의 default는 현재 하드코딩 값과 동일 → 미입력 시 동작 변화 없음. 다중 인스턴스 환경에서는 TTL 30s 내 자연 동기화(허용 범위). zod hard cap(2000자)은 그대로 두고 settings 값은 그 이하만 가능.

**Tech Stack:** Next.js 15, Prisma 6, NextAuth v5, vitest, zod.

**PR 분할 (5개):**
- **PR α (foundation):** cache helper(web/admin) + admin PATCH invalidate + 기본값 seed + UI 미연결 라벨링
- **PR β (file/upload):** `site.maxUploadSize` + `site.allowedFileTypes` 적용
- **PR γ (message length):** `site.maxMessageLength` 적용 (chat send + broadcast)
- **PR δ (recording gate):** `recording.enabled` 적용
- **PR ε (login attempts):** `auth.maxLoginAttempts` 적용

각 PR 독립 머지 가능. 점진적 배포. 모든 PR은 `main` 분기에서 시작 (현재 진행 중인 `feat/broadcast-attachments` PR #91과 독립).

---

## Side-Effect Audit (실행 전 필독)

| 위험 | 완화책 |
|---|---|
| `maxUploadSize=0` 입력 시 모든 업로드 거부 → 운영 사고 | helper에서 `Math.max(1, value)` 또는 default fallback. `<= 0`이면 default. |
| `maxMessageLength=0` 입력 시 모든 메시지 거부 | 동일. `<= 0`이면 default 2000. |
| `maxLoginAttempts=0` 입력 시 모든 로그인 차단 | 동일. `<= 0`이면 default 5. |
| `allowedFileTypes=""` (빈 문자열) → 모든 업로드 거부 | 빈/undefined면 코드 기본 ALLOWED_TYPES set으로 fallback. |
| Multi-instance 시 PATCH가 한 인스턴스만 invalidate → 다른 인스턴스 stale | TTL 30s. 다음 fetch 시 자연 만료. 운영 web 인스턴스 1대(현재) 기준 무영향. |
| zod schema의 `max(2000)`이 hard cap → settings로 1500 설정해도 zod가 1500~2000은 통과 | route handler에서 zod parse 후 추가 length 가드 (settings 값으로). schema는 변경하지 않음. |
| `recording.enabled=false`인데 진행 중인 녹화는? | 새 시작만 막음. `DELETE /api/v1/recording` (stopEgress)은 가드 안 함 — 진행 중인 녹화 종료는 항상 가능해야 안전. |
| broadcast UI의 "2000자 / 2000" 카운터 mismatch | server reject로 UX 보호. UI 동기화는 후속 (1차 범위 외). |
| PATCH 후 즉시 다음 호출이 stale 값 반환 | PATCH 핸들러에서 invalidate 직접 호출 → 같은 인스턴스는 즉시 반영. |
| in-process 캐시가 build/cold-start 시 비어있음 | 첫 호출 시 DB fetch → 정상 동작. cold-start 1회 latency 추가. |

---

## File Structure

**Create:**
- `apps/web/src/lib/system-settings.ts` — web 측 cache helper + type-aware getters
- `apps/admin/src/lib/system-settings.ts` — admin 측 동일 (분리 앱이므로 복제)
- `apps/web/src/lib/__tests__/system-settings.test.ts` — vitest unit tests

**Modify:**
- `apps/admin/src/app/api/v1/admin/settings/route.ts` — PATCH 핸들러에서 invalidate 호출
- `prisma/seed.ts` — SystemSetting default 5건 upsert
- `apps/admin/src/app/settings/page.tsx` — `SettingDef.unwired?: boolean` 추가, 미연결 배지 렌더
- `apps/web/src/app/api/v1/upload/route.ts` — maxUploadSize, allowedFileTypes 적용
- `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` — maxMessageLength + 첨부 fileSize cap
- `apps/admin/src/app/api/v1/admin/broadcast/route.ts` — 동일 (broadcast는 admin)
- `apps/web/src/app/api/v1/recording/route.ts` — recording.enabled 가드 (POST만)
- `apps/web/src/app/api/login/route.ts` — maxLoginAttempts 적용

**Test:**
- `apps/web/src/lib/__tests__/system-settings.test.ts`
- `apps/web/src/__tests__/api/upload.test.ts` (NEW — 없으면 생성)
- `apps/web/src/__tests__/api/messages.test.ts` (extend — 길이 가드)
- `apps/web/src/__tests__/api/recording.test.ts` (NEW — 가드만)

Helper 파일이 web/admin에 복제되는 이유: 두 앱은 분리된 Next.js 빌드. `packages/shared`는 zod schema 전용으로 prisma client 의존 없음. 새 server-only 패키지 도입은 1차 범위 외.

---

# PR α: Foundation (cache helper + invalidate + seed + UI 미연결 라벨)

브랜치명: `feat/settings-cache-helper`

### Task α-1: `system-settings.ts` (web) — TDD 단위 테스트 작성

**Files:**
- Create: `apps/web/src/lib/__tests__/system-settings.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```typescript
// apps/web/src/lib/__tests__/system-settings.test.ts
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Mock prisma before importing module under test
const findManyMock = vi.fn();
vi.mock('@/lib/prisma', () => ({
  prisma: {
    systemSetting: {
      findMany: (...args: unknown[]) => findManyMock(...args),
    },
  },
}));

import {
  invalidateSystemSettings,
  getMaxUploadSizeBytes,
  getAllowedMimeTypes,
  getMaxMessageLength,
  isRecordingEnabled,
  getMaxLoginAttempts,
  DEFAULT_ALLOWED_MIME_TYPES,
} from '../system-settings';

describe('system-settings helper', () => {
  beforeEach(() => {
    invalidateSystemSettings();
    findManyMock.mockReset();
  });

  it('returns default 25MB when maxUploadSize unset', async () => {
    findManyMock.mockResolvedValue([]);
    expect(await getMaxUploadSizeBytes()).toBe(25 * 1024 * 1024);
  });

  it('returns configured maxUploadSize as bytes (string value)', async () => {
    findManyMock.mockResolvedValue([{ key: 'site.maxUploadSize', value: '50' }]);
    expect(await getMaxUploadSizeBytes()).toBe(50 * 1024 * 1024);
  });

  it('falls back to default when maxUploadSize is 0 or negative', async () => {
    findManyMock.mockResolvedValue([{ key: 'site.maxUploadSize', value: '0' }]);
    expect(await getMaxUploadSizeBytes()).toBe(25 * 1024 * 1024);
  });

  it('returns default mime set when allowedFileTypes empty', async () => {
    findManyMock.mockResolvedValue([{ key: 'site.allowedFileTypes', value: '' }]);
    const set = await getAllowedMimeTypes();
    expect(set).toEqual(DEFAULT_ALLOWED_MIME_TYPES);
  });

  it('parses comma-separated extensions to mime set', async () => {
    findManyMock.mockResolvedValue([{ key: 'site.allowedFileTypes', value: 'jpg,png,pdf' }]);
    const set = await getAllowedMimeTypes();
    expect(set.has('image/jpeg')).toBe(true);
    expect(set.has('image/png')).toBe(true);
    expect(set.has('application/pdf')).toBe(true);
    expect(set.has('image/gif')).toBe(false);
  });

  it('ignores unknown extensions in allowedFileTypes', async () => {
    findManyMock.mockResolvedValue([{ key: 'site.allowedFileTypes', value: 'jpg,xyz123' }]);
    const set = await getAllowedMimeTypes();
    expect(set.has('image/jpeg')).toBe(true);
    expect(set.size).toBe(1);
  });

  it('returns default 2000 when maxMessageLength unset', async () => {
    findManyMock.mockResolvedValue([]);
    expect(await getMaxMessageLength()).toBe(2000);
  });

  it('caps maxMessageLength to absolute hard cap 2000', async () => {
    findManyMock.mockResolvedValue([{ key: 'site.maxMessageLength', value: '5000' }]);
    expect(await getMaxMessageLength()).toBe(2000);
  });

  it('returns default true when recording.enabled unset', async () => {
    findManyMock.mockResolvedValue([]);
    expect(await isRecordingEnabled()).toBe(true);
  });

  it('returns false when recording.enabled = "false"', async () => {
    findManyMock.mockResolvedValue([{ key: 'recording.enabled', value: 'false' }]);
    expect(await isRecordingEnabled()).toBe(false);
  });

  it('returns default 5 when maxLoginAttempts unset', async () => {
    findManyMock.mockResolvedValue([]);
    expect(await getMaxLoginAttempts()).toBe(5);
  });

  it('caches DB calls within TTL', async () => {
    findManyMock.mockResolvedValue([]);
    await getMaxUploadSizeBytes();
    await getMaxUploadSizeBytes();
    expect(findManyMock).toHaveBeenCalledTimes(1);
  });

  it('refetches after invalidate', async () => {
    findManyMock.mockResolvedValue([]);
    await getMaxUploadSizeBytes();
    invalidateSystemSettings();
    await getMaxUploadSizeBytes();
    expect(findManyMock).toHaveBeenCalledTimes(2);
  });
});
```

- [ ] **Step 2: 테스트 실행 (실패 확인)**

Run: `pnpm --filter @campfire/web test src/lib/__tests__/system-settings.test.ts`
Expected: FAIL — Cannot find module '../system-settings'

### Task α-2: `system-settings.ts` (web) — 구현

**Files:**
- Create: `apps/web/src/lib/system-settings.ts`

- [ ] **Step 1: 최소 구현 작성**

```typescript
// apps/web/src/lib/system-settings.ts
import { prisma } from '@/lib/prisma';

const TTL_MS = 30_000;

const ABSOLUTE_MAX_MESSAGE_LENGTH = 2000;

// 확장자 → MIME 역매핑 (upload route의 MIME_TO_EXT 와 일치)
const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
  zip: 'application/zip',
  gz: 'application/gzip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export const DEFAULT_ALLOWED_MIME_TYPES: ReadonlySet<string> = new Set([
  'image/jpeg', 'image/png', 'image/gif', 'image/webp',
  'application/pdf',
  'text/plain', 'text/csv',
  'application/json',
  'application/zip', 'application/gzip', 'application/x-zip-compressed',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

interface CacheEntry {
  map: Map<string, unknown>;
  expiresAt: number;
}

let cache: CacheEntry | null = null;

async function loadAll(): Promise<Map<string, unknown>> {
  const now = Date.now();
  if (cache && cache.expiresAt > now) return cache.map;

  const rows = await prisma.systemSetting.findMany();
  const map = new Map<string, unknown>();
  for (const r of rows) map.set(r.key, r.value);
  cache = { map, expiresAt: now + TTL_MS };
  return map;
}

export function invalidateSystemSettings(): void {
  cache = null;
}

function readNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const n = parseInt(raw, 10);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function readString(raw: unknown): string | null {
  if (typeof raw === 'string') return raw;
  return null;
}

function readBoolean(raw: unknown): boolean | null {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') {
    const v = raw.toLowerCase();
    if (v === 'true' || v === '1' || v === 'yes') return true;
    if (v === 'false' || v === '0' || v === 'no') return false;
  }
  return null;
}

export async function getMaxUploadSizeBytes(): Promise<number> {
  const map = await loadAll();
  const mb = readNumber(map.get('site.maxUploadSize'));
  if (mb === null || mb <= 0) return 25 * 1024 * 1024;
  return mb * 1024 * 1024;
}

export async function getAllowedMimeTypes(): Promise<ReadonlySet<string>> {
  const map = await loadAll();
  const raw = readString(map.get('site.allowedFileTypes'));
  if (!raw || raw.trim() === '') return DEFAULT_ALLOWED_MIME_TYPES;

  const exts = raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (exts.length === 0) return DEFAULT_ALLOWED_MIME_TYPES;

  const set = new Set<string>();
  for (const ext of exts) {
    const mime = EXT_TO_MIME[ext];
    if (mime) set.add(mime);
  }
  if (set.size === 0) return DEFAULT_ALLOWED_MIME_TYPES;
  return set;
}

export async function getMaxMessageLength(): Promise<number> {
  const map = await loadAll();
  const n = readNumber(map.get('site.maxMessageLength'));
  if (n === null || n <= 0) return ABSOLUTE_MAX_MESSAGE_LENGTH;
  return Math.min(n, ABSOLUTE_MAX_MESSAGE_LENGTH);
}

export async function isRecordingEnabled(): Promise<boolean> {
  const map = await loadAll();
  const b = readBoolean(map.get('recording.enabled'));
  if (b === null) return true;
  return b;
}

export async function getMaxLoginAttempts(): Promise<number> {
  const map = await loadAll();
  const n = readNumber(map.get('auth.maxLoginAttempts'));
  if (n === null || n <= 0) return 5;
  return n;
}
```

- [ ] **Step 2: 테스트 실행 (통과 확인)**

Run: `pnpm --filter @campfire/web test src/lib/__tests__/system-settings.test.ts`
Expected: PASS — 12 tests pass

- [ ] **Step 3: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 0 errors

### Task α-3: `system-settings.ts` (admin) — 동일 코드 복제

**Files:**
- Create: `apps/admin/src/lib/system-settings.ts`

- [ ] **Step 1: web의 파일을 admin에 복제**

`apps/web/src/lib/system-settings.ts` 내용을 그대로 복사하되, import path는 admin의 `@/lib/prisma`를 그대로 사용 (admin도 동일 alias 사용 — `apps/admin/src/lib/prisma.ts` 존재 확인).

```bash
# 검증
ls apps/admin/src/lib/prisma.ts
```
Expected: 파일 존재

```typescript
// apps/admin/src/lib/system-settings.ts
// (apps/web/src/lib/system-settings.ts와 동일 내용 — web/admin은 분리 빌드라 복제)
```

코드 본문은 Task α-2의 step 1과 완전히 동일 (전체 복사).

- [ ] **Step 2: admin typecheck**

Run: `pnpm --filter @campfire/admin typecheck`
Expected: 0 errors

### Task α-4: PATCH 핸들러에서 invalidate 호출

**Files:**
- Modify: `apps/admin/src/app/api/v1/admin/settings/route.ts`

- [ ] **Step 1: import 추가 + invalidate 호출**

기존 코드:
```typescript
import { logAudit } from '@/lib/audit';
```

뒤에 추가:
```typescript
import { invalidateSystemSettings } from '@/lib/system-settings';
```

PATCH 핸들러의 `await prisma.$transaction(...)` 직후, `await logAudit(...)` 위에 한 줄 추가:

```typescript
  await prisma.$transaction(
    entries.map(([key, value]) =>
      prisma.systemSetting.upsert({
        where: { key },
        create: { key, value: value as Parameters<typeof prisma.systemSetting.create>[0]['data']['value'] },
        update: { value: value as Parameters<typeof prisma.systemSetting.update>[0]['data']['value'] },
      }),
    ),
  );

  invalidateSystemSettings();  // ← 추가

  await logAudit({
```

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/admin typecheck`
Expected: 0 errors

### Task α-5: prisma seed에 default SystemSetting 5건 추가

**Files:**
- Modify: `prisma/seed.ts`

- [ ] **Step 1: seed.ts 끝에 SystemSetting upsert 블록 추가**

`main` 함수의 channels for-loop 직후, `console.log('Seed completed', ...)` 직전에 삽입:

```typescript
  // 기본 시스템 설정 (1차 wire-up 5개 키 + 기존 livekit.maxParticipants)
  const defaultSettings: Array<{ key: string; value: unknown }> = [
    { key: 'site.maxUploadSize', value: '25' },
    { key: 'site.allowedFileTypes', value: '' },
    { key: 'site.maxMessageLength', value: '2000' },
    { key: 'recording.enabled', value: 'true' },
    { key: 'auth.maxLoginAttempts', value: '5' },
    { key: 'livekit.maxParticipants', value: '300' },
  ];
  for (const s of defaultSettings) {
    await prisma.systemSetting.upsert({
      where: { key: s.key },
      update: {},
      create: { key: s.key, value: s.value as never },
    });
  }
```

`update: {}` — 기존 값 보존 (운영 DB 안전).

- [ ] **Step 2: 로컬 seed 실행 검증**

Run: `pnpm prisma db seed`
Expected: `Seed completed: ...` 출력. 에러 없음.

- [ ] **Step 3: DB 확인**

Run: `psql $DATABASE_URL -c "select key, value from system_settings order by key;"`
또는 TablePlus에서 확인.
Expected: 6 rows including `site.maxUploadSize`, `site.allowedFileTypes` 등.

### Task α-6: 미연결 키 UI 라벨링

**Files:**
- Modify: `apps/admin/src/app/settings/page.tsx`

- [ ] **Step 1: SettingDef 타입 확장**

기존 `interface SettingDef`에 `unwired?: boolean` 추가:

```typescript
interface SettingDef {
  key: string;
  label: string;
  description: string;
  type: 'text' | 'number' | 'boolean';
  unwired?: boolean;
}
```

- [ ] **Step 2: SECTIONS 배열에서 미연결 키에 `unwired: true` 표시**

미연결 키 (1차 범위 외):
- `recording.autoDelete`
- `site.name`
- `auth.sessionTimeout`
- `notification.emailEnabled`
- `maintenance.mode`

해당 항목에 `unwired: true` 추가. 예:

```typescript
  {
    id: 'recording',
    icon: '🎥',
    title: '녹화 설정',
    settings: [
      { key: 'recording.enabled', label: '녹화 기능', description: '화상 채널 녹화 기능을 활성화합니다.', type: 'boolean' },
      { key: 'recording.autoDelete', label: '녹화 자동 삭제 (일)', description: '녹화 파일을 자동으로 삭제하는 기간 (일 단위). 0이면 자동 삭제하지 않습니다.', type: 'number', unwired: true },
    ],
  },
  {
    id: 'system',
    icon: '⚙️',
    title: '시스템',
    settings: [
      { key: 'site.name', label: '사이트 이름', description: '플랫폼에 표시되는 이름입니다.', type: 'text', unwired: true },
      { key: 'auth.sessionTimeout', label: '세션 타임아웃 (분)', description: '비활동 시 자동 로그아웃되는 시간 (분 단위)입니다.', type: 'number', unwired: true },
      { key: 'auth.maxLoginAttempts', label: '최대 로그인 시도', description: '계정 잠금 전 허용되는 로그인 시도 횟수입니다.', type: 'number' },
      { key: 'notification.emailEnabled', label: '이메일 알림', description: '이메일 알림 발송 기능을 활성화합니다.', type: 'boolean', unwired: true },
      { key: 'maintenance.mode', label: '유지보수 모드', description: '활성화 시 관리자 외 접근이 차단됩니다.', type: 'boolean', unwired: true },
    ],
  },
```

(파일 설정 / 클래스 설정 섹션은 모두 1차 범위라 unwired 표시 없음.)

- [ ] **Step 3: 라벨 옆 미연결 배지 렌더**

기존 라벨 렌더 부분 (`<label className="text-sm font-medium text-white">{def.label}</label>`)을 다음으로 교체:

```tsx
                        <div className="flex items-center gap-2">
                          <label className="text-sm font-medium text-white">{def.label}</label>
                          <span className="rounded bg-zinc-700/60 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">{def.key}</span>
                          {def.unwired && (
                            <span
                              className="rounded bg-amber-900/40 px-1.5 py-0.5 text-[10px] font-medium text-amber-400"
                              title="이 설정은 아직 코드에 연결되지 않았습니다. 저장은 가능하지만 동작에 영향이 없습니다."
                            >
                              미연결
                            </span>
                          )}
                        </div>
```

(기존에 이미 key 배지가 있는 곳에 그대로 미연결 배지 한 칸 추가)

- [ ] **Step 4: 페이지 상단에 안내문 추가 (선택)**

기존 page header의 description `<p className="mt-1 text-sm text-zinc-500">플랫폼 전역 설정 관리</p>` 아래 추가:

```tsx
            <p className="mt-1 text-xs text-amber-400/80">⚠ &quot;미연결&quot; 라벨이 붙은 설정은 UI만 존재하며 실제 동작에 반영되지 않습니다.</p>
```

- [ ] **Step 5: 로컬 dev 서버에서 시각 확인**

Run: `pnpm --filter @campfire/admin dev` (port 3002)
Browser: `http://localhost:3002/settings`
Expected: 5개 키에 미연결 배지가 보임. 다른 6개(file 2 + class 2 + recording.enabled + auth.maxLoginAttempts)는 미연결 배지 없음.

- [ ] **Step 6: typecheck + lint**

Run: `pnpm --filter @campfire/admin typecheck && pnpm --filter @campfire/admin lint`
Expected: 0 errors

### Task α-7: PR α 커밋 + PR 생성

- [ ] **Step 1: 브랜치 생성**

```bash
git checkout main
git pull
git checkout -b feat/settings-cache-helper
```

- [ ] **Step 2: 변경 커밋**

```bash
git add apps/web/src/lib/system-settings.ts \
        apps/web/src/lib/__tests__/system-settings.test.ts \
        apps/admin/src/lib/system-settings.ts \
        apps/admin/src/app/api/v1/admin/settings/route.ts \
        apps/admin/src/app/settings/page.tsx \
        prisma/seed.ts
git commit -m "$(cat <<'EOF'
feat(admin): 시스템 설정 cache helper + invalidate + 미연결 라벨링

- apps/{web,admin}/src/lib/system-settings.ts: TTL 30s in-process cache + type-aware getter (max upload, allowed mime, max message length, recording enabled, max login attempts)
- 모든 getter는 invalid/empty 입력 시 default fallback (0/negative 입력으로 인한 운영 사고 방지)
- admin PATCH 핸들러에서 invalidate 호출 (같은 인스턴스 즉시 반영, 멀티 인스턴스는 30s 자연 만료)
- prisma seed에 default 6건 upsert (update: {} → 운영 DB 기존 값 보존)
- 시스템 설정 페이지: 미연결 키 5개에 "미연결" 배지 + 페이지 상단 안내문

다음 PR: site.maxUploadSize, site.allowedFileTypes 실제 적용

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

- [ ] **Step 3: PR 생성**

```bash
git push -u origin feat/settings-cache-helper
gh pr create --title "feat(admin): 시스템 설정 cache helper + 미연결 라벨링 (1차 PR α/ε)" --body "$(cat <<'EOF'
## Summary
- web/admin 양쪽에 `system-settings.ts` cache helper (TTL 30s)
- admin PATCH에서 invalidate 호출
- prisma seed default 6건
- 미연결 키 5개에 UI 배지 + 안내문

## Test plan
- [ ] `pnpm --filter @campfire/web test src/lib/__tests__/system-settings.test.ts` 통과
- [ ] `pnpm prisma db seed` 후 system_settings 테이블에 6 rows
- [ ] 어드민 /settings 화면에서 미연결 배지 5개 확인
- [ ] PATCH 후 다음 GET이 즉시 반영

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

---

# PR β: site.maxUploadSize + site.allowedFileTypes 적용

브랜치명: `feat/settings-upload-limits`. 시작점은 PR α 머지 후 `main`.

### Task β-1: upload route에 settings helper 적용

**Files:**
- Modify: `apps/web/src/app/api/v1/upload/route.ts:7-18`

- [ ] **Step 1: 하드코딩 상수 제거 + helper 호출**

기존 코드:
```typescript
const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25MB

const ALLOWED_TYPES = new Set([
  'image/jpeg', 'image/png', ...
]);
```

다음으로 교체:
```typescript
import { getMaxUploadSizeBytes, getAllowedMimeTypes } from '@/lib/system-settings';
```

(파일 상단 import 블록에 추가)

`MAX_FILE_SIZE` 상수 삭제. `ALLOWED_TYPES` set 상수도 삭제. `MIME_TO_EXT`는 유지 (확장자 결정용).

POST 핸들러 내 검증 부분 (line 84-90 부근):

```typescript
  if (!file) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '파일이 없습니다' } }, { status: 400 });
  }

  const maxSize = await getMaxUploadSizeBytes();
  const allowedMime = await getAllowedMimeTypes();
  const maxSizeMB = Math.round(maxSize / (1024 * 1024));

  if (file.size > maxSize) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: `파일 크기가 ${maxSizeMB}MB를 초과합니다` } },
      { status: 400 },
    );
  }

  if (!allowedMime.has(file.type)) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: `지원하지 않는 파일 형식입니다 (${file.type})` } },
      { status: 400 },
    );
  }
```

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 0 errors

### Task β-2: 첨부 fileSize cap을 settings 값으로 통일 (chat messages)

**Files:**
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts:167-177`

- [ ] **Step 1: 하드코딩 50MB → settings 값**

기존:
```typescript
  // 첨부파일 검증 — URL 형식, 파일명 길이, 파일 크기 제한
  const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
```

교체:
```typescript
  // 첨부파일 검증 — URL/파일명/파일 크기. 실제 업로드는 /api/v1/upload에서 이미 cap됨.
  const maxFileSize = await getMaxUploadSizeBytes();
```

import 블록에 추가:
```typescript
import { getMaxUploadSizeBytes } from '@/lib/system-settings';
```

`Math.min(Number(a.fileSize) || 0, MAX_FILE_SIZE)` → `Math.min(Number(a.fileSize) || 0, maxFileSize)`

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 0 errors

### Task β-3: broadcast route 동일 적용

**Files:**
- Modify: `apps/admin/src/app/api/v1/admin/broadcast/route.ts:20, 66`

- [ ] **Step 1: hardcoded 50MB 제거**

기존:
```typescript
const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
```
삭제.

POST 핸들러 안에서:
```typescript
  const maxFileSize = await getMaxUploadSizeBytes();
```
(첨부 검증 직전)

import:
```typescript
import { getMaxUploadSizeBytes } from '@/lib/system-settings';
```

`Math.min(Number(a.fileSize) || 0, MAX_FILE_SIZE)` → `Math.min(Number(a.fileSize) || 0, maxFileSize)`

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/admin typecheck`
Expected: 0 errors

### Task β-4: 통합 검증 — 로컬에서 시나리오 테스트

- [ ] **Step 1: dev 서버 기동**

```bash
pnpm dev
```
(turborepo로 web 3000, admin 3002, api 3001 동시)

- [ ] **Step 2: baseline — 25MB 미만 파일 업로드 정상 동작 확인**

Browser: `http://localhost:3000` 로그인 → 채널 진입 → 작은 이미지 업로드 → 성공 확인.

- [ ] **Step 3: maxUploadSize=10 으로 줄이고 12MB 파일 업로드 시도**

Admin → /settings → 파일 설정 → 최대 업로드 크기 10 → 저장
다시 web → 12MB 파일 업로드 → "파일 크기가 10MB를 초과합니다" 에러 toast 확인.

- [ ] **Step 4: maxUploadSize 25로 복구. allowedFileTypes="jpg,png"로 설정**

PDF 업로드 시도 → "지원하지 않는 파일 형식입니다 (application/pdf)" 에러.
PNG 업로드 → 성공.

- [ ] **Step 5: allowedFileTypes 빈 값으로 복구. 다시 PDF 업로드 → 성공 (default fallback)**

- [ ] **Step 6: settings 변경 즉시 반영 확인**

설정 저장 직후 (TTL 30s 기다리지 않고) 즉시 다음 업로드부터 새 값 적용 — invalidate 동작 확인.

### Task β-5: 커밋 + PR

- [ ] **Step 1: 커밋**

```bash
git checkout main && git pull
git checkout -b feat/settings-upload-limits
# (위 변경사항 스테이지)
git add apps/web/src/app/api/v1/upload/route.ts \
        apps/web/src/app/api/v1/channels/'[channelId]'/messages/route.ts \
        apps/admin/src/app/api/v1/admin/broadcast/route.ts
git commit -m "$(cat <<'EOF'
feat(upload): site.maxUploadSize + site.allowedFileTypes 적용

- upload/messages/broadcast 3곳의 하드코딩 (25MB, 50MB) 제거
- system-settings helper 통해 모두 site.maxUploadSize 단일 source
- allowedFileTypes 빈 값/유효하지 않은 입력 시 코드 default 화이트리스트 fallback
- 에러 메시지에 동적 size 반영 (e.g. "파일 크기가 10MB를 초과합니다")

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

- [ ] **Step 2: PR**

```bash
git push -u origin feat/settings-upload-limits
gh pr create --title "feat(upload): site.maxUploadSize + site.allowedFileTypes 실제 적용 (1차 PR β/ε)" --body "..."
```

---

# PR γ: site.maxMessageLength 적용

브랜치명: `feat/settings-message-length`. 시작점은 PR α 머지 후 main (β와 독립).

### Task γ-1: chat send route에 길이 가드

**Files:**
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts:115-127`

- [ ] **Step 1: zod parse 직후 settings 길이 가드 추가**

기존 코드 (POST handler 진입부):
```typescript
  const parsed = SendMessageSchema.safeParse({ ...body as Record<string, unknown>, channelId });

  if (!parsed.success) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid input', details: parsed.error.flatten() } }, { status: 400 });
  }
```

다음으로 보강:
```typescript
  const parsed = SendMessageSchema.safeParse({ ...body as Record<string, unknown>, channelId });

  if (!parsed.success) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid input', details: parsed.error.flatten() } }, { status: 400 });
  }

  const maxMessageLength = await getMaxMessageLength();
  if (parsed.data.content.length > maxMessageLength) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: `메시지는 ${maxMessageLength}자 이내여야 합니다` } },
      { status: 400 },
    );
  }
```

import 추가:
```typescript
import { getMaxMessageLength } from '@/lib/system-settings';
```

zod schema의 max(2000)는 그대로 유지 (absolute hard cap).

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 0 errors

### Task γ-2: broadcast route에 길이 가드 통일

**Files:**
- Modify: `apps/admin/src/app/api/v1/admin/broadcast/route.ts:47-52`

- [ ] **Step 1: 하드코딩 2000 → settings**

기존:
```typescript
  if (message.length > 2000) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'message는 2000자 이내여야 합니다' } },
      { status: 400 },
    );
  }
```

교체:
```typescript
  const maxMessageLength = await getMaxMessageLength();
  if (message.length > maxMessageLength) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: `message는 ${maxMessageLength}자 이내여야 합니다` } },
      { status: 400 },
    );
  }
```

import 추가 (이미 PR β에서 system-settings import 있다면 같은 줄에 추가):
```typescript
import { getMaxMessageLength } from '@/lib/system-settings';
```

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/admin typecheck`
Expected: 0 errors

### Task γ-3: 통합 검증

- [ ] **Step 1: baseline — 일반 메시지 전송 정상**

Browser web → 짧은 메시지 전송 → 성공.

- [ ] **Step 2: maxMessageLength=100 설정 후 200자 메시지 전송**

Expected: "메시지는 100자 이내여야 합니다" 에러.

- [ ] **Step 3: maxMessageLength=5000으로 설정 (zod hard cap 2000 초과)**

100자 메시지 전송 → 성공 (settings 값은 Math.min으로 2000 cap됨).
2500자 메시지 전송 → zod에서 reject (Invalid input).

- [ ] **Step 4: broadcast도 동일 검증**

Admin /broadcast → 100자 제한 상태에서 200자 입력 → 전송 시 reject.

### Task γ-4: 커밋 + PR

```bash
git checkout main && git pull
git checkout -b feat/settings-message-length
git add apps/web/src/app/api/v1/channels/'[channelId]'/messages/route.ts \
        apps/admin/src/app/api/v1/admin/broadcast/route.ts
git commit -m "$(cat <<'EOF'
feat(chat): site.maxMessageLength 적용 (chat send + broadcast)

- 두 곳의 하드코딩 2000자를 settings 값으로 통일
- zod schema의 max(2000)은 absolute hard cap으로 유지 — settings는 Math.min으로 2000 이하만 허용
- 에러 메시지에 동적 길이 반영

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
git push -u origin feat/settings-message-length
gh pr create --title "feat(chat): site.maxMessageLength 적용 (1차 PR γ/ε)" --body "..."
```

---

# PR δ: recording.enabled 가드

브랜치명: `feat/settings-recording-gate`.

### Task δ-1: recording POST에 gate 추가

**Files:**
- Modify: `apps/web/src/app/api/v1/recording/route.ts:28-50`

- [ ] **Step 1: enabled 체크를 권한 체크 직후에 추가**

기존 POST handler 시작 부분:
```typescript
  const enrollment = await prisma.enrollment.findUnique({...});

  if (!enrollment || (enrollment.role !== 'INSTRUCTOR' && session.user.role !== 'ADMIN')) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Only instructors can record' } }, { status: 403 });
  }
```

뒤에 추가:
```typescript
  const recordingEnabled = await isRecordingEnabled();
  if (!recordingEnabled) {
    return NextResponse.json(
      { error: { code: 'RECORDING_DISABLED', message: '녹화 기능이 비활성화되었습니다' } },
      { status: 403 },
    );
  }
```

import 추가:
```typescript
import { isRecordingEnabled } from '@/lib/system-settings';
```

DELETE handler에는 추가하지 않음 — 진행 중인 녹화 종료는 항상 가능해야 함 (운영 안전).

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 0 errors

### Task δ-2: 통합 검증

- [ ] **Step 1: 기본 녹화 시작 정상**

Browser → 화상 채널 진입 (강사 계정) → 녹화 시작 → 성공.

- [ ] **Step 2: recording.enabled=false 설정 후 녹화 시작 시도**

Admin /settings → 녹화 기능 OFF → 저장
Web 강사 계정 → 녹화 시작 → "녹화 기능이 비활성화되었습니다" 에러.

- [ ] **Step 3: 진행 중 녹화는 종료 가능 확인**

recording.enabled=true → 녹화 시작 → recording.enabled=false → 녹화 종료 → 성공.

- [ ] **Step 4: 복구 (enabled=true)**

### Task δ-3: 커밋 + PR

```bash
git checkout main && git pull
git checkout -b feat/settings-recording-gate
git add apps/web/src/app/api/v1/recording/route.ts
git commit -m "$(cat <<'EOF'
feat(video): recording.enabled 가드 적용 (POST만)

- 녹화 시작 (POST /api/v1/recording)에 settings.recording.enabled 가드
- DELETE는 의도적으로 가드 안 함 — 운영 중 비활성화 시에도 진행 중 녹화 종료는 가능해야 안전

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
git push -u origin feat/settings-recording-gate
gh pr create --title "feat(video): recording.enabled 가드 (1차 PR δ/ε)" --body "..."
```

---

# PR ε: auth.maxLoginAttempts 적용

브랜치명: `feat/settings-login-attempts`.

### Task ε-1: login route maxLoginAttempts 동적화

**Files:**
- Modify: `apps/web/src/app/api/login/route.ts:9-28`

- [ ] **Step 1: 함수 내부에서 settings 조회**

기존:
```typescript
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 60 * 1000; // 1분

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(ip);

  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }

  if (entry.count >= MAX_ATTEMPTS) {
    return false;
  }

  entry.count++;
  return true;
}
```

다음으로 교체:
```typescript
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 60 * 1000; // 1분

async function checkRateLimit(ip: string): Promise<boolean> {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  const maxAttempts = await getMaxLoginAttempts();

  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }

  if (entry.count >= maxAttempts) {
    return false;
  }

  entry.count++;
  return true;
}
```

import:
```typescript
import { getMaxLoginAttempts } from '@/lib/system-settings';
```

POST handler에서 `if (!checkRateLimit(ip))` → `if (!await checkRateLimit(ip))`

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 0 errors

### Task ε-2: 통합 검증

- [ ] **Step 1: 기본 로그인 정상**

Web /login → 정상 자격 → 로그인 성공.

- [ ] **Step 2: 5회 실패로 rate limit 진입 (default)**

잘못된 비번 5회 → 6회째에 "로그인 시도가 너무 많습니다" 에러.

- [ ] **Step 3: maxLoginAttempts=2로 변경. dev 서버 재기동 (in-process map 리셋)**

서버 stop → admin /settings → 최대 로그인 시도 = 2 → 저장 → web 재기동
잘못된 비번 2회 → 3회째에 rate limit.

- [ ] **Step 4: 복구 (값 5)**

### Task ε-3: 커밋 + PR

```bash
git checkout main && git pull
git checkout -b feat/settings-login-attempts
git add apps/web/src/app/api/login/route.ts
git commit -m "$(cat <<'EOF'
feat(auth): auth.maxLoginAttempts 적용

- login/route.ts의 하드코딩 5회 → settings 동적
- in-process Map 카운터는 그대로 (window 1분도 유지) — 변경 즉시 반영
- 0/negative 입력 시 default 5로 fallback (helper에서 보호)

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
git push -u origin feat/settings-login-attempts
gh pr create --title "feat(auth): auth.maxLoginAttempts 적용 (1차 PR ε/ε)" --body "..."
```

---

## 운영 배포 (모든 PR 머지 후)

### Task Z-1: 운영 DB seed 적용 (default 6건)

- [ ] **Step 1: 운영 서버 SSH**

```bash
ssh ubuntu@152.70.246.166
cd /opt/campfire
```

- [ ] **Step 2: 코드 pull + seed 실행**

```bash
git pull
docker compose exec -T web pnpm prisma db seed
```

Expected: `Seed completed: ...` 출력. 기존 system_settings row는 `update: {}`로 보존됨.

- [ ] **Step 3: DB 확인 (TablePlus)**

`select * from system_settings;` → 6 keys 존재.

### Task Z-2: 운영 배포 (PR 모두 머지된 main 기준)

- [ ] **Step 1: 배포 스크립트 실행**

```bash
NO_CACHE=1 ./infra/deploy.sh 152.70.246.166
```

Expected: 8/8 stage PASS, health PASS.

- [ ] **Step 2: 운영 어드민 /settings 접속 → 미연결 배지 시각 확인**

- [ ] **Step 3: 운영에서 baseline 시나리오 점검**

- 일반 채널에 짧은 메시지 송신 → OK
- 작은 이미지 업로드 → OK
- 강사 계정 녹화 시작 → OK
- 정상 자격 로그인 → OK

(실제 가드 동작은 운영에서 테스트하지 않음 — UAT 환경 부재. 코드 검증은 로컬에서 완료.)

### Task Z-3: WORKLOG 갱신

- [ ] **Step 1: WORKLOG.md 상단에 새 항목 추가**

```
## 2026-05-?? (Session 16-?? — 시스템 설정 1차 wire-up 5 PR)

### Completed
- PR #?? (foundation): cache helper + invalidate + seed + 미연결 라벨링
- PR #??: site.maxUploadSize + allowedFileTypes 실제 적용
- PR #??: site.maxMessageLength
- PR #??: recording.enabled 가드
- PR #??: auth.maxLoginAttempts

### Notes
- 5개 키 wire-up 완료. 미연결 5개 (recording.autoDelete / site.name / auth.sessionTimeout / notification.emailEnabled / maintenance.mode)는 UI 배지만 표시.
- 운영 배포 완료. 기본값은 기존 하드코딩과 동일 → 배포 자체로는 동작 변화 없음.
```

---

## Self-Review Checklist (Plan 작성 후)

- [x] **Spec coverage:** 5개 wire-up 키 모두 task 존재 (β-1: maxUpload, β-1: allowedTypes, γ-1/γ-2: maxMessageLength, δ-1: recording.enabled, ε-1: maxLoginAttempts). 미연결 라벨링은 α-6.
- [x] **Placeholder scan:** PR title의 "..." body 부분 외 모든 코드 블록은 실제 코드. PR body는 작성 시점에 PR url 포함 가능.
- [x] **Type consistency:** `getMaxUploadSizeBytes`, `getAllowedMimeTypes`, `getMaxMessageLength`, `isRecordingEnabled`, `getMaxLoginAttempts`, `invalidateSystemSettings` — 모든 task에서 동일 이름 사용.
- [x] **Side-effect 점검 표:** plan 상단에 별도 섹션으로 명시.
