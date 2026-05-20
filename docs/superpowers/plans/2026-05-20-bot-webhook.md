# Bot Webhook Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 외부 AI 봇이 캠프파이어 사용자와 DM으로 대화할 수 있도록 다중 봇 + outbound webhook + DM 채널 자동화 시스템 구축.

**Architecture:** Prisma `Bot` model (다중 봇) + outbound webhook 비동기 delivery (HMAC + retry) + DM 채널 자동 조회/생성 + 어드민 CRUD UI.

**Spec:** [docs/superpowers/specs/2026-05-20-bot-webhook.md](../specs/2026-05-20-bot-webhook.md)

---

### Task 1: Prisma `Bot` model + migration

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<ts>_add_bots/migration.sql`

- [ ] **Step 1.1**: schema.prisma에 `BotScope` enum + `Bot` model 추가 (spec 참조). User에 `bot Bot?` relation 추가.
- [ ] **Step 1.2**: `pnpm prisma migrate dev --name add_bots --create-only`
- [ ] **Step 1.3**: migration.sql 검토 (CREATE ENUM + CREATE TABLE + FK)
- [ ] **Step 1.4**: `pnpm prisma generate` + 두 패키지 typecheck 통과
- [ ] **Step 1.5**: commit `feat(bot): add Bot model with scope/webhook fields`

### Task 2: DM 채널 조회/생성 API

**Files:**
- Create: `apps/web/src/app/api/v1/bot/dm-channels/route.ts`

- [ ] **Step 2.1**: x-api-key 인증 + Bot 조회 + scope 검증 (DM_ONLY/CLASS_ALL/GLOBAL 무관 모두 DM 가능)
- [ ] **Step 2.2**: body `{ userId, classId }` 검증 — enrollment(userId, classId) 확인
- [ ] **Step 2.3**: `apps/web/src/app/api/v1/dm/_lib.ts`의 `buildDmChannelName` 사용. 봇 user 자기 자신을 한쪽으로.
- [ ] **Step 2.4**: 채널 존재 시 그대로 반환, 없으면 Channel(type=DM) + ChannelMember 2개(봇+사용자) create
- [ ] **Step 2.5**: 응답 `{ data: { channelId } }`
- [ ] **Step 2.6**: vitest cover (unknown user, no enrollment, success, idempotent)
- [ ] **Step 2.7**: commit `feat(bot): dm-channels query/create endpoint`

### Task 3: Inbound webhook delivery

봇이 참여한 채널에 메시지 도착 시 외부 webhook으로 전달.

**Files:**
- Create: `apps/web/src/lib/bot-webhook-delivery.ts`
- Modify: 채팅 메시지 send 라우트 (필요 위치 찾기)

- [ ] **Step 3.1**: `deliverBotWebhook(message, channel, fromUser, bot)` 함수 — HMAC SHA256 + fetch + 재시도(1s/5s/30s)
- [ ] **Step 3.2**: timeout 5s, 5xx/network error는 retry, 4xx는 즉시 abort
- [ ] **Step 3.3**: 메시지 send 시점(POST /api/v1/dm/channels/[id]/messages 또는 동등 위치)에서 채널 멤버 중 globalRole=BOT 유저 찾아 비동기 호출 (fire-and-forget)
- [ ] **Step 3.4**: bot.enabled=false면 skip. webhookUrl null이면 skip.
- [ ] **Step 3.5**: 본인이 보낸 메시지(봇이 본인 메시지)도 trigger되면 무한 loop 위험 → fromUser.globalRole === 'BOT'이면 skip
- [ ] **Step 3.6**: console.warn으로 실패 로그 남김 (운영 grafana에서 grep)
- [ ] **Step 3.7**: vitest cover (HMAC 일치, retry, timeout, BOT loop skip)
- [ ] **Step 3.8**: commit `feat(bot): outbound webhook delivery with HMAC + retry`

### Task 4: scope 검증

**Files:**
- Modify: `apps/web/src/app/api/v1/bot/send/route.ts`

- [ ] **Step 4.1**: bot.scope에 따라 채널 접근 가능 여부 확인
  - DM_ONLY: ChannelMember에 봇 row 존재 + Channel.type=DM
  - CLASS_ALL: Enrollment(bot.userId, channel.classId) 존재
  - GLOBAL: 무조건 OK
- [ ] **Step 4.2**: 위반 시 403 FORBIDDEN
- [ ] **Step 4.3**: vitest cover (scope별 3가지 케이스)
- [ ] **Step 4.4**: commit `feat(bot): scope validation in /bot/send`

### Task 5: Rate limiting

**Files:**
- Create: `apps/web/src/lib/rate-limit.ts`

- [ ] **Step 5.1**: in-memory token bucket helper — `consume(key, capacity, refillPerMin)` → boolean
  - Map<key, { tokens, lastRefill }>
  - 60s마다 capacity만큼 refill
- [ ] **Step 5.2**: `/api/v1/bot/send`에 적용 — key=`bot:${botId}`, capacity=`bot.rateLimitPerMin`
- [ ] **Step 5.3**: 사용자별 inbound rate limit — key=`user:${userId}`, capacity=30 (메시지 send 시점에 check)
- [ ] **Step 5.4**: 위반 시 429 응답 + retry-after 헤더
- [ ] **Step 5.5**: vitest cover (consume, refill, multi-key)
- [ ] **Step 5.6**: commit `feat(bot): rate limiting (bot send + user inbound)`

### Task 6: 어드민 CRUD API

**Files:**
- Create: `apps/web/src/app/api/v1/admin/bots/route.ts` (GET list, POST create)
- Create: `apps/web/src/app/api/v1/admin/bots/[id]/route.ts` (PATCH, DELETE)
- Create: `apps/web/src/app/api/v1/admin/bots/[id]/rotate-api-key/route.ts` (POST)
- Create: `apps/web/src/app/api/v1/admin/bots/[id]/rotate-webhook-secret/route.ts` (POST)

- [ ] **Step 6.1**: ADMIN role 검증 helper 재사용
- [ ] **Step 6.2**: POST /admin/bots — Prisma transaction으로 User(BOT, apiKey=randomUUID, email/name 자동 생성) + Bot 동시 생성. 응답에 apiKey + webhookSecret(생성 시 randomUUID) **1회만** 포함
- [ ] **Step 6.3**: PATCH — name/description/scope/webhookUrl/enabled 수정 (apiKey/secret은 별도 endpoint)
- [ ] **Step 6.4**: DELETE — User CASCADE로 메시지 history도 같이 삭제 (또는 soft delete? spec에선 hard로 두되 운영자 confirm으로 충분)
- [ ] **Step 6.5**: rotate-api-key — User.apiKey = randomUUID + 반환
- [ ] **Step 6.6**: rotate-webhook-secret — Bot.webhookSecret = randomUUID + 반환
- [ ] **Step 6.7**: vitest cover (auth fail, lifecycle, rotate)
- [ ] **Step 6.8**: commit `feat(admin): bots CRUD + rotate endpoints`

### Task 7: 어드민 UI

**Files:**
- Create: `apps/admin/src/app/bots/page.tsx`
- Modify: `apps/admin/src/components/AdminSidebar.tsx` (Bot 항목 추가, icon=Bot from lucide-react)

- [ ] **Step 7.1**: AdminSidebar에 'Bot 관리' 추가
- [ ] **Step 7.2**: 목록 페이지 — DataTable (name, scope, enabled, webhookUrl 존재 여부, 액션)
- [ ] **Step 7.3**: 신규 등록 modal — name, description, scope select, webhookUrl input → 생성 후 apiKey + secret 표시 (복사 버튼)
- [ ] **Step 7.4**: 수정 modal — 동일 필드 + enabled toggle
- [ ] **Step 7.5**: rotate-api-key, rotate-secret 버튼 (confirm dialog + 결과 1회 표시)
- [ ] **Step 7.6**: 삭제 버튼 (confirm dialog)
- [ ] **Step 7.7**: `pnpm --filter @campfire/admin typecheck && build` 통과
- [ ] **Step 7.8**: commit `feat(admin): bots management UI`

### Task 8: 테스트 + 배포

- [ ] **Step 8.1**: dev 환경에서 수동 검증
  - 어드민에서 봇 생성 → apiKey/secret 발급
  - `curl POST /api/v1/bot/dm-channels` → channelId 획득
  - `curl POST /api/v1/bot/send` → DM 메시지 send → 사용자 client 수신 확인
  - 사용자가 DM 답장 → 외부 webhookUrl(테스트용 webhook.site)로 POST 도착 + HMAC 검증
  - scope/rate limit 위반 케이스 확인
- [ ] **Step 8.2**: 운영 배포 (`./infra/deploy.sh`)
- [ ] **Step 8.3**: 운영 검증 (admin에서 봇 등록 + 외부 봇 연결 1개 테스트)

---

## 의존성

- Task 1 → 다른 모든 Task 선행
- Task 2, 3, 4, 5는 Task 1 후 병렬 가능
- Task 6, 7은 Task 2-5 완료 후
- Task 8은 모두 완료 후

## 위험

- Task 3의 메시지 send 라우트 위치 — 정확한 location 찾기. 채팅 라우트 다양 (DM, 채널, 그룹 등). 우선 DM 라우트에만 적용 후 확장.
- Task 6의 봇 User 자동 생성 — User 모델의 필수 필드 (email, name, passwordHash) 처리. dummy 값 또는 nullable로?
- HMAC 서명 검증은 외부 봇 책임이라 우리는 발신만. 우리가 검증하는 inbound 케이스 없음.
