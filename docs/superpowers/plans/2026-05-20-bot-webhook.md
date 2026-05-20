# Bot Webhook Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 외부 AI 봇이 캠프파이어 사용자와 DM으로 대화할 수 있도록 다중 봇 + outbound webhook + DM 채널 자동화 시스템 구축.

**Architecture:** Prisma `Bot` model (다중 봇) + outbound webhook 비동기 delivery (HMAC + retry) + DM 채널 자동 조회/생성 + 어드민 CRUD UI. ClassBot 호환 fallback 유지.

**Spec:** [docs/superpowers/specs/2026-05-20-bot-webhook.md](../specs/2026-05-20-bot-webhook.md)

---

### Task 0: User.passwordHash nullable + NextAuth BOT guard (PREREQUISITE)

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<ts>_password_hash_nullable/migration.sql`
- Modify: `apps/web/src/lib/auth.ts`

- [ ] **Step 0.1**: `User.passwordHash String?` (nullable)
- [ ] **Step 0.2**: `pnpm prisma migrate dev --name password_hash_nullable --create-only` — ALTER COLUMN passwordHash DROP NOT NULL
- [ ] **Step 0.3**: `auth.ts` authorize 시작부에 가드 추가:
  ```ts
  if (user.globalRole === 'BOT') return null;
  if (!user.passwordHash) return null;
  ```
- [ ] **Step 0.4**: `pnpm --filter @campfire/web typecheck && test` 통과
- [ ] **Step 0.5**: commit `feat(auth): nullable passwordHash + block BOT login`

### Task 1: Prisma `Bot` model + ClassBot 호환 fallback

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<ts>_add_bots/migration.sql`

- [ ] **Step 1.1**: `BotScope` enum + `Bot` model 추가 (spec 데이터 모델 참조, lastInboundAt/lastOutboundAt 포함)
- [ ] **Step 1.2**: User에 `bot Bot?` relation 추가
- [ ] **Step 1.3**: `pnpm prisma migrate dev --name add_bots --create-only`
- [ ] **Step 1.4**: migration.sql 검토
- [ ] **Step 1.5**: `pnpm prisma generate` + 두 패키지 typecheck
- [ ] **Step 1.6**: commit `feat(bot): add Bot model with scope/webhook fields`

### Task 2: scope policy helper

다음 Task들에서 일관 적용 위해 먼저 helper 추출 (NIT N4 반영).

**Files:**
- Create: `apps/web/src/lib/bot-scope.ts`
- Create: `apps/web/src/lib/__tests__/bot-scope.test.ts`

- [ ] **Step 2.1**: helper signature
  ```ts
  // 봇이 채널에 대해 허용 여부.
  // Bot row 없으면 (ClassBot legacy) GLOBAL fallback → 항상 true.
  export async function canBotAccessChannel(
    botUserId: string,
    channelId: string,
  ): Promise<boolean>
  ```
- [ ] **Step 2.2**: 내부 로직:
  - Prisma `bot` 조회 (`{ where: { userId: botUserId } }`)
  - Bot row 없으면 `return true` (legacy)
  - scope=GLOBAL → true
  - 채널 조회 (type, classId)
  - scope=CLASS_ALL → Enrollment(botUserId, channel.classId) 존재 확인
  - scope=DM_ONLY → channel.type=DM + ChannelMember(channelId, botUserId) 둘 다
- [ ] **Step 2.3**: vitest cover (4 scope × 정/오 케이스 + legacy)
- [ ] **Step 2.4**: commit `feat(bot): scope policy helper (canBotAccessChannel)`

### Task 3: DM 채널 조회/생성 API

**Files:**
- Create: `apps/web/src/app/api/v1/bot/dm-channels/route.ts`

- [ ] **Step 3.1**: x-api-key 인증 + bot user (`globalRole=BOT`) 조회
- [ ] **Step 3.2**: body 검증 `{ userId, classId }`
- [ ] **Step 3.3**: Bot row 조회 — 있고 scope=DM_ONLY면 **enrollment(bot.userId, classId)** 확인. CLASS_ALL/GLOBAL/legacy면 skip
- [ ] **Step 3.4**: enrollment(userId, classId) — 사용자 측 검증 (없으면 403)
- [ ] **Step 3.5**: `buildDmChannelName(bot.userId, userId)`로 채널명 생성 — **`apps/web/src/app/api/v1/dm/_lib.ts`의 helper 그대로 사용** (`dm:{min}:{max}`)
- [ ] **Step 3.6**: 채널 존재 시 그대로 반환, 없으면 기존 `dm/route.ts` POST handler 흐름 참조하여 Channel(type=DM, classId) + ChannelMember 2개(봇+사용자) create
- [ ] **Step 3.7**: 응답 `{ data: { channelId } }`
- [ ] **Step 3.8**: vitest cover — unknown user, no enrollment, scope/enrollment 차단, success, idempotent (같은 호출 2번)
- [ ] **Step 3.9**: commit `feat(bot): dm-channels query/create with scope validation`

### Task 4: scope 검증 `/api/v1/bot/send`

**Files:**
- Modify: `apps/web/src/app/api/v1/bot/send/route.ts`

- [ ] **Step 4.1**: 기존 channel 존재 검증 다음에 `canBotAccessChannel(bot.id, body.channelId)` 호출 → false면 403 FORBIDDEN
- [ ] **Step 4.2**: vitest cover — DM_ONLY 봇이 DM 외 채널 시도, CLASS_ALL 봇이 미enrolled class 시도, GLOBAL 봇 무조건 OK, legacy(Bot row 없음) 무조건 OK
- [ ] **Step 4.3**: commit `feat(bot): scope validation in /bot/send`

### Task 5: Inbound webhook delivery

봇이 참여한 DM 채널에 메시지 도착 시 외부 webhook으로 전달.

**Files:**
- Create: `apps/web/src/lib/bot-webhook-delivery.ts`
- Create: `apps/web/src/lib/__tests__/bot-webhook-delivery.test.ts`
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` (POST handler)

- [ ] **Step 5.1**: `deliverBotWebhook(args)` 함수:
  - HMAC: `JSON.stringify(payload)` UTF-8 byte → SHA256 → hex
  - 헤더: `X-Hub-Signature-256: sha256=<hex>`, `Content-Type: application/json`
  - body는 **위에서 만든 동일 string** (re-stringify 금지)
  - timeout 5s, fetch
  - 재시도 3회 (1s/5s/30s backoff), 4xx 즉시 abort, 5xx/network/timeout만 retry
  - 성공 시 Bot.lastOutboundAt update (실패는 update 안 함)
- [ ] **Step 5.2**: 메시지 send route POST handler에 hook 추가:
  - **gate 1**: `channel.type === 'DM'` 아니면 skip
  - **gate 2**: sender user의 globalRole이 BOT이면 skip (loop 방지)
  - ChannelMember 중 globalRole=BOT user 조회 (`{ user: { globalRole: 'BOT' } }`)
  - 각 BOT member에 대해:
    - Bot row 조회. 없으면 skip (legacy ClassBot은 webhook 없음)
    - bot.enabled=false면 skip
    - bot.webhookUrl 없으면 skip
    - 모두 통과 → `deliverBotWebhook` 비동기 호출 (fire-and-forget)
    - Bot.lastInboundAt update
- [ ] **Step 5.3**: vitest cover:
  - HMAC 일치 검증 (Node crypto로 외부 재현)
  - retry 시나리오 (5xx→재시도→성공)
  - 4xx abort
  - DM 아닌 채널 skip
  - BOT 발신 skip
  - Bot row 없는 legacy 봇 skip
- [ ] **Step 5.4**: commit `feat(bot): outbound webhook delivery with HMAC + retry`

### Task 6: Rate limiting

**Files:**
- Create: `apps/web/src/lib/rate-limit.ts`
- Create: `apps/web/src/lib/__tests__/rate-limit.test.ts`

- [ ] **Step 6.1**: token bucket helper — `tryConsume(key, capacity, refillPerMin)` → `{ allowed: boolean, retryAfter?: number }`
  - Map<key, { tokens, lastRefill }>
  - 60s마다 capacity만큼 refill
  - 단일 process 가정 명시 주석
- [ ] **Step 6.2**: `/api/v1/bot/send`에 적용 — key=`bot-send:${bot.id}`, capacity=`bot.rateLimitPerMin`
- [ ] **Step 6.3**: 사용자별 inbound rate limit — channels POST에서 globalRole 사용자만 카운트. key=`user-inbound:${userId}`, capacity=30
- [ ] **Step 6.4**: 위반 시 429 + `Retry-After: <초>` 헤더
- [ ] **Step 6.5**: vitest cover (consume, refill, multi-key, 429 응답)
- [ ] **Step 6.6**: commit `feat(bot): rate limiting (bot send + user inbound)`

### Task 7: 어드민 CRUD API

**Files:**
- Create: `apps/web/src/app/api/v1/admin/bots/route.ts` (GET list, POST create)
- Create: `apps/web/src/app/api/v1/admin/bots/[id]/route.ts` (PATCH)
- Create: `apps/web/src/app/api/v1/admin/bots/[id]/rotate-api-key/route.ts` (POST)
- Create: `apps/web/src/app/api/v1/admin/bots/[id]/rotate-webhook-secret/route.ts` (POST)

- [ ] **Step 7.1**: ADMIN role 검증 helper 재사용
- [ ] **Step 7.2**: GET — Prisma findMany + user 메타 + lastInbound/lastOutbound
- [ ] **Step 7.3**: POST — Prisma `$transaction`:
  - User create: globalRole=BOT, passwordHash=null, apiKey=randomUUID, email=`bot-${slugify(name)}-${randomShort}@bot.local`, name=name
  - Bot create: userId, name, description, webhookUrl, scope, webhookSecret=randomUUID
  - 응답에 apiKey + webhookSecret 포함 (1회만)
  - audit: BOT_CREATED
- [ ] **Step 7.4**: PATCH — name/description/scope/webhookUrl/enabled 수정. apiKey/secret 변경 X
- [ ] **Step 7.5**: rotate-api-key — User.apiKey = randomUUID + 반환. audit: BOT_API_KEY_ROTATED
- [ ] **Step 7.6**: rotate-webhook-secret — Bot.webhookSecret = randomUUID + 반환. audit: BOT_WEBHOOK_SECRET_ROTATED
- [ ] **Step 7.7**: DELETE는 **별도 구현 안 함** (메시지 history FK RESTRICT 때문). PATCH enabled=false로 대체
- [ ] **Step 7.8**: vitest cover (auth fail, create, rotate, audit)
- [ ] **Step 7.9**: commit `feat(admin): bots CRUD + rotate endpoints with audit log`

### Task 8: 어드민 UI

**Files:**
- Create: `apps/admin/src/app/bots/page.tsx`
- Modify: `apps/admin/src/components/AdminSidebar.tsx`

- [ ] **Step 8.1**: AdminSidebar에 'Bot 관리' 항목 추가 (icon=Bot)
- [ ] **Step 8.2**: 목록 페이지 — cron-jobs 페이지 디자인 재사용 (DataTable + ConfirmDialog). 컬럼: name, scope, enabled toggle, webhookUrl Y/N, lastInbound/Outbound, 액션
- [ ] **Step 8.3**: 신규 등록 modal — name/description/scope/webhookUrl 입력 → 생성 후 apiKey + secret **1회만** 표시 (복사 버튼)
- [ ] **Step 8.4**: 수정 modal — 동일 필드
- [ ] **Step 8.5**: rotate-api-key, rotate-secret 버튼 (confirm dialog + 결과 1회 표시)
- [ ] **Step 8.6**: 삭제 버튼 비활성 안내 — "비활성화하려면 enabled toggle을 사용하세요" 툴팁
- [ ] **Step 8.7**: `pnpm --filter @campfire/admin typecheck && build` 통과
- [ ] **Step 8.8**: commit `feat(admin): bots management UI`

### Task 9: 테스트 + 배포

- [ ] **Step 9.1**: dev 환경에서 수동 검증
  - 어드민에서 봇 생성 → apiKey/secret 발급
  - `curl POST /api/v1/bot/dm-channels` → channelId (scope=DM_ONLY 봇은 enrollment 없는 class 시도 → 403 확인)
  - `curl POST /api/v1/bot/send` → DM 메시지 send → 사용자 client 수신
  - 사용자가 DM 답장 → 외부 webhookUrl(webhook.site)로 POST 도착 + HMAC 검증
  - rate limit 위반 → 429 + Retry-After
  - 봇 NextAuth 로그인 시도 → 차단 확인
  - Bot 비활성화 후 send → 응답 다음 cycle skip 확인
- [ ] **Step 9.2**: 운영 배포 (deploy.sh)
- [ ] **Step 9.3**: 운영 검증 — admin에서 봇 1개 생성 + 외부 봇 연결 1개 테스트

---

## 의존성

- Task 0 → Task 1 (passwordHash nullable 후 Bot 모델 추가)
- Task 1 → Task 2-7
- Task 2 → Task 3, 4 (scope helper 먼저)
- Task 5/6는 Task 1-4 후 병렬 가능
- Task 7 → Task 8 (API 후 UI)
- Task 9 마지막

## 위험

- Task 0 — passwordHash nullable 변경이 기존 데이터에 영향. 모든 row passwordHash 값 있으므로 ALTER COLUMN DROP NOT NULL은 안전 (NULL 허용만 추가)
- Task 5 — 채널 메시지 POST에 hook 박힐 때 응답 지연 우려. fire-and-forget 비동기 호출로 응답에 영향 없게
- Task 7 — bot User의 email 자동 생성 `bot-{slug}-{random}@bot.local`은 unique 제약 충돌 risk → randomUUID로 충분히 unique. slugify는 한글 처리 주의
- HMAC 서명 string 정합성 — fetch body와 서명 input이 같은 string이어야 함. JSON re-stringify 금지 (테스트에서 확인 필수)
- Bot 어드민 UI의 secret 표시 — DOM clipboard API + state 1회 표시 후 즉시 mask. 의도치 않은 reveal 방지
