# 클라이언트 에러 로그 상세 수집 강화 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 미수집 JS 크래시(window error·unhandledrejection·React 에러 바운더리)를 자동 포착하고 각 로그에 스택·경로·브라우저·디바이스·브레드크럼·콘솔을 보강해, 어드민에서 상세 드릴다운으로 실제 사용자 문제를 파악할 수 있게 한다.

**Architecture:** apps/web에 진단 수집 모듈(`lib/client-log/*`)을 추가하고 기존 `clientLog` 공개 API는 유지하되 내부에서 메타를 자동 부착한다. 루트에 `<ClientDiagnostics/>`를 1회 마운트해 전역 핸들러를 등록한다. `ClientLog` 모델에 필터용 컬럼 + `diagnostics` JSON을 additive로 추가하고, 어드민은 목록 + 행 클릭 상세 패널로 표시한다.

**Tech Stack:** Next.js 15(App Router), TypeScript strict, Prisma/PostgreSQL, vitest, apps/admin(별도 Next 앱).

스펙: `docs/superpowers/specs/2026-05-28-client-error-logging-enrichment-design.md`

---

## File Structure

**apps/web (수집 + API)**
- Create `apps/web/src/lib/client-log/types.ts` — 공유 타입(Level/Source/Diagnostics/Payload).
- Create `apps/web/src/lib/client-log/redact.ts` — PII 레닥션(기존 client-logger에서 이전·확장).
- Create `apps/web/src/lib/client-log/fingerprint.ts` — 해시·정규화·top frame·buildFingerprint.
- Create `apps/web/src/lib/client-log/user-agent.ts` — `parseUserAgent`.
- Create `apps/web/src/lib/client-log/breadcrumbs.ts` — 링버퍼.
- Create `apps/web/src/lib/client-log/console-buffer.ts` — console 패치 링버퍼.
- Create `apps/web/src/lib/client-log/collect.ts` — `collectClientMeta()`.
- Modify `apps/web/src/lib/client-logger.ts` — 메타 자동 부착·stack·fingerprint·dedup.
- Create `apps/web/src/components/ClientDiagnostics.tsx` — 전역 핸들러 + 라우트 브레드크럼.
- Modify `apps/web/src/app/layout.tsx` — `<ClientDiagnostics/>` 마운트.
- Modify `apps/web/src/app/error.tsx`, `apps/web/src/app/(app)/error.tsx` — react 보고.
- Create `apps/web/src/app/global-error.tsx` — 루트 크래시 보고.
- Modify `apps/web/src/app/api/v1/client-log/route.ts` — 신규 필드 검증·저장.

**prisma**
- Modify `prisma/schema.prisma` — `ClientLog` 확장. + 마이그레이션(Review Gate).

**apps/admin (표시)**
- Modify `apps/admin/src/app/api/v1/admin/client-log/route.ts` — select·필터 확장.
- Modify `apps/admin/src/app/client-log/_lib.ts` — Source 확장·쿼리빌더·타입.
- Modify `apps/admin/src/app/client-log/page.tsx` — 경로 컬럼·필터·상세 드릴다운.
- Create `apps/admin/src/app/client-log/LogDetailPanel.tsx` — 상세 패널.

**Tests**
- `apps/web/src/lib/client-log/fingerprint.test.ts`, `user-agent.test.ts`, `redact.test.ts`, `breadcrumbs.test.ts`, `console-buffer.test.ts`.
- `apps/web/src/app/api/v1/client-log/__tests__/route.test.ts` (validate 경유).
- `apps/admin/src/app/client-log/_lib.test.ts` (기존 파일 확장).

설정: 워크트리 `feat/client-error-logging-enrichment`. 검증은 `pnpm --filter @campfire/web ...`, `pnpm --filter @campfire/admin ...`. 커밋 메시지는 한글 subject(commitlint: 대문자 라틴 시작 금지), 본문 100자 이내.

---

## Task 1: Prisma 모델 확장 + 마이그레이션 (Review Gate)

**Files:**
- Modify: `prisma/schema.prisma` (model `ClientLog`, 기존 줄 ~520-536)

> ⚠️ Review Gate: 마이그레이션은 금지영역. **오너 승인 후** Step 4 실행. additive·무손실(nullable 컬럼 + VarChar 확장 + 인덱스)이므로 데이터 손실 없음.

- [ ] **Step 1: 모델 수정**

`model ClientLog { ... }` 전체를 아래로 교체:

```prisma
/// 클라이언트 측 사고/품질/에러 로그 — 트러블슈팅 전용. 90일 retention(후속 cron).
model ClientLog {
  id          String   @id @default(uuid())
  userId      String?  @map("user_id")
  level       String   // 'error' | 'warn' | 'info'
  source      String   // video|voice|socket|media|runtime|promise|react|network
  message     String   @db.VarChar(1000)
  pathname    String?
  fingerprint String?
  appVersion  String?  @map("app_version")
  browser     String?
  os          String?
  stack       String?  @db.Text
  diagnostics Json?
  context     Json?
  createdAt   DateTime @default(now()) @map("created_at")

  user User? @relation(fields: [userId], references: [id])

  @@index([createdAt(sort: Desc)])
  @@index([userId])
  @@index([source])
  @@index([pathname])
  @@index([fingerprint])
  @@map("client_logs")
}
```

- [ ] **Step 2: Prisma client 재생성**

Run: `pnpm exec prisma generate --schema ./prisma/schema.prisma`
Expected: "Generated Prisma Client" 성공.

- [ ] **Step 3: typecheck (모델 타입 반영 확인)**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS (신규 필드가 prisma 타입에 반영).

- [ ] **Step 4: 마이그레이션 생성 (오너 승인 후)**

Run: `pnpm exec prisma migrate dev --name client_log_enrichment --schema ./prisma/schema.prisma`
Expected: `prisma/migrations/<ts>_client_log_enrichment/` 생성. 마이그레이션 SQL이 `ALTER TABLE client_logs ADD COLUMN ...`(nullable) + `ALTER COLUMN message TYPE VARCHAR(1000)` + `CREATE INDEX`만 포함하는지 확인(DROP/NOT NULL 없음).

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(db): client_logs 진단 필드 추가 — 스택·경로·브라우저·diagnostics"
```

---

## Task 2: 공유 타입 모듈

**Files:**
- Create: `apps/web/src/lib/client-log/types.ts`

- [ ] **Step 1: 타입 작성**

```ts
// 클라이언트 로그 공유 타입 — capture(client-logger)와 ingestion(API route)이 동일 계약 사용.
export type ClientLogLevel = 'error' | 'warn' | 'info';
export type ClientLogSource =
  | 'video' | 'voice' | 'socket' | 'media'      // 기존 수동 instrumentation
  | 'runtime' | 'promise' | 'react' | 'network'; // 신규 자동 포착

export interface Breadcrumb {
  t: number;                       // epoch ms
  type: 'navigation' | 'log';
  label: string;
  data?: Record<string, unknown>;
}

export interface ConsoleEntry {
  t: number;
  level: 'error' | 'warn';
  message: string;
}

export interface Diagnostics {
  digest?: string;
  componentStack?: string;
  breadcrumbs?: Breadcrumb[];
  device?: { viewport: [number, number]; screen: [number, number] };
  network?: { online: boolean; effectiveType?: string };
  console?: ConsoleEntry[];
  rawUA?: string;
}

export interface ClientLogPayload {
  level: ClientLogLevel;
  source: ClientLogSource;
  message: string;
  pathname?: string;
  stack?: string;
  fingerprint?: string;
  appVersion?: string;
  browser?: string;
  os?: string;
  diagnostics?: Diagnostics;
  context?: Record<string, unknown>;
}

export const VALID_LEVELS: ReadonlySet<string> = new Set(['error', 'warn', 'info']);
export const VALID_SOURCES: ReadonlySet<string> = new Set([
  'video', 'voice', 'socket', 'media', 'runtime', 'promise', 'react', 'network',
]);

// 크기 상한 (capture·ingestion 양쪽에서 사용).
export const LIMITS = {
  message: 1000,
  stack: 4000,
  breadcrumbs: 20,
  console: 10,
  diagnosticsJson: 20_000, // JSON.stringify 길이 상한
} as const;
```

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/lib/client-log/types.ts
git commit -m "feat(web): 클라이언트 로그 공유 타입 모듈"
```

---

## Task 3: PII 레닥션 모듈 (TDD)

**Files:**
- Create: `apps/web/src/lib/client-log/redact.ts`
- Test: `apps/web/src/lib/client-log/redact.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```ts
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { redact, stripQuery } from './redact';

describe('redact', () => {
  it('이메일·전화번호를 마스킹', () => {
    expect(redact('contact me@x.com or 010-1234-5678')).toBe(
      'contact [REDACTED_EMAIL] or [REDACTED_PHONE]',
    );
  });
  it('중첩 객체/배열을 재귀 마스킹', () => {
    const out = redact({ a: ['x@y.com'], b: { c: 'call 010 1234 5678' } }) as Record<string, unknown>;
    expect(out).toEqual({ a: ['[REDACTED_EMAIL]'], b: { c: 'call [REDACTED_PHONE]' } });
  });
  it('비문자열은 그대로', () => {
    expect(redact(42)).toBe(42);
    expect(redact(true)).toBe(true);
  });
});

describe('stripQuery', () => {
  it('쿼리·해시 제거', () => {
    expect(stripQuery('/chat/abc?token=secret#frag')).toBe('/chat/abc');
    expect(stripQuery('/plain')).toBe('/plain');
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/lib/client-log/redact.test.ts`
Expected: FAIL ("Cannot find module './redact'").

- [ ] **Step 3: 구현**

```ts
// PII 레닥션 + 경로 쿼리 제거. 기존 client-logger의 redact 로직을 이전·재사용.
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /\+?\d[\d\s\-()]{8,}\d/g;

export function redact(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(EMAIL_RE, '[REDACTED_EMAIL]').replace(PHONE_RE, '[REDACTED_PHONE]');
  }
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = redact(v);
    return out;
  }
  return value;
}

export function stripQuery(pathname: string): string {
  return pathname.split('?')[0]!.split('#')[0]!;
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/lib/client-log/redact.test.ts`
Expected: PASS (3 + 2 케이스).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/client-log/redact.ts apps/web/src/lib/client-log/redact.test.ts
git commit -m "feat(web): 클라이언트 로그 PII 레닥션 모듈 + 경로 쿼리 제거"
```

---

## Task 4: fingerprint 모듈 (TDD)

**Files:**
- Create: `apps/web/src/lib/client-log/fingerprint.ts`
- Test: `apps/web/src/lib/client-log/fingerprint.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```ts
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { buildFingerprint, normalizeMessage, topStackFrame } from './fingerprint';

describe('normalizeMessage', () => {
  it('숫자를 #로 치환해 변동값 제거', () => {
    expect(normalizeMessage('failed at id 12345')).toBe('failed at id #');
  });
});

describe('topStackFrame', () => {
  it('첫 at 프레임에서 line:col 제거', () => {
    const stack = 'Error: boom\n    at foo (app.js:10:5)\n    at bar (app.js:20:1)';
    expect(topStackFrame(stack)).toBe('at foo (app.js');
  });
  it('스택 없으면 빈 문자열', () => {
    expect(topStackFrame(undefined)).toBe('');
  });
});

describe('buildFingerprint', () => {
  it('동일 입력은 동일 지문', () => {
    const a = buildFingerprint('runtime', 'boom 1', 'Error\n    at foo (a.js:1:1)');
    const b = buildFingerprint('runtime', 'boom 2', 'Error\n    at foo (a.js:9:9)');
    expect(a).toBe(b); // 숫자·line:col 정규화로 동일
  });
  it('다른 source는 다른 지문', () => {
    expect(buildFingerprint('runtime', 'x')).not.toBe(buildFingerprint('promise', 'x'));
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/lib/client-log/fingerprint.test.ts`
Expected: FAIL (module 없음).

- [ ] **Step 3: 구현**

```ts
// 에러 그룹핑·dedup용 안정 지문. 외부 의존성 없는 djb2 해시.
export function hashString(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function normalizeMessage(message: string): string {
  return message.replace(/\d+/g, '#').slice(0, 200);
}

export function topStackFrame(stack?: string): string {
  if (!stack) return '';
  const lines = stack.split('\n').map((l) => l.trim()).filter(Boolean);
  const frame = lines.find((l) => l.startsWith('at ')) ?? '';
  return frame.replace(/:\d+:\d+\)?$/, '').slice(0, 200); // line:col 제거
}

export function buildFingerprint(source: string, message: string, stack?: string): string {
  return hashString(`${source}|${normalizeMessage(message)}|${topStackFrame(stack)}`);
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/lib/client-log/fingerprint.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/client-log/fingerprint.ts apps/web/src/lib/client-log/fingerprint.test.ts
git commit -m "feat(web): 에러 fingerprint 모듈 (그룹핑·dedup용 안정 해시)"
```

---

## Task 5: user-agent 파서 (TDD)

**Files:**
- Create: `apps/web/src/lib/client-log/user-agent.ts`
- Test: `apps/web/src/lib/client-log/user-agent.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```ts
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { parseUserAgent } from './user-agent';

describe('parseUserAgent', () => {
  it('Chrome on macOS', () => {
    const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
    expect(parseUserAgent(ua)).toEqual({ browser: 'Chrome 120', os: 'macOS 10.15' });
  });
  it('Safari on iOS', () => {
    const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
    expect(parseUserAgent(ua)).toEqual({ browser: 'Safari 17', os: 'iOS 17' });
  });
  it('알 수 없으면 undefined', () => {
    expect(parseUserAgent('curl/8.0')).toEqual({ browser: undefined, os: undefined });
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/lib/client-log/user-agent.test.ts`
Expected: FAIL.

- [ ] **Step 3: 구현**

```ts
// 의존성 없는 경량 UA 파서. 정확한 버전보다 "어떤 브라우저/OS인지" 식별이 목적.
export function parseUserAgent(ua: string): { browser?: string; os?: string } {
  let browser: string | undefined;
  let os: string | undefined;

  const edge = ua.match(/Edg\/(\d+)/);
  const chrome = ua.match(/Chrome\/(\d+)/);
  const firefox = ua.match(/Firefox\/(\d+)/);
  const safari = ua.match(/Version\/(\d+)[.\d]*\s.*Safari/);
  if (edge) browser = `Edge ${edge[1]}`;
  else if (chrome && !/Edg\//.test(ua)) browser = `Chrome ${chrome[1]}`;
  else if (firefox) browser = `Firefox ${firefox[1]}`;
  else if (safari) browser = `Safari ${safari[1]}`;

  const mac = ua.match(/Mac OS X (\d+)[._](\d+)/);
  const android = ua.match(/Android (\d+)/);
  const ios = ua.match(/(?:iPhone|CPU) OS (\d+)/);
  if (/Windows NT 10/.test(ua)) os = 'Windows 10';
  else if (ios && /iPhone|iPad/.test(ua)) os = `iOS ${ios[1]}`;
  else if (mac) os = `macOS ${mac[1]}.${mac[2]}`;
  else if (android) os = `Android ${android[1]}`;
  else if (/Linux/.test(ua)) os = 'Linux';

  return { browser, os };
}
```

> 주의: iOS 분기를 macOS보다 먼저 둔다(iOS UA에 "Mac OS X" 토큰이 포함됨).

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/lib/client-log/user-agent.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/client-log/user-agent.ts apps/web/src/lib/client-log/user-agent.test.ts
git commit -m "feat(web): 경량 UA 파서 (브라우저·OS 식별)"
```

---

## Task 6: breadcrumb 링버퍼 (TDD)

**Files:**
- Create: `apps/web/src/lib/client-log/breadcrumbs.ts`
- Test: `apps/web/src/lib/client-log/breadcrumbs.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```ts
// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import { pushBreadcrumb, getBreadcrumbs, _resetBreadcrumbs } from './breadcrumbs';

describe('breadcrumbs ring buffer', () => {
  beforeEach(() => _resetBreadcrumbs());

  it('push 후 조회되며 t가 부여됨', () => {
    pushBreadcrumb({ type: 'navigation', label: '/a' });
    const out = getBreadcrumbs();
    expect(out).toHaveLength(1);
    expect(out[0]!.label).toBe('/a');
    expect(typeof out[0]!.t).toBe('number');
  });

  it('최대 20개로 제한 (가장 오래된 것 drop)', () => {
    for (let i = 0; i < 25; i++) pushBreadcrumb({ type: 'log', label: `e${i}` });
    const out = getBreadcrumbs();
    expect(out).toHaveLength(20);
    expect(out[0]!.label).toBe('e5');
    expect(out[19]!.label).toBe('e24');
  });

  it('getBreadcrumbs는 복사본 반환 (외부 변경 불가)', () => {
    pushBreadcrumb({ type: 'log', label: 'x' });
    getBreadcrumbs().push({ t: 0, type: 'log', label: 'mutated' });
    expect(getBreadcrumbs()).toHaveLength(1);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/lib/client-log/breadcrumbs.test.ts`
Expected: FAIL.

- [ ] **Step 3: 구현**

```ts
import { LIMITS } from './types';
import type { Breadcrumb } from './types';

const buffer: Breadcrumb[] = [];

export function pushBreadcrumb(b: Omit<Breadcrumb, 't'>): void {
  buffer.push({ t: Date.now(), ...b });
  if (buffer.length > LIMITS.breadcrumbs) buffer.splice(0, buffer.length - LIMITS.breadcrumbs);
}

export function getBreadcrumbs(): Breadcrumb[] {
  return buffer.slice();
}

// 테스트 전용 리셋.
export function _resetBreadcrumbs(): void {
  buffer.length = 0;
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/lib/client-log/breadcrumbs.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/client-log/breadcrumbs.ts apps/web/src/lib/client-log/breadcrumbs.test.ts
git commit -m "feat(web): breadcrumb 링버퍼 (최근 20개)"
```

---

## Task 7: console 캡처 링버퍼 (TDD)

**Files:**
- Create: `apps/web/src/lib/client-log/console-buffer.ts`
- Test: `apps/web/src/lib/client-log/console-buffer.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```ts
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { installConsoleCapture, getConsoleEntries, _resetConsoleBuffer } from './console-buffer';

describe('console capture', () => {
  beforeEach(() => _resetConsoleBuffer());

  it('console.error/warn를 버퍼에 적재하고 원본도 호출', () => {
    const origErr = vi.spyOn(console, 'error').mockImplementation(() => {});
    installConsoleCapture();
    console.error('boom', 42);
    console.warn('careful');
    const out = getConsoleEntries();
    expect(out.map((e) => e.level)).toEqual(['error', 'warn']);
    expect(out[0]!.message).toContain('boom');
    origErr.mockRestore();
  });

  it('두 번 install해도 한 번만 패치 (중복 적재 없음)', () => {
    installConsoleCapture();
    installConsoleCapture();
    console.error('once');
    expect(getConsoleEntries().filter((e) => e.message.includes('once'))).toHaveLength(1);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/lib/client-log/console-buffer.test.ts`
Expected: FAIL.

- [ ] **Step 3: 구현**

```ts
import { LIMITS } from './types';
import type { ConsoleEntry } from './types';

const buffer: ConsoleEntry[] = [];
let installed = false;

function stringifyArg(a: unknown): string {
  if (typeof a === 'string') return a;
  if (a instanceof Error) return a.message;
  try { return JSON.stringify(a); } catch { return String(a); }
}

// console.error/warn를 감싸 최근 N개를 버퍼링. 원본은 항상 호출. 재귀·예외로 콘솔을 깨지 않는다.
export function installConsoleCapture(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  (['error', 'warn'] as const).forEach((lvl) => {
    const orig = console[lvl].bind(console);
    console[lvl] = (...args: unknown[]) => {
      try {
        buffer.push({ t: Date.now(), level: lvl, message: args.map(stringifyArg).join(' ').slice(0, 300) });
        if (buffer.length > LIMITS.console) buffer.splice(0, buffer.length - LIMITS.console);
      } catch { /* 콘솔 캡처가 앱을 깨지 않도록 silent */ }
      orig(...args);
    };
  });
}

export function getConsoleEntries(): ConsoleEntry[] {
  return buffer.slice();
}

// 테스트 전용.
export function _resetConsoleBuffer(): void {
  buffer.length = 0;
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/lib/client-log/console-buffer.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/client-log/console-buffer.ts apps/web/src/lib/client-log/console-buffer.test.ts
git commit -m "feat(web): console 캡처 링버퍼 (최근 10개, 재귀 가드)"
```

---

## Task 8: 메타 수집기 collect.ts

**Files:**
- Create: `apps/web/src/lib/client-log/collect.ts`

- [ ] **Step 1: 구현**

```ts
import { getBreadcrumbs } from './breadcrumbs';
import { getConsoleEntries } from './console-buffer';
import { parseUserAgent } from './user-agent';
import { stripQuery } from './redact';
import type { Diagnostics } from './types';

export function getAppVersion(): string | undefined {
  // 빌드 타임 주입(미설정 시 undefined). next.config에서 NEXT_PUBLIC_APP_VERSION 주입 권장.
  return process.env.NEXT_PUBLIC_APP_VERSION || undefined;
}

export function getPathname(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return stripQuery(window.location.pathname);
}

interface NavigatorWithConnection extends Navigator {
  connection?: { effectiveType?: string };
}

export interface ClientMeta {
  pathname?: string;
  appVersion?: string;
  browser?: string;
  os?: string;
  diagnostics: Diagnostics;
}

// 현재 브라우저 상태 스냅샷. SSR에서는 빈 진단으로 안전.
export function collectClientMeta(): ClientMeta {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const { browser, os } = parseUserAgent(ua);
  const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorWithConnection) : undefined;

  const diagnostics: Diagnostics = {
    breadcrumbs: getBreadcrumbs(),
    console: getConsoleEntries(),
    rawUA: ua || undefined,
    device: typeof window !== 'undefined'
      ? { viewport: [window.innerWidth, window.innerHeight], screen: [window.screen.width, window.screen.height] }
      : undefined,
    network: nav ? { online: nav.onLine, effectiveType: nav.connection?.effectiveType } : undefined,
  };

  return { pathname: getPathname(), appVersion: getAppVersion(), browser, os, diagnostics };
}
```

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/lib/client-log/collect.ts
git commit -m "feat(web): 클라이언트 메타 수집기 (경로·UA·디바이스·네트워크·버퍼)"
```

---

## Task 9: client-logger.ts 보강

**Files:**
- Modify: `apps/web/src/lib/client-logger.ts` (전체 교체)

- [ ] **Step 1: 전체 교체**

```ts
/**
 * 클라이언트 → 서버 로그 push helper.
 * - 5초 dedupe(level+source+message) + runtime/promise는 fingerprint 30초 dedupe
 * - PII redact (email/phone) — message·stack·context·diagnostics
 * - 자동 메타 부착(pathname·appVersion·browser/os·device·network·breadcrumbs·console·fingerprint)
 * - fetch 실패 silent(재귀 방지)
 */
import type { ClientLogLevel, ClientLogSource, ClientLogPayload } from './client-log/types';
import { LIMITS } from './client-log/types';
import { redact } from './client-log/redact';
import { buildFingerprint } from './client-log/fingerprint';
import { collectClientMeta } from './client-log/collect';
import { pushBreadcrumb } from './client-log/breadcrumbs';

const DEDUPE_MS = 5_000;
const FP_DEDUPE_MS = 30_000;
const lastSeen = new Map<string, number>();
const fpSeen = new Map<string, number>();

interface LogExtra {
  stack?: string;
  componentStack?: string;
  digest?: string;
}

function dedupePrune(map: Map<string, number>, now: number, windowMs: number): void {
  if (map.size > 200) {
    for (const [k, t] of map) if (now - t > windowMs) map.delete(k);
  }
}

function push(
  level: ClientLogLevel,
  source: ClientLogSource,
  message: string,
  context?: Record<string, unknown>,
  extra: LogExtra = {},
): void {
  const now = Date.now();

  const key = `${level}:${source}:${message}`;
  const last = lastSeen.get(key);
  if (last && now - last < DEDUPE_MS) return;
  lastSeen.set(key, now);
  dedupePrune(lastSeen, now, DEDUPE_MS);

  const fingerprint = buildFingerprint(source, message, extra.stack);
  // 자동 포착은 렌더 루프 폭주 대비 fingerprint 30초 dedupe.
  if (source === 'runtime' || source === 'promise') {
    const fpLast = fpSeen.get(fingerprint);
    if (fpLast && now - fpLast < FP_DEDUPE_MS) return;
    fpSeen.set(fingerprint, now);
    dedupePrune(fpSeen, now, FP_DEDUPE_MS);
  }

  if (typeof window === 'undefined') return; // SSR 가드

  const meta = collectClientMeta();
  const diagnostics = {
    ...meta.diagnostics,
    ...(extra.componentStack ? { componentStack: extra.componentStack } : {}),
    ...(extra.digest ? { digest: extra.digest } : {}),
  };

  const payload: ClientLogPayload = {
    level,
    source,
    message: String(redact(message)).slice(0, LIMITS.message),
    pathname: meta.pathname,
    appVersion: meta.appVersion,
    browser: meta.browser,
    os: meta.os,
    fingerprint,
    ...(extra.stack ? { stack: String(redact(extra.stack)).slice(0, LIMITS.stack) } : {}),
    diagnostics: redact(diagnostics) as ClientLogPayload['diagnostics'],
    ...(context ? { context: redact(context) as Record<string, unknown> } : {}),
  };

  void fetch('/api/v1/client-log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => { /* silent */ });

  // 이 로그 자체를 다음 에러의 breadcrumb 트레일에 남김(자신은 위 스냅샷에 미포함).
  pushBreadcrumb({ type: 'log', label: `${level}:${source}`, data: { message: payload.message } });
}

export const clientLog = {
  error: (source: ClientLogSource, message: string, context?: Record<string, unknown>, extra?: LogExtra) =>
    push('error', source, message, context, extra),
  warn: (source: ClientLogSource, message: string, context?: Record<string, unknown>, extra?: LogExtra) =>
    push('warn', source, message, context, extra),
  info: (source: ClientLogSource, message: string, context?: Record<string, unknown>, extra?: LogExtra) =>
    push('info', source, message, context, extra),
};
```

> 기존 호출부(VideoRoom·useSocket)는 `(source, message, context)` 3-인자라 그대로 동작. `extra`는 신규 자동 포착·에러 바운더리에서만 사용.

- [ ] **Step 2: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/lib/client-logger.ts src/lib/client-log`
Expected: PASS, 0 errors.

- [ ] **Step 3: 기존 호출부 회귀 확인 (수동 grep)**

Run: `grep -rn "clientLog\." apps/web/src/features apps/web/src/components | grep -v test`
Expected: 모든 호출이 `(source, message)` 또는 `(source, message, context)` 형태 — 변경 불필요 확인.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/lib/client-logger.ts
git commit -m "feat(web): clientLog 메타 자동 부착·stack·fingerprint dedupe 보강"
```

---

## Task 10: 전역 핸들러 `<ClientDiagnostics/>` + 마운트

**Files:**
- Create: `apps/web/src/components/ClientDiagnostics.tsx`
- Modify: `apps/web/src/app/layout.tsx`

- [ ] **Step 1: 컴포넌트 작성**

```tsx
'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { clientLog } from '@/lib/client-logger';
import { pushBreadcrumb } from '@/lib/client-log/breadcrumbs';
import { installConsoleCapture } from '@/lib/client-log/console-buffer';

// 전역 진단 수집기 — 루트에 1회 마운트. window 에러·promise rejection을 자동 포착하고
// 라우트 이동을 breadcrumb로 기록한다. console 캡처도 여기서 설치.
export function ClientDiagnostics() {
  const pathname = usePathname();

  useEffect(() => {
    installConsoleCapture();
  }, []);

  useEffect(() => {
    if (pathname) pushBreadcrumb({ type: 'navigation', label: pathname });
  }, [pathname]);

  useEffect(() => {
    function onError(e: ErrorEvent) {
      clientLog.error('runtime', e.message || 'Uncaught error', undefined, { stack: e.error?.stack });
    }
    function onRejection(e: PromiseRejectionEvent) {
      const reason: unknown = e.reason;
      const message = reason instanceof Error ? reason.message : String(reason);
      const stack = reason instanceof Error ? reason.stack : undefined;
      clientLog.error('promise', message || 'Unhandled rejection', undefined, { stack });
    }
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  return null;
}
```

- [ ] **Step 2: 루트 layout에 마운트**

`apps/web/src/app/layout.tsx`에서 `<SessionProvider>` import 아래에 추가:
```tsx
import { ClientDiagnostics } from '@/components/ClientDiagnostics';
```
그리고 `<ToastProvider>{children}</ToastProvider>` 를 감싸는 위치에 `<ClientDiagnostics/>`를 형제로 추가:
```tsx
        <SessionProvider session={session}>
          <ClientDiagnostics />
          <ToastProvider>{children}</ToastProvider>
        </SessionProvider>
```

- [ ] **Step 3: typecheck + build 확인**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS. (`usePathname`은 client 컴포넌트에서만 — 'use client' 확인.)

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/components/ClientDiagnostics.tsx apps/web/src/app/layout.tsx
git commit -m "feat(web): 전역 에러 자동 포착 ClientDiagnostics 마운트"
```

---

## Task 11: React 에러 바운더리 보고

**Files:**
- Modify: `apps/web/src/app/error.tsx`
- Modify: `apps/web/src/app/(app)/error.tsx`
- Create: `apps/web/src/app/global-error.tsx`

- [ ] **Step 1: `app/error.tsx`의 useEffect 교체**

기존:
```tsx
import { useEffect } from 'react';

export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    console.error('[GlobalError]', error);
  }, [error]);
```
교체:
```tsx
import { useEffect } from 'react';
import { clientLog } from '@/lib/client-logger';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[GlobalError]', error);
    clientLog.error('react', error.message || 'render error', undefined, { stack: error.stack, digest: error.digest });
  }, [error]);
```

- [ ] **Step 2: `app/(app)/error.tsx`의 useEffect 교체**

기존:
```tsx
import { useEffect } from 'react';

export default function ChatError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    console.error('[ChatError]', error);
  }, [error]);
```
교체:
```tsx
import { useEffect } from 'react';
import { clientLog } from '@/lib/client-logger';

export default function ChatError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[ChatError]', error);
    clientLog.error('react', error.message || 'render error', undefined, { stack: error.stack, digest: error.digest });
  }, [error]);
```

- [ ] **Step 3: `app/global-error.tsx` 생성**

global-error는 루트 layout까지 교체하므로 자체 `<html><body>` 필요. ClientDiagnostics가 죽은 상황의 최후 보고망.
```tsx
'use client';

import { useEffect } from 'react';
import { clientLog } from '@/lib/client-logger';

export default function GlobalErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[RootGlobalError]', error);
    clientLog.error('react', error.message || 'root render error', undefined, { stack: error.stack, digest: error.digest });
  }, [error]);

  return (
    <html lang="ko">
      <body style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center', background: '#1e1f22', color: '#fff', fontFamily: 'sans-serif' }}>
        <div style={{ textAlign: 'center' }}>
          <h2>예상치 못한 오류</h2>
          <p style={{ color: '#a1a1aa', fontSize: 14 }}>{error.message || '알 수 없는 오류가 발생했습니다'}</p>
          <button onClick={reset} style={{ marginTop: 16, padding: '10px 20px', background: '#ea580c', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer' }}>
            다시 시도
          </button>
        </div>
      </body>
    </html>
  );
}
```

- [ ] **Step 4: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add "apps/web/src/app/error.tsx" "apps/web/src/app/(app)/error.tsx" apps/web/src/app/global-error.tsx
git commit -m "feat(web): React 에러 바운더리에서 클라이언트 로그 보고"
```

---

## Task 12: 수집 API 확장 (TDD)

**Files:**
- Modify: `apps/web/src/app/api/v1/client-log/route.ts`
- Create: `apps/web/src/app/api/v1/client-log/__tests__/validate.test.ts`

> `validate()`를 export해 단위 테스트한다(route 핸들러는 auth/prisma 의존이라 validate 함수만 검증).

- [ ] **Step 1: route.ts 교체**

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { VALID_LEVELS, VALID_SOURCES, LIMITS, type ClientLogPayload } from '@/lib/client-log/types';

/**
 * POST /api/v1/client-log
 * 클라이언트 측 사고/품질/에러 로그 push (인증 + rate limit + 검증).
 */

const RATE_LIMIT_MAX = 60; // 자동 포착 추가로 30 → 60 상향
const RATE_LIMIT_WINDOW_MS = 60_000;
const rateLimit = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const entry = rateLimit.get(userId);
  if (!entry || entry.resetAt < now) {
    rateLimit.set(userId, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_LIMIT_MAX) return false;
  entry.count++;
  return true;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function optStr(v: unknown, max: number): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v.slice(0, max) : undefined;
}

export function validate(body: unknown): ClientLogPayload | null {
  if (!isPlainObject(body)) return null;
  const b = body;
  if (typeof b['level'] !== 'string' || !VALID_LEVELS.has(b['level'])) return null;
  if (typeof b['source'] !== 'string' || !VALID_SOURCES.has(b['source'])) return null;
  if (typeof b['message'] !== 'string' || b['message'].length === 0 || b['message'].length > LIMITS.message) return null;
  if (b['context'] !== undefined && !isPlainObject(b['context'])) return null;
  if (b['diagnostics'] !== undefined && !isPlainObject(b['diagnostics'])) return null;
  // diagnostics 크기 상한 — 과대 payload 차단.
  if (b['diagnostics'] !== undefined && JSON.stringify(b['diagnostics']).length > LIMITS.diagnosticsJson) return null;

  return {
    level: b['level'] as ClientLogPayload['level'],
    source: b['source'] as ClientLogPayload['source'],
    message: b['message'],
    pathname: optStr(b['pathname'], 500),
    stack: optStr(b['stack'], LIMITS.stack),
    fingerprint: optStr(b['fingerprint'], 64),
    appVersion: optStr(b['appVersion'], 100),
    browser: optStr(b['browser'], 100),
    os: optStr(b['os'], 100),
    diagnostics: b['diagnostics'] as ClientLogPayload['diagnostics'],
    context: b['context'] as Record<string, unknown> | undefined,
  };
}

export const POST = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  if (!checkRateLimit(session.user.id)) {
    return NextResponse.json({ error: { code: 'RATE_LIMITED', message: 'Too many client logs' } }, { status: 429 });
  }

  const body: unknown = await req.json().catch(() => null);
  const parsed = validate(body);
  if (!parsed) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid payload' } }, { status: 400 });
  }

  await prisma.clientLog.create({
    data: {
      userId: session.user.id,
      level: parsed.level,
      source: parsed.source,
      message: parsed.message,
      pathname: parsed.pathname ?? null,
      stack: parsed.stack ?? null,
      fingerprint: parsed.fingerprint ?? null,
      appVersion: parsed.appVersion ?? null,
      browser: parsed.browser ?? null,
      os: parsed.os ?? null,
      ...(parsed.diagnostics !== undefined ? { diagnostics: parsed.diagnostics as object } : {}),
      ...(parsed.context !== undefined ? { context: parsed.context as object } : {}),
    },
  });

  return NextResponse.json({ data: { ok: true } }, { status: 201 });
});
```

- [ ] **Step 2: validate 테스트 작성**

```ts
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { validate } from '../route';

describe('client-log validate', () => {
  it('신규 source(runtime)와 진단 필드를 수용', () => {
    const out = validate({
      level: 'error', source: 'runtime', message: 'boom',
      pathname: '/chat/x', stack: 'Error\n at f', fingerprint: 'abc',
      appVersion: 'v1', browser: 'Chrome 120', os: 'macOS 14',
      diagnostics: { breadcrumbs: [], device: { viewport: [800, 600], screen: [1440, 900] } },
    });
    expect(out).not.toBeNull();
    expect(out!.source).toBe('runtime');
    expect(out!.pathname).toBe('/chat/x');
  });

  it('알 수 없는 source는 거부', () => {
    expect(validate({ level: 'error', source: 'bogus', message: 'x' })).toBeNull();
  });

  it('과대 diagnostics는 거부', () => {
    const huge = { blob: 'x'.repeat(20_001) };
    expect(validate({ level: 'error', source: 'runtime', message: 'x', diagnostics: huge })).toBeNull();
  });

  it('배열 diagnostics는 거부', () => {
    expect(validate({ level: 'error', source: 'runtime', message: 'x', diagnostics: [] })).toBeNull();
  });

  it('기존 3필드 페이로드(하위호환)도 수용', () => {
    expect(validate({ level: 'warn', source: 'video', message: 'q' })).not.toBeNull();
  });
});
```

- [ ] **Step 3: 테스트 실행**

Run: `pnpm --filter @campfire/web exec vitest run src/app/api/v1/client-log/__tests__/validate.test.ts`
Expected: PASS (5 케이스).

- [ ] **Step 4: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/app/api/v1/client-log`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/api/v1/client-log
git commit -m "feat(web): client-log API 신규 진단 필드 검증·저장 + rate limit 상향"
```

---

## Task 13: 어드민 API 확장

**Files:**
- Modify: `apps/admin/src/app/api/v1/admin/client-log/route.ts`

- [ ] **Step 1: select·필터 확장**

`const where: Record<string, unknown> = {};` 블록에 추가(기존 level/source/userId 아래):
```ts
  const pathname = url.searchParams.get('pathname');
  const browser = url.searchParams.get('browser');
  const appVersion = url.searchParams.get('appVersion');
  if (pathname) where['pathname'] = { contains: pathname, mode: 'insensitive' };
  if (browser) where['browser'] = { contains: browser, mode: 'insensitive' };
  if (appVersion) where['appVersion'] = appVersion;
```
(이 줄들은 `const userId = ...` 와 같은 위치, where 채우기 전에 `url.searchParams.get` 묶음에 함께 둔다.)

`findMany`의 `select`에 신규 필드 추가:
```ts
    select: {
      id: true,
      userId: true,
      level: true,
      source: true,
      message: true,
      pathname: true,
      fingerprint: true,
      appVersion: true,
      browser: true,
      os: true,
      stack: true,
      diagnostics: true,
      context: true,
      createdAt: true,
      user: { select: { name: true, email: true } },
    },
```

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/admin typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/admin/src/app/api/v1/admin/client-log/route.ts
git commit -m "feat(admin): client-log 조회에 진단 필드·경로/브라우저/앱버전 필터 추가"
```

---

## Task 14: 어드민 _lib 확장 (TDD)

**Files:**
- Modify: `apps/admin/src/app/client-log/_lib.ts`
- Modify: `apps/admin/src/app/client-log/_lib.test.ts` (기존 파일에 케이스 추가)

- [ ] **Step 1: 실패 테스트 추가**

`_lib.test.ts` 끝에 추가(기존 import에 `buildClientLogQueryString` 포함):
```ts
describe('buildClientLogQueryString — 신규 필터', () => {
  it('pathname·browser·appVersion을 쿼리에 포함', () => {
    const qs = buildClientLogQueryString({
      level: 'all', source: 'all', userSearch: '', dateFrom: '', dateTo: '',
      pathname: '/chat', browser: 'Chrome', appVersion: 'v1',
    });
    const p = new URLSearchParams(qs);
    expect(p.get('pathname')).toBe('/chat');
    expect(p.get('browser')).toBe('Chrome');
    expect(p.get('appVersion')).toBe('v1');
  });
  it('빈 신규 필터는 생략', () => {
    const qs = buildClientLogQueryString({
      level: 'all', source: 'all', userSearch: '', dateFrom: '', dateTo: '',
      pathname: '', browser: '', appVersion: '',
    });
    expect(qs).toBe('');
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/admin exec vitest run src/app/client-log/_lib.test.ts`
Expected: FAIL (ClientLogFilter에 신규 키 없음 / 쿼리 미포함).

- [ ] **Step 3: _lib.ts 수정**

`SOURCES` 확장:
```ts
export const SOURCES = ['all', 'video', 'voice', 'socket', 'media', 'runtime', 'promise', 'react', 'network'] as const;
```
`ClientLogSource` 타입 확장:
```ts
export type ClientLogSource = 'video' | 'voice' | 'socket' | 'media' | 'runtime' | 'promise' | 'react' | 'network';
```
`ClientLogFilter` 인터페이스에 신규 필드 추가:
```ts
export interface ClientLogFilter {
  level: string;
  source: string;
  userSearch: string;
  dateFrom: string;
  dateTo: string;
  pathname: string;
  browser: string;
  appVersion: string;
}
```
`buildClientLogQueryString` 본문에 추가(기존 set 뒤, return 전):
```ts
  if (filter.pathname) params.set('pathname', filter.pathname);
  if (filter.browser) params.set('browser', filter.browser);
  if (filter.appVersion) params.set('appVersion', filter.appVersion);
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/admin exec vitest run src/app/client-log/_lib.test.ts`
Expected: PASS (기존 + 신규 케이스).

- [ ] **Step 5: Commit**

```bash
git add apps/admin/src/app/client-log/_lib.ts apps/admin/src/app/client-log/_lib.test.ts
git commit -m "feat(admin): client-log _lib에 신규 source·경로/브라우저/앱버전 필터"
```

---

## Task 15: 어드민 상세 패널 컴포넌트

**Files:**
- Create: `apps/admin/src/app/client-log/LogDetailPanel.tsx`

- [ ] **Step 1: 컴포넌트 작성**

```tsx
'use client';

import { formatDateKR } from '@/lib/constants';
import type { ClientLogSource } from './_lib';

export interface ClientLogDetail {
  id: string;
  level: string;
  source: ClientLogSource;
  message: string;
  pathname: string | null;
  fingerprint: string | null;
  appVersion: string | null;
  browser: string | null;
  os: string | null;
  stack: string | null;
  diagnostics: Record<string, unknown> | null;
  context: Record<string, unknown> | null;
  createdAt: string;
  user: { name: string; email: string } | null;
}

interface Breadcrumb { t: number; type: string; label: string; data?: Record<string, unknown> }
interface ConsoleEntry { t: number; level: string; message: string }

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <h4 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">{title}</h4>
      {children}
    </div>
  );
}

export function LogDetailPanel({ log, onClose }: { log: ClientLogDetail; onClose: () => void }) {
  const d = (log.diagnostics ?? {}) as {
    breadcrumbs?: Breadcrumb[]; console?: ConsoleEntry[];
    device?: { viewport: [number, number]; screen: [number, number] };
    network?: { online: boolean; effectiveType?: string };
    componentStack?: string; digest?: string; rawUA?: string;
  };

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-[480px] overflow-y-auto border-l border-zinc-800 bg-zinc-950 p-5 shadow-2xl">
      <div className="mb-4 flex items-start justify-between">
        <div>
          <p className="text-xs text-zinc-500">{formatDateKR(log.createdAt)}</p>
          <p className="text-sm font-semibold text-white break-all">{log.message}</p>
        </div>
        <button onClick={onClose} className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-white" aria-label="닫기">✕</button>
      </div>

      <div className="space-y-4 text-xs text-zinc-300">
        <Section title="기본">
          <dl className="grid grid-cols-[80px_1fr] gap-y-1">
            <dt className="text-zinc-500">레벨</dt><dd>{log.level} · {log.source}</dd>
            <dt className="text-zinc-500">경로</dt><dd className="break-all">{log.pathname ?? '-'}</dd>
            <dt className="text-zinc-500">브라우저</dt><dd>{log.browser ?? '-'} / {log.os ?? '-'}</dd>
            <dt className="text-zinc-500">앱버전</dt><dd>{log.appVersion ?? '-'}</dd>
            <dt className="text-zinc-500">fingerprint</dt><dd className="font-mono">{log.fingerprint ?? '-'}</dd>
            <dt className="text-zinc-500">사용자</dt><dd>{log.user ? `${log.user.name} (${log.user.email})` : '-'}</dd>
          </dl>
        </Section>

        {log.stack && (
          <Section title="스택">
            <pre className="overflow-x-auto rounded bg-zinc-900 p-2 text-[11px] leading-relaxed text-zinc-400 whitespace-pre-wrap break-all">{log.stack}</pre>
          </Section>
        )}

        {d.componentStack && (
          <Section title="컴포넌트 스택">
            <pre className="overflow-x-auto rounded bg-zinc-900 p-2 text-[11px] text-zinc-400 whitespace-pre-wrap break-all">{d.componentStack}</pre>
          </Section>
        )}

        {d.breadcrumbs && d.breadcrumbs.length > 0 && (
          <Section title="브레드크럼 (직전 행동)">
            <ol className="space-y-1 border-l border-zinc-800 pl-3">
              {d.breadcrumbs.map((b, i) => (
                <li key={i} className="relative">
                  <span className="text-zinc-600">{new Date(b.t).toLocaleTimeString('ko-KR')}</span>{' '}
                  <span className="text-zinc-500">[{b.type}]</span> {b.label}
                  {b.data?.['message'] ? <span className="text-zinc-600"> — {String(b.data['message'])}</span> : null}
                </li>
              ))}
            </ol>
          </Section>
        )}

        {(d.device || d.network) && (
          <Section title="디바이스 / 네트워크">
            <dl className="grid grid-cols-[80px_1fr] gap-y-1">
              {d.device && <><dt className="text-zinc-500">뷰포트</dt><dd>{d.device.viewport.join('×')} (화면 {d.device.screen.join('×')})</dd></>}
              {d.network && <><dt className="text-zinc-500">네트워크</dt><dd>{d.network.online ? 'online' : 'offline'}{d.network.effectiveType ? ` · ${d.network.effectiveType}` : ''}</dd></>}
            </dl>
          </Section>
        )}

        {d.console && d.console.length > 0 && (
          <Section title="콘솔 히스토리">
            <ul className="space-y-1">
              {d.console.map((c, i) => (
                <li key={i} className="break-all"><span className="text-zinc-600">[{c.level}]</span> {c.message}</li>
              ))}
            </ul>
          </Section>
        )}

        <Section title="raw (context / diagnostics)">
          <pre className="overflow-x-auto rounded bg-zinc-900 p-2 text-[10px] text-zinc-500 whitespace-pre-wrap break-all">{JSON.stringify({ context: log.context, diagnostics: log.diagnostics }, null, 2)}</pre>
        </Section>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/admin typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/admin/src/app/client-log/LogDetailPanel.tsx
git commit -m "feat(admin): client-log 상세 드릴다운 패널 컴포넌트"
```

---

## Task 16: 어드민 페이지 통합 (컬럼·필터·드릴다운)

**Files:**
- Modify: `apps/admin/src/app/client-log/page.tsx`

- [ ] **Step 1: `ClientLogItem` 타입을 상세 필드 포함으로 확장 + import**

상단 import에 추가:
```tsx
import { LogDetailPanel, type ClientLogDetail } from './LogDetailPanel';
```
`interface ClientLogItem` 를 제거하고 `ClientLogDetail`을 사용(동일 형태). `logs` state 타입을 `ClientLogDetail[]`로 변경.

- [ ] **Step 2: 신규 필터 state + 쿼리 연결**

`const [dateTo, setDateTo] = useState('');` 아래 추가:
```tsx
  const [pathnameFilter, setPathnameFilter] = useState('');
  const [browserFilter, setBrowserFilter] = useState('');
  const [appVersionFilter, setAppVersionFilter] = useState('');
  const [selected, setSelected] = useState<ClientLogDetail | null>(null);
```
`buildClientLogQueryString({ level, source, userSearch, dateFrom, dateTo })` 호출을 아래로 교체:
```tsx
      const qs = buildClientLogQueryString({
        level, source, userSearch, dateFrom, dateTo,
        pathname: pathnameFilter, browser: browserFilter, appVersion: appVersionFilter,
      });
```
`loadLogs`의 deps 배열에 `pathnameFilter, browserFilter, appVersionFilter` 추가.

- [ ] **Step 3: 경로 컬럼 추가 + context 컬럼 제거**

`columns` 배열에서 `source` 컬럼 다음에 추가:
```tsx
    {
      key: 'pathname', label: '경로',
      render: (r) => <span className="text-xs text-zinc-400 break-all">{r.pathname ?? '-'}</span>,
    },
```
`context` 컬럼 항목(`key: 'context' ...`)과 `ContextCell` 컴포넌트·관련 import(`buildContextPreview, isContextEmpty, stringifyContextValue, ChevronDown, ChevronRight`)는 제거(상세 패널이 대체).

- [ ] **Step 4: 필터 UI + DataTable onRowClick + 패널 렌더**

날짜 필터 `<div>` 다음(필터 묶음 안)에 추가:
```tsx
          <input value={pathnameFilter} onChange={(e) => setPathnameFilter(e.target.value)} placeholder="경로 (/chat...)"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none" />
          <input value={browserFilter} onChange={(e) => setBrowserFilter(e.target.value)} placeholder="브라우저"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none" />
          <input value={appVersionFilter} onChange={(e) => setAppVersionFilter(e.target.value)} placeholder="앱버전"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none" />
```
`<DataTable ... />` 에 `onRowClick={setSelected}` 추가. 그리고 `<main>` 닫기 직전에:
```tsx
        {selected && <LogDetailPanel log={selected} onClose={() => setSelected(null)} />}
```
헤더 설명 문구도 갱신:
```tsx
          <p className="mt-1 text-sm text-zinc-500">사용자 에러·사고 추적용 (자동 포착 + 진단 상세). 행 클릭 시 상세.</p>
```

- [ ] **Step 5: typecheck + lint**

Run: `pnpm --filter @campfire/admin typecheck && pnpm --filter @campfire/admin exec eslint src/app/client-log`
Expected: PASS, 0 errors. (제거한 import의 unused 경고 없는지 확인.)

- [ ] **Step 6: Commit**

```bash
git add apps/admin/src/app/client-log/page.tsx
git commit -m "feat(admin): client-log 목록 경로 컬럼·신규 필터·행 클릭 상세 드릴다운"
```

---

## Task 17: 최종 검증 + retention 후속 메모

**Files:**
- (검증 전용, 코드 변경 없음. 단 후속 메모를 WORKLOG/BACKLOG에 남길 수 있음)

- [ ] **Step 1: 전체 검증 (web)**

Run: `pnpm --filter @campfire/web verify` (또는 lint+typecheck+test)
Expected: 신규 테스트 통과, 기존 9개 DB 의존 실패 외 회귀 없음.

- [ ] **Step 2: 전체 검증 (admin)**

Run: `pnpm --filter @campfire/admin lint && pnpm --filter @campfire/admin typecheck && pnpm --filter @campfire/admin test`
Expected: PASS.

- [ ] **Step 3: 비밀정보 누출 점검**

Run: `git diff origin/main...HEAD | grep -iE "API_KEY|SECRET|PASSWORD|TOKEN" || echo "clean"`
Expected: "clean".

- [ ] **Step 4: retention 후속 메모 (선택)**

`BACKLOG.md`에 한 줄 추가: 진단 필드로 row가 커졌으니 `client_logs` 90일 retention cron(apps/api 스케줄러 또는 cron-registry) 구현 권장. 커밋:
```bash
git add BACKLOG.md && git commit -m "docs(backlog): client_logs 90일 retention cron 후속 권장"
```

- [ ] **Step 5: PR 생성 (배포는 명시 요청 시)**

Run: `git push -u origin feat/client-error-logging-enrichment && gh pr create --base main --fill`
Expected: PR URL. 본문에 Review Gate(마이그레이션) 명시.

---

## 자체 검토 메모

- **스펙 커버리지**: 자동 포착(Task 10·11), 진단 필드(Task 2·8·9), 하이브리드 저장(Task 1·12), PII(Task 3·9), 어드민 드릴다운(Task 15·16), 필터(Task 13·14·16) — 모두 매핑됨.
- **타입 일관성**: `ClientLogPayload`/`Diagnostics`/`ClientLogSource`는 `lib/client-log/types.ts` 단일 정의, API·어드민이 동일 형태 사용. 어드민 `ClientLogDetail`은 표시 전용(서버 select와 1:1).
- **범위 밖**: 그룹핑 UI·Redis rate limit·retention cron(메모만).
