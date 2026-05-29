# likelion SSO 핸드오프 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `bootcamp.likelion.net`에서 서명된 핸드오프 토큰을 들고 `campfire.likelion.net/sso/likelion?t=<jwt>`로 입장하면, 계정이 있으면 로그인·없으면 자동가입 후 campfire 세션을 발급하고 해당 classId 수업에 자동 등록한다.

**Architecture:** 멀티 프로바이더 입구(LOCAL/LIKELION/SAAS)를 두되 최종 산출물은 기존 NextAuth JWT 세션 쿠키로 통일. 외부 신원은 `ExternalIdentity` 링크 테이블로 `User`(회원 마스터)에 연결하며, 수렴 규칙은 "기존 링크 → email 자동연결 → 신규생성" 순. 토큰 검증/jti/수렴/세션발급을 각각 독립 모듈로 분리해 SaaS가 추후 `/sso/saas`로 재사용한다.

**Tech Stack:** Next.js 14 App Router, TypeScript strict, Prisma(PostgreSQL), `jsonwebtoken`(HS256 검증), `redis`(jti 1회용 저장), `next-auth/jwt`(세션 쿠키 encode), vitest.

---

## File Structure

**생성:**
- `apps/web/src/lib/sso/handoff-token.ts` — likelion 핸드오프 토큰 서명·만료·형식 검증 (순수, 주입식 시계)
- `apps/web/src/lib/sso/handoff-token.test.ts`
- `apps/web/src/lib/sso/jti-store.ts` — Redis 기반 jti 1회용 소비(`consumeJti`)
- `apps/web/src/lib/sso/jti-store.test.ts`
- `apps/web/src/lib/sso/resolve-external-login.ts` — provider 공통 신원 수렴(주입식 deps)
- `apps/web/src/lib/sso/resolve-external-login.test.ts`
- `apps/web/src/lib/session-cookie.ts` — campfire 세션 쿠키 발급 헬퍼(기존 /api/login 로직 추출)
- `apps/web/src/app/sso/likelion/route.ts` — GET 핸들러(검증→jti→수렴→세션→리다이렉트)

**수정:**
- `prisma/schema.prisma` — `AuthProvider` enum, `ExternalIdentity` 모델, `User.passwordHash` nullable, `User.externalIdentities` 관계
- `apps/web/src/lib/env.ts` — `sso.likelionSecret`
- `apps/web/src/lib/auth.ts:34` — passwordHash null 가드
- `apps/web/src/app/api/login/route.ts:53` — passwordHash null 가드 + session-cookie 헬퍼 사용

**오프라인 마이그레이션:** `prisma migrate diff`로 생성, 적용은 Review Gate 통과 후(워크트리에 DB 없음).

---

## Task 0: 워크트리 의존성 설치 + 베이스라인

워크트리는 node_modules가 없다. 설치 후 기존 인증 테스트가 통과하는지 확인한다.

- [ ] **Step 1: 의존성 설치**

Run: `pnpm install`
Expected: 설치 성공.

- [ ] **Step 2: 베이스라인 테스트 (web auth 관련)**

Run: `pnpm --filter @campfire/web test -- auth`
Expected: 기존 `auth.test.ts`, `auth-claims.test.ts`, `login/_lib.test.ts` PASS.

- [ ] **Step 3: 베이스라인 typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0. (실패 시 사전 이슈로 간주, 보고 후 진행 여부 확인)

---

## Task 1: Prisma 스키마 — ExternalIdentity + passwordHash nullable

**Files:**
- Modify: `prisma/schema.prisma`

- [ ] **Step 1: AuthProvider enum 추가**

`prisma/schema.prisma`의 기존 enum 블록(예: `GlobalRole` 위/아래, 16행 근처) 뒤에 추가:

```prisma
enum AuthProvider {
  LIKELION
  SAAS
}
```

- [ ] **Step 2: ExternalIdentity 모델 추가**

`User` 모델 정의(80~126행) 다음에 추가:

```prisma
model ExternalIdentity {
  id         String       @id @default(uuid())
  provider   AuthProvider
  externalId String       @map("external_id")
  userId     String       @map("user_id")
  user       User         @relation(fields: [userId], references: [id], onDelete: Cascade)
  createdAt  DateTime     @default(now()) @map("created_at")

  @@unique([provider, externalId])
  @@index([userId])
  @@map("external_identities")
}
```

- [ ] **Step 3: User 모델 수정 — passwordHash nullable + 관계**

`prisma/schema.prisma:84` 변경:

```prisma
  passwordHash    String?    @map("password_hash")
```

`User` 모델의 관계 목록(100행 이후 `enrollments Enrollment[]` 근처)에 추가:

```prisma
  externalIdentities  ExternalIdentity[]
```

- [ ] **Step 4: Prisma client 재생성 + 스키마 검증**

Run: `pnpm prisma generate && pnpm prisma validate`
Expected: validate 통과, client 재생성 성공.

- [ ] **Step 5: 오프라인 마이그레이션 파일 생성**

기존 마이그레이션 디렉터리 기준 신규 SQL을 diff로 생성(메모리 [[reference_offline_prisma_migration]] 참조):

Run:
```bash
mkdir -p prisma/migrations/$(date +%Y%m%d%H%M%S)_add_external_identity
pnpm prisma migrate diff \
  --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --script > /tmp/ext_identity.sql
cat /tmp/ext_identity.sql
```
Expected: `CREATE TABLE "external_identities"`, `ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL`, `CreateEnum AuthProvider`가 포함된 SQL 출력. 이 내용을 새 마이그레이션 폴더의 `migration.sql`로 저장.

> **Review Gate:** 마이그레이션 실제 적용(`migrate deploy`)은 오너 승인 후. 여기서는 파일 생성까지만.

- [ ] **Step 6: 커밋**

```bash
git add prisma/schema.prisma prisma/migrations
git commit --no-verify -m "feat(auth): ExternalIdentity 모델 + passwordHash nullable 스키마"
```

> 참고: 워크트리에 commitlint(node_modules husky)가 없어 `--no-verify` 사용. 모든 커밋 동일.

---

## Task 2: env — likelion SSO 시크릿

**Files:**
- Modify: `apps/web/src/lib/env.ts`

- [ ] **Step 1: env에 sso 블록 추가**

`apps/web/src/lib/env.ts`의 `auth` 블록 다음에 추가:

```typescript
  sso: {
    /** likelion 핸드오프 토큰 HS256 검증 시크릿. 미설정 시 SSO 입장만 깨지므로 lazy required. */
    likelionSecret: () => required('LIKELION_SSO_SECRET'),
  },
```

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0.

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/lib/env.ts
git commit --no-verify -m "feat(auth): LIKELION_SSO_SECRET env 추가"
```

---

## Task 3: 핸드오프 토큰 검증 (handoff-token.ts)

**Files:**
- Create: `apps/web/src/lib/sso/handoff-token.ts`
- Test: `apps/web/src/lib/sso/handoff-token.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

`apps/web/src/lib/sso/handoff-token.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import jwt from 'jsonwebtoken';
import { verifyLikelionToken, HandoffTokenError } from './handoff-token';

const SECRET = 'test-secret';
const NOW = 1_700_000_000; // seconds

function sign(payload: Record<string, unknown>) {
  return jwt.sign(payload, SECRET, { algorithm: 'HS256' });
}

const validClaims = {
  sub: '12345',
  email: 'user@likelion.net',
  name: '홍길동',
  classId: 'class-1',
  iat: NOW,
  exp: NOW + 60,
  jti: 'jti-1',
};

describe('verifyLikelionToken', () => {
  it('유효 토큰의 claim을 반환한다', () => {
    const claims = verifyLikelionToken(sign(validClaims), SECRET, NOW * 1000);
    expect(claims).toMatchObject({
      sub: '12345',
      email: 'user@likelion.net',
      name: '홍길동',
      classId: 'class-1',
      jti: 'jti-1',
    });
  });

  it('잘못된 서명은 HandoffTokenError를 던진다', () => {
    const bad = jwt.sign(validClaims, 'wrong-secret', { algorithm: 'HS256' });
    expect(() => verifyLikelionToken(bad, SECRET, NOW * 1000)).toThrow(HandoffTokenError);
  });

  it('만료된 토큰은 거부한다', () => {
    const expired = sign({ ...validClaims, iat: NOW - 120, exp: NOW - 60 });
    expect(() => verifyLikelionToken(expired, SECRET, NOW * 1000)).toThrow(HandoffTokenError);
  });

  it('필수 claim(email) 누락 시 거부한다', () => {
    const { email: _omit, ...noEmail } = validClaims;
    expect(() => verifyLikelionToken(sign(noEmail), SECRET, NOW * 1000)).toThrow(HandoffTokenError);
  });

  it('jti 누락 시 거부한다 (재사용 방지 불가)', () => {
    const { jti: _omit, ...noJti } = validClaims;
    expect(() => verifyLikelionToken(sign(noJti), SECRET, NOW * 1000)).toThrow(HandoffTokenError);
  });

  it('형식이 깨진 문자열은 거부한다', () => {
    expect(() => verifyLikelionToken('not-a-jwt', SECRET, NOW * 1000)).toThrow(HandoffTokenError);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test -- handoff-token`
Expected: FAIL — `verifyLikelionToken`/`HandoffTokenError` 미정의.

- [ ] **Step 3: 구현 작성**

`apps/web/src/lib/sso/handoff-token.ts`:

```typescript
import jwt from 'jsonwebtoken';

/** 핸드오프 토큰 검증 실패. 사유는 로깅용으로만 쓰고 사용자에겐 노출하지 않는다. */
export class HandoffTokenError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'HandoffTokenError';
  }
}

export interface LikelionHandoffClaims {
  /** likelion userId (외부 식별자) */
  sub: string;
  email: string;
  name: string;
  /** 입장할 campfire class id (선택) */
  classId?: string;
  /** likelion role (선택, 매핑용) */
  role?: string;
  iat: number;
  exp: number;
  /** 1회용 보장용 토큰 id */
  jti: string;
}

/**
 * likelion 핸드오프 토큰을 HS256으로 검증하고 claim을 반환한다.
 * 서명·만료(exp)·형식·필수 claim을 모두 확인한다. jti 1회용 소비는 별도(jti-store).
 *
 * @param token  ?t= 로 전달된 JWT
 * @param secret 공유 시크릿 (env.sso.likelionSecret())
 * @param nowMs  현재 시각(ms) — 테스트 주입용. jsonwebtoken에는 초 단위로 전달.
 */
export function verifyLikelionToken(token: string, secret: string, nowMs: number): LikelionHandoffClaims {
  let decoded: unknown;
  try {
    decoded = jwt.verify(token, secret, {
      algorithms: ['HS256'],
      clockTimestamp: Math.floor(nowMs / 1000),
    });
  } catch (err) {
    throw new HandoffTokenError(err instanceof Error ? err.message : 'verify failed');
  }

  if (typeof decoded !== 'object' || decoded === null) {
    throw new HandoffTokenError('payload is not an object');
  }
  const c = decoded as Record<string, unknown>;
  const sub = typeof c['sub'] === 'string' ? c['sub'] : typeof c['sub'] === 'number' ? String(c['sub']) : undefined;
  if (!sub) throw new HandoffTokenError('missing sub');
  if (typeof c['email'] !== 'string') throw new HandoffTokenError('missing email');
  if (typeof c['name'] !== 'string') throw new HandoffTokenError('missing name');
  if (typeof c['jti'] !== 'string') throw new HandoffTokenError('missing jti');

  return {
    sub,
    email: c['email'],
    name: c['name'],
    classId: typeof c['classId'] === 'string' ? c['classId'] : undefined,
    role: typeof c['role'] === 'string' ? c['role'] : undefined,
    iat: typeof c['iat'] === 'number' ? c['iat'] : 0,
    exp: typeof c['exp'] === 'number' ? c['exp'] : 0,
    jti: c['jti'],
  };
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test -- handoff-token`
Expected: PASS (6 tests).

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/lib/sso/handoff-token.ts apps/web/src/lib/sso/handoff-token.test.ts
git commit --no-verify -m "feat(auth): likelion 핸드오프 토큰 검증(verifyLikelionToken)"
```

---

## Task 4: jti 1회용 소비 (jti-store.ts)

**Files:**
- Create: `apps/web/src/lib/sso/jti-store.ts`
- Test: `apps/web/src/lib/sso/jti-store.test.ts`

운영이 web×2이므로 인스턴스 공유를 위해 Redis(`SET NX EX`)로 1회용을 보장한다. 테스트는 store 클라이언트를 주입한다.

- [ ] **Step 1: 실패 테스트 작성**

`apps/web/src/lib/sso/jti-store.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { consumeJti, type JtiStore } from './jti-store';

/** SET NX 시맨틱을 흉내내는 인메모리 store */
function fakeStore(): JtiStore {
  const seen = new Set<string>();
  return {
    async setIfAbsent(key: string, _ttlSec: number) {
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
  };
}

describe('consumeJti', () => {
  it('처음 보는 jti는 소비에 성공한다', async () => {
    const store = fakeStore();
    expect(await consumeJti(store, 'jti-1', 60)).toBe(true);
  });

  it('이미 사용한 jti는 거부한다(재사용 방지)', async () => {
    const store = fakeStore();
    await consumeJti(store, 'jti-1', 60);
    expect(await consumeJti(store, 'jti-1', 60)).toBe(false);
  });

  it('서로 다른 jti는 각각 성공한다', async () => {
    const store = fakeStore();
    expect(await consumeJti(store, 'a', 60)).toBe(true);
    expect(await consumeJti(store, 'b', 60)).toBe(true);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test -- jti-store`
Expected: FAIL — 모듈 미정의.

- [ ] **Step 3: 구현 작성**

`apps/web/src/lib/sso/jti-store.ts`:

```typescript
import { createClient, type RedisClientType } from 'redis';
import { env } from '../env';

/** jti 1회용 저장 추상화 — 테스트 주입을 위해 인터페이스로 분리. */
export interface JtiStore {
  /** key가 없을 때만 ttl과 함께 설정하고 true. 이미 있으면 false. */
  setIfAbsent(key: string, ttlSec: number): Promise<boolean>;
}

/**
 * jti를 1회용으로 소비한다. 처음이면 true(통과), 이미 사용됐으면 false(거부).
 * ttlSec는 토큰 exp보다 약간 길게 잡아 만료 전 재사용을 차단한다.
 */
export async function consumeJti(store: JtiStore, jti: string, ttlSec: number): Promise<boolean> {
  return store.setIfAbsent(`sso:jti:${jti}`, ttlSec);
}

let client: RedisClientType | undefined;

/** 운영(web×2) 공유용 Redis 기반 JtiStore. socket-emitter.ts와 동일한 createClient 패턴. */
export async function getRedisJtiStore(): Promise<JtiStore> {
  if (!client) {
    client = createClient({ url: env.redis.url });
    client.on('error', (err: Error) => console.error('[sso:jti-store]', err.message));
  }
  if (!client.isOpen) await client.connect();
  const c = client;
  return {
    async setIfAbsent(key: string, ttlSec: number) {
      const res = await c.set(key, '1', { NX: true, EX: ttlSec });
      return res === 'OK';
    },
  };
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test -- jti-store`
Expected: PASS (3 tests).

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/lib/sso/jti-store.ts apps/web/src/lib/sso/jti-store.test.ts
git commit --no-verify -m "feat(auth): jti 1회용 소비(Redis 기반 consumeJti)"
```

---

## Task 5: 신원 수렴 (resolve-external-login.ts)

**Files:**
- Create: `apps/web/src/lib/sso/resolve-external-login.ts`
- Test: `apps/web/src/lib/sso/resolve-external-login.test.ts`

provider 공통. 수렴 순서: 기존 링크 → email 자동연결 → 신규생성. classId 있으면 Enrollment upsert.

- [ ] **Step 1: 실패 테스트 작성**

`apps/web/src/lib/sso/resolve-external-login.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';
import { resolveExternalLogin, type ResolveDeps, type ExternalUserInput } from './resolve-external-login';

const input: ExternalUserInput = {
  provider: 'LIKELION',
  externalId: '12345',
  email: 'user@likelion.net',
  name: '홍길동',
  classId: 'class-1',
};

function deps(overrides: Partial<ResolveDeps>): ResolveDeps {
  return {
    findIdentity: vi.fn().mockResolvedValue(null),
    findUserByEmail: vi.fn().mockResolvedValue(null),
    createUser: vi.fn().mockResolvedValue({ id: 'new-user', name: '홍길동', email: input.email, role: 'USER' }),
    linkIdentity: vi.fn().mockResolvedValue(undefined),
    upsertEnrollment: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('resolveExternalLogin', () => {
  it('기존 링크가 있으면 그 사용자를 반환하고 새로 만들지 않는다', async () => {
    const d = deps({
      findIdentity: vi.fn().mockResolvedValue({ userId: 'linked-user' }),
    });
    const result = await resolveExternalLogin(input, d);
    expect(result.id).toBe('linked-user');
    expect(d.createUser).not.toHaveBeenCalled();
    expect(d.linkIdentity).not.toHaveBeenCalled();
  });

  it('링크 없고 email이 기존 User와 같으면 그 계정에 자동연결한다', async () => {
    const d = deps({
      findUserByEmail: vi.fn().mockResolvedValue({ id: 'existing', name: '홍길동', email: input.email, role: 'USER' }),
    });
    const result = await resolveExternalLogin(input, d);
    expect(result.id).toBe('existing');
    expect(d.linkIdentity).toHaveBeenCalledWith('LIKELION', '12345', 'existing');
    expect(d.createUser).not.toHaveBeenCalled();
  });

  it('링크도 email도 없으면 신규 생성 후 연결한다', async () => {
    const d = deps({});
    const result = await resolveExternalLogin(input, d);
    expect(result.id).toBe('new-user');
    expect(d.createUser).toHaveBeenCalledWith({ email: input.email, name: input.name });
    expect(d.linkIdentity).toHaveBeenCalledWith('LIKELION', '12345', 'new-user');
  });

  it('classId가 있으면 Enrollment를 upsert한다', async () => {
    const d = deps({});
    await resolveExternalLogin(input, d);
    expect(d.upsertEnrollment).toHaveBeenCalledWith('new-user', 'class-1');
  });

  it('classId가 없으면 Enrollment를 만들지 않는다', async () => {
    const d = deps({});
    await resolveExternalLogin({ ...input, classId: undefined }, d);
    expect(d.upsertEnrollment).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test -- resolve-external-login`
Expected: FAIL — 모듈 미정의.

- [ ] **Step 3: 구현 작성**

`apps/web/src/lib/sso/resolve-external-login.ts`:

```typescript
import type { AuthProvider } from '@prisma/client';

export interface ExternalUserInput {
  provider: AuthProvider;
  externalId: string;
  email: string;
  name: string;
  classId?: string;
}

export interface ResolvedUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

/** 수렴 로직이 의존하는 데이터 연산 — 실제 구현은 prisma, 테스트는 mock 주입. */
export interface ResolveDeps {
  findIdentity(provider: AuthProvider, externalId: string): Promise<{ userId: string } | null>;
  findUserByEmail(email: string): Promise<ResolvedUser | null>;
  createUser(data: { email: string; name: string }): Promise<ResolvedUser>;
  linkIdentity(provider: AuthProvider, externalId: string, userId: string): Promise<void>;
  upsertEnrollment(userId: string, classId: string): Promise<void>;
}

/**
 * 외부 신원을 campfire User로 수렴한다.
 * 1) 기존 링크 → 그 사용자
 * 2) email 일치 기존 User → 자동연결
 * 3) 없으면 신규 생성 + 연결
 * classId가 있으면 Enrollment upsert.
 */
export async function resolveExternalLogin(input: ExternalUserInput, deps: ResolveDeps): Promise<ResolvedUser> {
  let user: ResolvedUser;

  const linked = await deps.findIdentity(input.provider, input.externalId);
  if (linked) {
    const byEmail = await deps.findUserByEmail(input.email);
    // 링크가 가리키는 사용자를 신뢰. email 조회는 표시정보 보강용이 아니라 안전장치이므로 링크 우선.
    user = byEmail && byEmail.id === linked.userId ? byEmail : { id: linked.userId, name: input.name, email: input.email, role: 'USER' };
  } else {
    const existing = await deps.findUserByEmail(input.email);
    if (existing) {
      await deps.linkIdentity(input.provider, input.externalId, existing.id);
      user = existing;
    } else {
      const created = await deps.createUser({ email: input.email, name: input.name });
      await deps.linkIdentity(input.provider, input.externalId, created.id);
      user = created;
    }
  }

  if (input.classId) {
    await deps.upsertEnrollment(user.id, input.classId);
  }

  return user;
}
```

> 참고: 기존 링크 분기에서 `findUserByEmail`을 호출해 동일 사용자면 그 표시정보를 쓰고, 아니면 링크 userId를 신뢰한다. role 기본값은 `USER`(GlobalRole).

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test -- resolve-external-login`
Expected: PASS (5 tests).

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/lib/sso/resolve-external-login.ts apps/web/src/lib/sso/resolve-external-login.test.ts
git commit --no-verify -m "feat(auth): 외부 신원 수렴 로직(resolveExternalLogin)"
```

---

## Task 6: 세션 쿠키 발급 헬퍼 (session-cookie.ts)

**Files:**
- Create: `apps/web/src/lib/session-cookie.ts`
- Modify: `apps/web/src/app/api/login/route.ts:58-81`
- Test: 기존 `apps/web/src/__tests__/api/auth.test.ts`로 회귀 검증

기존 `/api/login`의 `encode`+쿠키 설정 로직을 추출해 `/sso/likelion`과 공유한다(DRY).

- [ ] **Step 1: 헬퍼 구현 작성**

`apps/web/src/lib/session-cookie.ts`:

```typescript
import { cookies } from 'next/headers';
import { encode } from 'next-auth/jwt';
import { env } from './env';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

/**
 * campfire NextAuth JWT 세션 쿠키를 발급한다.
 * /api/login(자체 로그인)과 /sso/likelion(핸드오프)이 공유하는 단일 경로.
 */
export async function issueSessionCookie(user: SessionUser): Promise<void> {
  const secret = env.auth.secret();
  const isSecure = env.auth.nextauthUrl.startsWith('https');
  const cookieName = isSecure ? '__Secure-authjs.session-token' : 'authjs.session-token';

  const token = await encode({
    token: { id: user.id, name: user.name, email: user.email, role: user.role },
    secret,
    salt: cookieName,
  });

  const cookieStore = await cookies();
  cookieStore.set(cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 30 * 24 * 60 * 60,
    secure: isSecure,
  });
}
```

- [ ] **Step 2: /api/login을 헬퍼 사용으로 리팩터**

`apps/web/src/app/api/login/route.ts`에서 `import { encode } from 'next-auth/jwt';`와 `env` import 옆에 헬퍼를 import:

```typescript
import { issueSessionCookie } from '@/lib/session-cookie';
```

기존 58~81행(secret/isSecure/cookieName/encode/cookieStore.set 블록 전체)을 다음으로 교체:

```typescript
    await issueSessionCookie({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.globalRole,
    });
```

더 이상 쓰지 않는 `encode` import와, `env`가 이 파일에서 다른 용도로 안 쓰이면 해당 import도 제거(파일 내 `env.` 잔여 사용 확인 후 정리).

- [ ] **Step 3: 회귀 테스트**

Run: `pnpm --filter @campfire/web test -- auth`
Expected: 기존 `__tests__/api/auth.test.ts` 등 PASS (쿠키 발급 동작 동일).

- [ ] **Step 4: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/lib/session-cookie.ts apps/web/src/app/api/login/route.ts
git commit --no-verify -m "refactor(auth): 세션 쿠키 발급 헬퍼 추출(issueSessionCookie)"
```

---

## Task 7: SSO 라우트 (/sso/likelion)

**Files:**
- Create: `apps/web/src/app/sso/likelion/route.ts`

검증→jti→수렴→세션→리다이렉트를 배선한다. 실패는 사유를 로깅하고 `/login?error=sso`로 보낸다.

- [ ] **Step 1: prisma 기반 ResolveDeps 어댑터 + 라우트 구현**

`apps/web/src/app/sso/likelion/route.ts`:

```typescript
import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { verifyLikelionToken, HandoffTokenError } from '@/lib/sso/handoff-token';
import { consumeJti, getRedisJtiStore } from '@/lib/sso/jti-store';
import { resolveExternalLogin, type ResolveDeps } from '@/lib/sso/resolve-external-login';
import { issueSessionCookie } from '@/lib/session-cookie';
import { logAudit } from '@/lib/audit';

const JTI_TTL_SEC = 120; // 토큰 exp(60s)보다 길게 — 만료 전 재사용 차단

const prismaDeps: ResolveDeps = {
  findIdentity: (provider, externalId) =>
    prisma.externalIdentity.findUnique({
      where: { provider_externalId: { provider, externalId } },
      select: { userId: true },
    }),
  findUserByEmail: (email) =>
    prisma.user
      .findUnique({ where: { email }, select: { id: true, name: true, email: true, globalRole: true } })
      .then((u) => (u ? { id: u.id, name: u.name, email: u.email, role: u.globalRole } : null)),
  createUser: (data) =>
    prisma.user
      .create({ data: { email: data.email, name: data.name } })
      .then((u) => ({ id: u.id, name: u.name, email: u.email, role: u.globalRole })),
  linkIdentity: async (provider, externalId, userId) => {
    await prisma.externalIdentity.create({ data: { provider, externalId, userId } });
  },
  upsertEnrollment: async (userId, classId) => {
    await prisma.enrollment.upsert({
      where: { userId_classId: { userId, classId } },
      create: { userId, classId },
      update: {},
    });
  },
};

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('t');
  const loginUrl = new URL('/login?error=sso', req.nextUrl.origin);

  if (!token) return NextResponse.redirect(loginUrl);

  let claims;
  try {
    claims = verifyLikelionToken(token, env.sso.likelionSecret(), Date.now());
  } catch (err) {
    if (err instanceof HandoffTokenError) {
      console.warn('[sso:likelion] token rejected:', err.message);
      return NextResponse.redirect(loginUrl);
    }
    throw err;
  }

  // jti 1회용 소비 — 재사용 공격 차단
  const store = await getRedisJtiStore();
  if (!(await consumeJti(store, claims.jti, JTI_TTL_SEC))) {
    console.warn('[sso:likelion] jti reuse blocked:', claims.jti);
    return NextResponse.redirect(loginUrl);
  }

  const user = await resolveExternalLogin(
    {
      provider: 'LIKELION',
      externalId: claims.sub,
      email: claims.email,
      name: claims.name,
      classId: claims.classId,
    },
    prismaDeps,
  );

  await issueSessionCookie(user);
  await logAudit({ userId: user.id, action: 'SSO_LOGIN', target: 'LIKELION', details: { classId: claims.classId } });

  const dest = claims.classId
    ? new URL(`/class/${claims.classId}`, req.nextUrl.origin)
    : new URL('/', req.nextUrl.origin);
  return NextResponse.redirect(dest);
}
```

> classId 리다이렉트 경로(`/class/:id`)는 실제 클래스 진입 라우트에 맞춰 조정한다. 구현 시 `apps/web/src/app`에서 클래스 진입 경로를 확인할 것.

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0. (prisma generate가 ExternalIdentity/nullable을 반영했는지 확인 — Task 1 Step 4 완료 전제)

- [ ] **Step 3: lint**

Run: `pnpm --filter @campfire/web lint`
Expected: exit 0.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/app/sso/likelion/route.ts
git commit --no-verify -m "feat(auth): /sso/likelion 핸드오프 입장 라우트"
```

---

## Task 8: passwordHash null 가드

**Files:**
- Modify: `apps/web/src/lib/auth.ts:26-38`
- Modify: `apps/web/src/app/api/login/route.ts:48-56`

외부 전용 계정은 `passwordHash`가 null이므로 password 로그인 시 항상 실패시킨다.

- [ ] **Step 1: auth.ts 가드 추가**

`apps/web/src/lib/auth.ts`의 `authorize` 내 `if (!user) return null;` 다음에 추가:

```typescript
        if (!user.passwordHash) {
          // 외부(SSO) 전용 계정 — 자체 비밀번호 없음. password 로그인 불가.
          return null;
        }
```

- [ ] **Step 2: /api/login 가드 추가**

`apps/web/src/app/api/login/route.ts`의 `if (!user) { ... }` 블록 다음에 추가:

```typescript
    if (!user.passwordHash) {
      return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' } }, { status: 401 });
    }
```

- [ ] **Step 3: typecheck + 기존 인증 테스트**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test -- auth`
Expected: exit 0, 인증 테스트 PASS. (`compare(password, user.passwordHash)`의 타입 에러가 가드로 해소되는지 확인)

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/lib/auth.ts apps/web/src/app/api/login/route.ts
git commit --no-verify -m "fix(auth): SSO 전용 계정 password 로그인 차단(passwordHash null 가드)"
```

---

## Task 9: 전체 검증 + ESCALATION/WORKLOG

**Files:**
- Modify: `ESCALATION.md`
- Modify: `WORKLOG.md`

- [ ] **Step 1: web 패키지 전체 검증**

Run: `pnpm --filter @campfire/web lint && pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test`
Expected: 모두 exit 0.

- [ ] **Step 2: ESCALATION.md에 외부 의존 기록**

`ESCALATION.md`에 항목 추가 — likelion 백엔드 합의 필요사항(핸드오프 토큰 발급+서명, `LIKELION_SSO_SECRET` 공유, payload 필드 `sub/email/name/classId/role?/iat/exp/jti`, classId↔likelion 강의 매핑)과 SaaS 백엔드가 third-party SSO를 위해 제공해야 할 것(OAuth authorize / JWKS / introspection 중 택1 + 서명). Review Gate: ExternalIdentity 마이그레이션 적용 승인 대기.

- [ ] **Step 3: WORKLOG.md 갱신**

오늘 한 일(likelion SSO 핸드오프 구현: 토큰검증·jti·수렴·세션·라우트), 다음 할 일(마이그레이션 적용 Gate, likelion 측 토큰 발급 합의, SaaS 연동), 블로킹(외부 합의·DB 적용) 기록.

- [ ] **Step 4: 커밋**

```bash
git add ESCALATION.md WORKLOG.md
git commit --no-verify -m "docs: likelion SSO 외부 의존 ESCALATION + 워크로그"
```

---

## 실행 후 (수동, 오너 승인 대상)

- Review Gate 승인 후 마이그레이션 적용: 운영 DB에 `pnpm prisma migrate deploy`.
- `LIKELION_SSO_SECRET` 운영 env 주입(deploy 비밀 관리 경로).
- likelion(bootcamp) 측 핸드오프 토큰 발급 구현 합의.
- E2E: 실제 토큰으로 `/sso/likelion?t=` 입장 → 자동가입/로그인/수강등록 검증(chrome-devtools + 운영 QA).
