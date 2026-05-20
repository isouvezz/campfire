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
| DM 채널 (`Channel.type=DM`) | `dm:{userIdA}_{userIdB}` naming (`apps/web/src/app/api/v1/dm/_lib.ts`) |
| ClassBot 1:1 | class당 봇 1개 — deprecated 안 하고 별개로 둠 |

## 추가 필요

- 봇 메타 + 다중 봇 모델 (`Bot` 신규)
- inbound 알림 — 사용자가 봇 DM 보낼 때 외부 webhook POST
- DM 채널 자동 조회/생성 API (외부 봇이 사용자 ID로 채널 ID 획득)
- 어드민 CRUD UI
- rate limiting
- HMAC 서명

## 결정사항 반영 (확정)

| 항목 | 결정 |
|---|---|
| scope | `DM_ONLY` / `CLASS_ALL` / `GLOBAL` 3단계 |
| outbound webhook 재시도 | **3회**, backoff 1s/5s/30s |
| HMAC 서명 | **SHA256, Slack 호환 헤더** `X-Hub-Signature-256: sha256=<hex>` |
| rate limiting | **봇당 분당 60건 send**, **사용자당 분당 30건 inbound** (in-memory token bucket) |
| 사용자 약관 | 별도 처리 안 함 (운영자 책임) |

## 데이터 모델

```prisma
enum BotScope {
  DM_ONLY     // 본인이 참여한 DM 채널만 (recommend default)
  CLASS_ALL   // 해당 봇이 enrolled된 class의 모든 채널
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
  createdAt       DateTime @default(now()) @map("created_at")
  updatedAt       DateTime @updatedAt @map("updated_at")

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@map("bots")
}
```

- User.captures와 마찬가지로 User에 `bot Bot?` relation 추가
- 봇 생성 시 User(globalRole=BOT) + Bot row 동시 생성 (Prisma transaction)
- apiKey는 User.apiKey 그대로 사용 (회수 시 randomUUID 재발급)

## API

### 외부 봇 → 우리 (x-api-key 인증)

| Endpoint | 동작 |
|---|---|
| `POST /api/v1/bot/send` (기존) | 채널에 메시지 전송. scope 검증 추가 |
| `POST /api/v1/bot/dm-channels` body `{ userId, classId }` | userId와의 DM 채널 ID 반환 (없으면 생성, 멱등) |

### 우리 → 외부 봇 (outbound webhook)

- trigger: 사용자가 봇이 참여한 DM 채널에 메시지 send
- payload: `{ event: 'message', bot: { id, name }, channel: { id, type }, user: { id, name }, content, timestamp, classId }`
- HMAC: `X-Hub-Signature-256: sha256=<hex>` (body를 webhookSecret로 HMAC)
- 재시도 3회 (1s/5s/30s backoff), 4xx 응답은 재시도 안 함
- 5xx/timeout만 재시도. 최종 실패 시 로그만

### 어드민 (ADMIN 권한)

| Endpoint | 동작 |
|---|---|
| `GET /api/v1/admin/bots` | 목록 |
| `POST /api/v1/admin/bots` body `{ name, description, scope, webhookUrl }` | 신규 봇 + User(BOT) 생성, apiKey 반환 |
| `PATCH /api/v1/admin/bots/:id` | name/description/scope/webhookUrl/enabled 수정 |
| `DELETE /api/v1/admin/bots/:id` | 봇 삭제 (User CASCADE → 메시지 history 보존하려면 soft delete 검토) |
| `POST /api/v1/admin/bots/:id/rotate-api-key` | apiKey 재발급 + 반환 (1회만 표시) |
| `POST /api/v1/admin/bots/:id/rotate-webhook-secret` | secret 재발급 + 반환 |

## 어드민 UI

### `/bots` 페이지
- 목록: name, scope, enabled, webhookUrl 존재 여부, 마지막 인바운드/아웃바운드 시각 (선택)
- [신규 등록] → modal: name, description, scope, webhookUrl 입력 → 생성 후 apiKey + secret **1회만 표시** (이후 노출 X)
- [수정] modal: 동일 필드 + enabled toggle
- [apiKey 재발급], [secret 재발급] 버튼 (confirm dialog)
- [삭제] 버튼 (confirm dialog)

## 동작 흐름

### 사용자 → 봇 (inbound)

```
[사용자 DM 메시지 send]
  ↓ POST /api/v1/dm/.../messages (기존)
[Message row 생성]
  ↓ socket emit (기존 채팅 흐름)
[(NEW) 채널 멤버 중 Bot 있는지 확인]
  ↓ Yes → bot.webhookUrl 호출 (HMAC 서명) — 비동기 (메시지 응답 지연 X)
[외부 봇 서버가 payload 받음]
```

### 봇 → 사용자 (outbound)

```
[외부 봇이 응답 생성]
  ↓ POST /api/v1/bot/dm-channels { userId, classId } → channelId 획득
  ↓ POST /api/v1/bot/send { channelId, content } x-api-key
[Message row 생성 → socket emit → 사용자 client 수신]
```

## 보안

- **scope 검증**: send/inbound 모두 scope 체크
  - DM_ONLY: 봇이 ChannelMember인 DM 채널만
  - CLASS_ALL: ChannelMember가 아니어도 enrolled class의 채널 (Enrollment 통해)
  - GLOBAL: 모든 채널 (시스템 관리용)
- **rate limiting**: in-memory token bucket per botId + per userId
- **HMAC 서명**: webhookSecret를 봇 등록 시 발급, 외부 봇이 검증
- **apiKey 노출 방지**: 신규 생성/회수 시 1회만 표시
- **DM 채널 검증**: `POST /api/v1/bot/dm-channels`에서 봇 ↔ userId의 정합성 확인

## 작업 phase (plan은 별도)

| Phase | 내용 | 시간 |
|---|---|---|
| 1 | Prisma `Bot` model + migration | 1-2h |
| 2 | `POST /api/v1/bot/dm-channels` — DM 채널 조회/생성 | 2-3h |
| 3 | inbound webhook delivery (메시지 → 외부 봇) | 3-4h |
| 4 | scope 검증을 `/api/v1/bot/send`에 추가 | 1-2h |
| 5 | rate limiting (token bucket helper + 적용) | 2-3h |
| 6 | 어드민 CRUD API (5개 endpoint) | 3-4h |
| 7 | 어드민 UI (`/bots` 페이지 + modal) | 4-6h |
| 8 | 테스트 + 배포 검증 | 2-3h |
| **합** | | **~18-27h ≈ 2.5-3.5일** |

## 위험

- 외부 webhook URL이 felmar timeout — 메시지 발신은 정상 응답하되 webhook 실패는 로그만 → 사용자가 봇 응답 못 받는 시나리오 가능. 모니터링/알림 필요 시 별도 phase (예: webhook 실패율 메트릭)
- HMAC secret 외부 봇과 운영자 외 노출 시 외부에서 가짜 webhook 가능. secret 회수 메커니즘 필수 (구현 포함)
- Bot의 User row가 모든 사용자 list에 노출됨 — 채팅 멤버 목록에서 봇 표시 정책 결정 필요 (별도 표시 vs 일반 사용자처럼)
- ClassBot이 1:1 제약이라 같은 class에 새 Bot 여러 개 등록 가능 — UI에서 명시
