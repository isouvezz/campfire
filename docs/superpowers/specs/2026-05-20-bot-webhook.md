# 외부 봇 Webhook 시스템 (확장형 다중 봇)

## 배경

수강생이 AI에게 질문 → AI가 DM으로 응답하는 흐름을 캠프파이어 내에 구현. 외부 AI 서비스가 우리 시스템과 연동되어 메시지 송수신해야 함. 향후 여러 종류의 AI 봇(질의응답, TA 봇, 코드 리뷰 봇 등) 확장 예정.

Slack incoming webhook 패턴 참조 — 외부 봇이 우리 API 호출(메시지 send) + 우리가 외부 봇 webhook 호출(메시지 알림).

## 기존 인프라 (활용)

| 구성 | 위치 |
|---|---|
| 봇 user (`globalRole=BOT`) | 기존 enum |
| API key (`User.apiKey` unique) | 기존 |
| outbound 메시지 send | `POST /api/v1/bot/send` (x-api-key + channelId + content) |
| DM 채널 (`Channel.type=DM`) | `dm:{min}:{max}` naming (sorted), `buildDmChannelName` in `apps/web/src/app/api/v1/dm/_lib.ts` |
| ClassBot 1:1 | class당 봇 1개 — deprecated 안 하고 별개로 둠 |
| 일반 채널 메시지 send | `POST /api/v1/channels/[channelId]/messages` (DM 포함, type 무관) |

## 추가 필요

- 봇 메타 + 다중 봇 모델 (`Bot` 신규)
- inbound 알림 — 사용자가 봇이 참여한 DM에 메시지 send 시 외부 webhook POST
- DM 채널 자동 조회/생성 API (외부 봇이 사용자 ID로 채널 ID 획득)
- 어드민 CRUD UI
- rate limiting
- HMAC 서명
- **BOT user 로그인 차단** (auth.ts guard 추가)
- **User.passwordHash nullable화** (봇 user는 password 무관)

## 결정사항 반영 (확정)

| 항목 | 결정 |
|---|---|
| scope | `DM_ONLY` / `CLASS_ALL` / `GLOBAL` 3단계 |
| outbound webhook 재시도 | **3회**, backoff 1s/5s/30s |
| HMAC 서명 | **SHA256, Slack 호환 헤더** `X-Hub-Signature-256: sha256=<hex>` |
| HMAC 서명 대상 | **`JSON.stringify(payload)` UTF-8 byte** — 동일 string을 그대로 body로 전송 (JSON re-stringify 금지) |
| rate limiting | **봇당 분당 60건 send**, **사용자당 분당 30건 inbound** (in-memory token bucket, **단일 web container 가정**) |
| 사용자 약관 | 별도 처리 안 함 (운영자 책임) |
| 봇 삭제 정책 | **hard delete 불가** (Message FK가 RESTRICT). UI에선 `enabled=false` soft disable + apiKey 회수. DB row는 보존 → 메시지 history 유지 |
| 외부 봇 retry idempotency | 외부 봇 책임 (우리는 같은 메시지 중복 송신 시 dedupe 안 함) |

## 데이터 모델

### `Bot` (신규)

```prisma
enum BotScope {
  DM_ONLY     // 본인이 ChannelMember인 DM 채널만
  CLASS_ALL   // Enrollment(bot.userId)로 enrolled된 class의 모든 채널
  GLOBAL      // 모든 채널 (시스템 봇)
}

model Bot {
  id              String   @id @default(uuid())
  userId          String   @unique @map("user_id")
  name            String   @db.VarChar(64)
  description     String?  @db.VarChar(255)
  webhookUrl      String?  @map("webhook_url")
  webhookSecret   String?  @map("webhook_secret")
  scope           BotScope @default(DM_ONLY)
  enabled         Boolean  @default(true)
  rateLimitPerMin Int      @default(60) @map("rate_limit_per_min")
  lastInboundAt   DateTime? @map("last_inbound_at")
  lastOutboundAt  DateTime? @map("last_outbound_at")
  createdAt       DateTime @default(now()) @map("created_at")
  updatedAt       DateTime @updatedAt @map("updated_at")

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@map("bots")
}
```

### `User` 변경

- `User.passwordHash String?` (nullable화) — 봇 user는 password 없음
- `User.bot Bot?` relation 추가

### ClassBot 호환 (회귀 방지)

- 기존 ClassBot User는 `Bot` row가 없음 — `/api/v1/bot/send`의 scope check 시 **Bot row 없으면 GLOBAL fallback** (legacy behavior 유지)
- 어드민 UI는 새 Bot 모델만 표시. ClassBot은 별도 페이지(`/classes/[id]/bot`)에서 그대로 관리

## 보안 변경

### NextAuth (auth.ts)

```ts
// authorize 시작부에 추가
if (user.globalRole === 'BOT') return null;  // 봇은 로그인 불가
if (!user.passwordHash) return null;          // passwordHash null도 가드
```

### apiKey/secret 관리

- 어드민 페이지에서 신규 생성/회수 시 **1회만** 표시 (UI에서 영구 노출 X)
- rotate 시 audit log 남김 (action: `BOT_API_KEY_ROTATED`, `BOT_WEBHOOK_SECRET_ROTATED`)

## API

### 외부 봇 → 우리 (x-api-key 인증)

| Endpoint | 동작 |
|---|---|
| `POST /api/v1/bot/send` (수정) | 메시지 전송. **신규 scope 검증 추가** (DM_ONLY → ChannelMember + type=DM 둘 다, CLASS_ALL → Enrollment(bot.userId, channel.classId), GLOBAL → 무조건). **Bot row 없으면 GLOBAL fallback** (ClassBot 호환). rate-limit 봇당 60/min |
| `POST /api/v1/bot/dm-channels` body `{ userId, classId }` (신규) | userId와의 DM 채널 ID 반환 (없으면 생성, 멱등). `buildDmChannelName(bot.userId, userId)` 사용. **DM_ONLY 봇은 enrollment(bot.userId, classId)도 검증** (봇이 그 class에 enrolled되어 있어야 임의 DM 생성 가능 — 스팸 방지) |

### 우리 → 외부 봇 (outbound webhook)

- **trigger 위치**: `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` POST handler
- **gate 조건**:
  1. `channel.type === 'DM'` (DM 채널만 — 일반 채널은 알림 X)
  2. ChannelMember 중 `globalRole === 'BOT'` 사용자 있음
  3. 발신자 `fromUser.globalRole !== 'BOT'` (BOT→BOT 루프 차단)
  4. `bot.enabled === true && bot.webhookUrl != null`
- **payload (JSON)**:
  ```json
  {
    "event": "message",
    "bot": { "id": "<botId>", "userId": "<botUserId>", "name": "<botName>" },
    "channel": { "id": "<channelId>", "type": "DM", "classId": "<classId>" },
    "user": { "id": "<userId>", "name": "<userName>" },
    "content": "<message>",
    "timestamp": "<ISO 8601>"
  }
  ```
- **HMAC**: `JSON.stringify(payload)` UTF-8 byte를 webhookSecret로 SHA256 HMAC → `X-Hub-Signature-256: sha256=<hex>`. **동일 string을 fetch body로 전송** (re-stringify 금지)
- 재시도 3회 (1s/5s/30s backoff), 4xx 응답은 abort, 5xx/timeout만 retry
- 성공 시 Bot.lastOutboundAt update

### 어드민 (ADMIN 권한)

| Endpoint | 동작 |
|---|---|
| `GET /api/v1/admin/bots` | 목록 (Bot + User 메타 + lastInboundAt/lastOutboundAt) |
| `POST /api/v1/admin/bots` body `{ name, description, scope, webhookUrl }` | 신규 봇 — User(globalRole=BOT, passwordHash=null, apiKey=randomUUID, email=`bot-{name-slug}@bot.local`) + Bot row 동시 생성 (transaction). 응답에 apiKey + webhookSecret(생성 시 randomUUID) **1회만** 포함 |
| `PATCH /api/v1/admin/bots/:id` | name/description/scope/webhookUrl/enabled 수정 |
| `DELETE /api/v1/admin/bots/:id` | **soft delete 아님** — 사용 안 함. 대신 PATCH로 enabled=false 권장. 진짜 삭제는 메시지 history 없을 때만 가능 |
| `POST /api/v1/admin/bots/:id/rotate-api-key` | User.apiKey = randomUUID + 반환 + audit log |
| `POST /api/v1/admin/bots/:id/rotate-webhook-secret` | Bot.webhookSecret = randomUUID + 반환 + audit log |

## 어드민 UI

### `/bots` 페이지
- 목록: name, scope, enabled, webhookUrl 존재 여부, lastInbound/lastOutbound 시각, 액션
- [신규 등록] → modal: name, description, scope select, webhookUrl input → 생성 후 apiKey + secret **1회만** 표시 (복사 버튼)
- [수정] modal: name/description/scope/webhookUrl + enabled toggle
- [apiKey 재발급], [secret 재발급] 버튼 (confirm dialog + 결과 1회 표시)
- **삭제 버튼 비활성** (메시지 history가 있는 봇은 hard delete 불가). 대신 enabled toggle 안내
- 기존 cron-admin 페이지 디자인 패턴 재사용 (DataTable, ConfirmDialog 등)

## 동작 흐름

### 사용자 → 봇 (inbound)

```
[사용자가 봇과의 DM 채널에 메시지 send]
  ↓ POST /api/v1/channels/[channelId]/messages (기존 핸들러)
[Message row 생성]
  ↓ socket emit (기존 채팅 흐름)
[(NEW) channel.type === 'DM' 게이트]
[(NEW) ChannelMember 중 BOT user 찾기]
[(NEW) fromUser !== BOT 확인 → BOT loop 방지]
[(NEW) Bot 메타 조회 (Bot row 없으면 skip — legacy ClassBot 호환)]
[(NEW) bot.enabled + bot.webhookUrl 확인]
  ↓ Yes → deliverBotWebhook (HMAC + 3회 재시도, fire-and-forget)
[외부 봇이 payload 수신 + HMAC 검증]
```

### 봇 → 사용자 (outbound)

```
[외부 봇이 응답 생성]
  ↓ POST /api/v1/bot/dm-channels { userId, classId } x-api-key
  ↓ scope/enrollment 검증 → channelId 반환 (idempotent)
  ↓ POST /api/v1/bot/send { channelId, content } x-api-key
  ↓ rate-limit + scope 검증
[Message row 생성 → socket emit → 사용자 client 수신]
```

## 운영성

- **메트릭**: `lastInboundAt`/`lastOutboundAt`는 Bot row에 update (UI 표시용)
- **audit log**: 봇 생성/삭제/rotate 모두 기록
- **webhook 실패 모니터링**: 1차 구현은 console.warn만. **next-up 별도 작업**: Grafana 메트릭 + 실패율 5% 초과 시 Slack alert
- **봇 메시지 audit**: send/receive 자체는 일반 Message row로 audit. 봇 분류는 user.globalRole로 사후 필터링

## 위험 (재정리)

- 외부 webhook timeout — 봇 응답 지연 → 사용자 체감 장애. 모니터링 별도 작업 명시
- HMAC secret 노출 시 외부에서 가짜 webhook 가능 — rotate 메커니즘 필수 (구현 포함)
- Bot User row가 user 목록·검색에 노출 — 멤버 패널 등에서 BOT 사용자 표시 정책은 별도 (이번 작업에선 시각 표시 변경 안 함)
- ClassBot과 새 Bot 동시 존재 → 같은 class에 봇 N+1 가능. 운영자가 UI에서 명시적 관리
- rate-limit in-memory → multi-process 시 정합성 깨짐. 단일 web container 운영 가정 명시
- `dm-channels` 봇 spam 위험 — DM_ONLY 봇은 enrollment(bot.userId, classId) 검증 필요. 봇 user를 어느 class에 enroll할지는 어드민 추가 작업 (Phase 2 별도)

## 작업 phase (plan은 별도)

| Phase | 내용 | 시간 |
|---|---|---|
| 0 | User.passwordHash nullable migration + auth.ts BOT guard | 1h |
| 1 | Prisma `Bot` model + migration + ClassBot 호환 fallback | 1-2h |
| 2 | `POST /api/v1/bot/dm-channels` (scope+enrollment 검증) | 2-3h |
| 3 | inbound webhook delivery (channel.type=DM 게이트 + HMAC + retry) | 3-4h |
| 4 | `/api/v1/bot/send` scope 검증 + Bot row 없으면 GLOBAL fallback | 1-2h |
| 5 | rate limiting (token bucket helper) | 2-3h |
| 6 | 어드민 CRUD API (5개 endpoint + audit log) | 3-4h |
| 7 | 어드민 UI (`/bots` 페이지, cron-jobs UI 패턴 재사용) | 4-6h |
| 8 | 테스트 + 배포 검증 (webhook.site 등으로 외부 webhook 테스트) | 2-3h |
| **합** | | **~19-28h ≈ 3-3.5일** |

## 다음 액션 (이번 작업 이후 별도 phase)

1. **Bot Enrollment 어드민 UI** — 봇을 특정 class에 enroll하는 UI (CLASS_ALL/DM_ONLY scope 정확성 위해)
2. **webhook 실패 모니터링** — Grafana metric + Slack alert
3. **봇 사용자 멤버 패널 표시 정책** — 일반 사용자와 구별
