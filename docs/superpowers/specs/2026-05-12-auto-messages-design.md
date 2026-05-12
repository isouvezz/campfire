# 자동 메시지 (Auto Messages) 디자인

> 클래스 설정 모달에 자동 메시지 탭 추가. 클래스마다 봇 사용자 1명을 lazy 생성하고, 매니저가 채널·반복 스케줄·메시지 본문(TipTap)을 지정해 자동 발송한다.

**작성일:** 2026-05-12
**작성자:** Claude (재헌과의 brainstorming session 기반)
**상태:** spec 작성 완료, 사용자 리뷰 대기

---

## 1. 배경 & 목적

### 현재 상황
- 기존 봇 인프라 존재: `User.globalRole = 'BOT'` enum + `POST /api/v1/bot/send` (apiKey 인증) — 시스템 봇 1개 (`bot-notification@campfire.internal`)만 사용 중
- 스케줄러 인프라 없음 (`cron`·`scheduler` 검색 0건)
- 매니저·강사가 "매일 09시 출석 알림" 등을 자동 발송할 수단 없음 — 매번 수동으로 메시지 보내야 함

### 목적
1. **반복 자동 메시지** — 매일/주별 시간대에 지정 채널로 자동 발송
2. **클래스별 봇** — 클래스 정체성을 반영하는 봇 (이름·아바타 매니저가 자유 설정)
3. **친화적인 스케줄 UI** — cron 식 노출 없이 preset (매일/특정 요일 + 시간) 만으로 설정
4. **기존 봇 메시지 흐름 그대로** — DB insert + socket emit + isBot 표시 등 자동 메시지도 일반 봇 메시지와 동일 경로

---

## 2. 결정 사항 (brainstorm 합의)

| # | 결정 항목 | 결정 |
|---|---|---|
| 1 | 봇 구조 | **B. 클래스마다 봇 user row 1개 (lazy 생성)** — 기존 메시지 렌더(isBot+name) 흐름 그대로 활용 |
| 2 | 자동 메시지 패턴 | **A. 반복만 (recurring)** — 일회성은 Phase 2 |
| 3 | 스케줄 입력 UX | **A. preset UI만** — 매일/특정 요일 + 시간 picker. cron 노출 안 함 |
| 4 | 시간대 | **KST 고정** |
| 5 | TipTap 스코프 | **A. 텍스트 서식만** (StarterKit + 멘션). 이미지 미포함 |
| 6 | 스케줄러 런타임 | **A. api 컨테이너 내 node-cron** (단일 인스턴스, in-process) |
| 7 | 봇 생성 시점 | **A. Lazy** — 자동 메시지 첫 활성화 또는 봇 프로필 첫 저장 시 |
| 8 | 클래스당 자동메시지 개수 | **B. 최대 10개** (10개 초과 추가 거부) |
| 9 | UI 위치 | **A. 클래스 설정 모달 새 탭 "자동 메시지"** — 6탭 → 7탭 |
| 10 | 봇 프로필 변경 위치 | **A. 자동 메시지 탭 상단 카드** — 같은 화면 |

---

## 3. 아키텍처 개요

```
┌─ ClassSettingsModal (기존 6탭) + 신규 "자동 메시지" 탭 → 7탭
│
└─ [자동 메시지 탭]
   ├── 봇 프로필 카드
   │   ├ 이름 input (기본: "{className} 봇")
   │   └ 아바타 업로드 (옵션)
   │
   └── 자동 메시지 목록 (최대 10개)
       ├ 활성/비활성 토글
       ├ 채널 선택 (드롭다운, TEXT/ANNOUNCEMENT만 + 비공개 채널 제외)
       ├ 빈도: 매일 / 특정 요일
       ├ 시간 picker (HH:MM, KST)
       ├ 메시지 (TipTap, starter-kit only)
       └ 다음 발송 예정 표시 + 삭제

┌─ Server-side
│
├─ ClassBot 모델 (lazy 생성, classId UNIQUE)
│   → User row 1개 (globalRole=BOT, apiKey)
│
├─ AutoMessage 모델
│   classId, channelId, cron(string), content(text), enabled, nextRunAt, lastRunAt
│
└─ api 컨테이너 내 node-cron scheduler
    ├ 부팅 시: 모든 enabled AutoMessage 로딩 → 각자 cron job 등록
    ├ 발송 시: bot user 명의로 prisma.message.create + socket emit (기존 chat 흐름 그대로)
    ├ CRUD endpoint에서: cron job 등록/해제/갱신 (in-process 함수 호출)
    └ cron-parser로 nextRunAt 계산 (UI 표시용)
```

**핵심 결정 사항:**
- 봇 user row는 lazy: AutoMessage 첫 활성화 또는 봇 프로필 첫 저장 시 생성
- 봇 메시지 발송 경로는 기존 chat 메시지 흐름 그대로 (DB insert + socket emit) — 봇 메시지도 일반 메시지와 동일하게 unread count, 알림 등 발생
- 스케줄러는 api 컨테이너 (단일 인스턴스)에서 node-cron으로 in-process 실행. 컨테이너 재시작 시 자동 재로딩.

---

## 4. 데이터 모델

### 4.1 `User` (기존 모델, 변경 없음)

`globalRole = 'BOT'`인 row가 클래스마다 1개씩 lazy 생성됨. `apiKey`는 발송 시 인증 fallback 용도(현재 in-process 호출은 apiKey 불필요지만 향후 외부 호출 대비).

### 4.2 `ClassBot` 신규 모델

```prisma
model ClassBot {
  id        String   @id @default(uuid())
  classId   String   @unique @map("class_id")
  userId    String   @unique @map("user_id")
  createdAt DateTime @default(now()) @map("created_at")
  updatedAt DateTime @updatedAt       @map("updated_at")

  class Class @relation(fields: [classId], references: [id], onDelete: Cascade)
  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@map("class_bots")
}
```

- 클래스 ↔ 봇 user의 매핑 테이블 (1:1)
- 봇의 표시 이름·아바타는 User 모델의 `name`·`avatarUrl` 직접 수정
- onDelete Cascade: 클래스 삭제 시 ClassBot + User 봇 row까지 자동 정리

### 4.3 `AutoMessage` 신규 모델

```prisma
model AutoMessage {
  id         String   @id @default(uuid())
  classId    String   @map("class_id")
  channelId  String   @map("channel_id")
  cron       String   @db.VarChar(64)
  content    String   @db.Text
  enabled    Boolean  @default(true)
  nextRunAt  DateTime? @map("next_run_at")
  lastRunAt  DateTime? @map("last_run_at")
  createdBy  String   @map("created_by")
  createdAt  DateTime @default(now()) @map("created_at")
  updatedAt  DateTime @updatedAt       @map("updated_at")

  class   Class   @relation(fields: [classId], references: [id], onDelete: Cascade)
  channel Channel @relation(fields: [channelId], references: [id], onDelete: Cascade)
  user    User    @relation("CreatedAutoMessages", fields: [createdBy], references: [id])

  @@index([classId, enabled])
  @@index([nextRunAt])
  @@map("auto_messages")
}
```

- `cron` 문자열로 저장. UI는 preset만 노출.
- `content`: TipTap JSON 출력 → markdown 변환 후 plain string (기존 `Message.content`와 동일 포맷)
- `nextRunAt`: cron-parser로 계산해서 cache. UI에 "다음 발송: ..." 표시
- `createdBy`: audit. 누가 만들었는지 추적

### 4.4 Reverse relations

```prisma
model Class {
  bot          ClassBot?
  autoMessages AutoMessage[]
}

model Channel {
  autoMessages AutoMessage[]
}

model User {
  classBot            ClassBot?
  createdAutoMessages AutoMessage[] @relation("CreatedAutoMessages")
}
```

### 4.5 제약

- `AutoMessage`는 UNIQUE 제약 없음. 애플리케이션 단에서 클래스당 **10개 cap** 강제 (POST 시 count 체크).
- `ClassBot.classId` UNIQUE → 클래스당 봇 1개만.
- `ClassBot.userId` UNIQUE → user는 1개 클래스의 봇만.

### 4.6 Migration

`add_class_bots_and_auto_messages`:
- 2개 테이블 신규
- 3개 모델에 reverse relations 추가 (purely additive)
- backfill 불필요 (lazy 생성)
- 운영 적용: `prisma migrate deploy` 안전 (additive only)

---

## 5. API Endpoints

### 5.1 봇 프로필

#### `GET /api/v1/classes/[classId]/bot`
```
Auth: enrollment OR ADMIN
Response: {
  data: {
    bot: { userId, name, avatarUrl } | null
  }
}
```

#### `PUT /api/v1/classes/[classId]/bot`
```
Auth: management+ OR ADMIN
Body: { name?: string (1~40자), avatarUrl?: string | null }
Effect:
  - ClassBot이 없으면 lazy 생성:
    1. 새 User row insert
       - email: class-bot-{classId}@campfire.internal
       - globalRole: BOT
       - apiKey: randomUUID
       - passwordHash: 'bot-no-login'
       - name: body.name ?? "{className} 봇"
    2. ClassBot row insert (classId, userId)
  - 이미 있으면: User row의 name/avatarUrl 업데이트
Response: { data: { bot: { userId, name, avatarUrl } } }
```

### 5.2 자동 메시지 CRUD

#### `GET /api/v1/classes/[classId]/auto-messages`
```
Auth: enrollment OR ADMIN
Response: {
  data: [{ id, channelId, channelName, cron, content, enabled, nextRunAt, lastRunAt, createdAt }]
}
```

#### `POST /api/v1/classes/[classId]/auto-messages`
```
Auth: management+ OR ADMIN
Body: { channelId, cron, content, enabled? }
Validation:
  - 클래스 내 AutoMessage count < 10 → 400 if 10
  - channelId가 같은 classId에 속함 + TEXT/ANNOUNCEMENT만 + isPrivate=false → 400 otherwise
  - cron: cron-parser parseExpression 시도, 실패 시 400
  - content: 1~2000자 (system_settings.maxMessageLength 적용)
Effect:
  - 봇이 없으면 lazy 생성 (PUT /bot의 로직 재사용)
  - AutoMessage row insert
  - scheduler.registerJob(autoMessageId) → node-cron job 등록
  - nextRunAt = cron-parser로 계산 후 저장
Response: { data: { autoMessage: {...} } }
```

#### `PATCH /api/v1/classes/[classId]/auto-messages/[id]`
```
Auth: management+ OR ADMIN
Body: { channelId?, cron?, content?, enabled? }
Effect:
  - 변경 사항 update + nextRunAt 재계산
  - scheduler.updateJob(id) → 기존 cron job 해제 + 새로 등록
Response: { data: { autoMessage: {...} } }
```

#### `DELETE /api/v1/classes/[classId]/auto-messages/[id]`
```
Auth: management+ OR ADMIN
Effect:
  - scheduler.unregisterJob(id)
  - AutoMessage row delete
Response: 204
```

### 5.3 봇 아바타 업로드

기존 `/api/v1/upload` 재사용. 응답 URL을 PUT /bot의 `avatarUrl`로 저장.

### 5.4 봇 메시지 발송 (내부 — scheduler 자체 호출)

scheduler는 api 컨테이너 in-process이므로 HTTP 호출 없이 직접 prisma + socket emit. 기존 `POST /api/v1/bot/send` endpoint는 향후 외부 봇 통합용으로 유지.

---

## 6. 스케줄러 런타임

### 6.1 인프라

- **위치:** apps/api (`apps/api/src/scheduler/auto-messages.ts`)
- **라이브러리:**
  - `node-cron` (^3.0.x) — in-process cron 실행
  - `cron-parser` (^4.x) — nextRunAt 계산
- **단일 인스턴스 보장:** 운영 환경 api 컨테이너 1개 (`campfire-api`)

### 6.2 부팅 시퀀스

```ts
// apps/api/src/scheduler/auto-messages.ts
import cron from 'node-cron';
import { parseExpression } from 'cron-parser';
import { prisma } from '../prisma';

const jobs = new Map<string, cron.ScheduledTask>();

export async function initAutoMessageScheduler(io: Server) {
  const all = await prisma.autoMessage.findMany({ where: { enabled: true } });
  for (const msg of all) registerJob(msg, io);
  console.log(`[scheduler] registered ${all.length} auto-messages`);
}

export function registerJob(msg: AutoMessage, io: Server): void {
  const task = cron.schedule(msg.cron, () => execute(msg.id, io), {
    timezone: 'Asia/Seoul',
  });
  jobs.set(msg.id, task);
}

export function unregisterJob(autoMessageId: string): void {
  const task = jobs.get(autoMessageId);
  if (task) { task.stop(); jobs.delete(autoMessageId); }
}

export function updateJob(msg: AutoMessage, io: Server): void {
  unregisterJob(msg.id);
  if (msg.enabled) registerJob(msg, io);
}

async function execute(autoMessageId: string, io: Server) {
  const msg = await prisma.autoMessage.findUnique({
    where: { id: autoMessageId },
    include: { class: { include: { bot: { include: { user: true } } } } },
  });
  if (!msg || !msg.enabled || !msg.class.bot) return;

  // 채널·봇 존재 확인 (cascade로 삭제됐을 수 있음)
  const channel = await prisma.channel.findUnique({ where: { id: msg.channelId } });
  if (!channel) { unregisterJob(autoMessageId); return; }

  const botUserId = msg.class.bot.userId;

  // 메시지 저장 (기존 chat 흐름)
  const message = await prisma.message.create({
    data: { channelId: msg.channelId, userId: botUserId, content: msg.content },
    include: { user: { select: { id: true, name: true, globalRole: true, avatarUrl: true } } },
  });

  // socket emit (기존 chat-handler.ts와 동일 패턴)
  io.to(`channel:${msg.channelId}`).emit('chat:message:received', {
    id: message.id,
    channelId: message.channelId,
    userId: message.user.id,
    userName: message.user.name,
    userAvatarUrl: message.user.avatarUrl,
    isBot: true,
    content: message.content,
    createdAt: message.createdAt.toISOString(),
  });

  // nextRunAt + lastRunAt 갱신
  const next = parseExpression(msg.cron, { tz: 'Asia/Seoul' }).next().toDate();
  await prisma.autoMessage.update({
    where: { id: autoMessageId },
    data: { lastRunAt: new Date(), nextRunAt: next },
  });
}
```

### 6.3 CRUD 시 동기화

REST endpoint가 prisma write 후 위 함수 호출. 같은 process라 직접 함수 import.

### 6.4 server.ts 통합

```ts
// apps/api/src/server.ts
import { initAutoMessageScheduler } from './scheduler/auto-messages';
// ... 기존 socket setup 이후
await initAutoMessageScheduler(io);
```

### 6.5 컨테이너 재시작 견고성

- `enabled=true` 모든 AutoMessage 부팅 시 자동 등록
- 재시작 동안 수십 초 누락 가능 → 매일 알림 1회 누락은 비즈니스 OK
- Phase 2: `lastRunAt + cron interval > now` 보충 발송 검토

---

## 7. 컴포넌트 구조

### 7.1 신규 파일

```
apps/web/src/components/ui/ClassSettingsModal/
├─ tabs/AutoMessagesTab.tsx              # 메인 탭 컨테이너
├─ tabs/AutoMessagesTab/
│  ├─ BotProfileCard.tsx                 # 상단 봇 프로필 (이름/아바타)
│  ├─ AutoMessageList.tsx                # 메시지 목록 + 추가 버튼
│  ├─ AutoMessageEditor.tsx              # 추가/편집 sub-modal (z-60)
│  ├─ ScheduleInput.tsx                  # preset → cron 변환 UI
│  └─ _lib.ts                            # preset ↔ cron 변환·요일 헬퍼
└─ tabs/AutoMessagesTab/_lib.test.ts     # preset ↔ cron 변환 단위 테스트

apps/web/src/hooks/
└─ useAutoMessages.ts                    # fetch + mutate

apps/web/src/app/api/v1/classes/[classId]/
├─ bot/route.ts                          # GET + PUT
└─ auto-messages/
   ├─ route.ts                           # GET + POST
   └─ [id]/route.ts                      # PATCH + DELETE

apps/api/src/scheduler/
├─ auto-messages.ts                      # cron 등록/해제/실행
└─ auto-messages.test.ts                 # in-process cron 검증

apps/web/src/lib/
├─ tiptap-to-markdown.ts                 # TipTap JSON → markdown 변환
└─ tiptap-to-markdown.test.ts
```

### 7.2 수정 파일

```
prisma/schema.prisma                                       # ClassBot + AutoMessage + 3 reverse relations
prisma/migrations/<ts>_add_class_bots_and_auto_messages/   # migration
apps/api/package.json                                      # node-cron, cron-parser 추가
apps/api/src/server.ts                                     # initAutoMessageScheduler() 호출
apps/web/src/components/ui/ClassSettingsModal.tsx         # 'auto-messages' 탭 렌더
apps/web/src/components/ui/ClassSettingsModal/_lib.ts     # TAB_IDS + TAB_LABELS 확장
packages/shared/src/contracts/index.ts                    # AutoMessageDto + ClassBotDto 추가
```

### 7.3 ScheduleInput preset → cron 매핑

| Preset | cron |
|---|---|
| 매일 09:00 | `0 9 * * *` |
| 평일 09:00 | `0 9 * * 1-5` |
| 주말 10:30 | `30 10 * * 0,6` |
| 월·수·금 14:00 | `0 14 * * 1,3,5` |
| 매주 일요일 22:00 | `0 22 * * 0` |

```ts
interface ScheduleValue {
  freq: 'daily' | 'weekly';
  days: number[];   // weekly 시 [0(일)~6(토)]
  hour: number;     // 0~23
  minute: number;   // 0~59
}

function toCron(v: ScheduleValue): string {
  if (v.freq === 'daily') return `${v.minute} ${v.hour} * * *`;
  const days = [...v.days].sort().join(',');
  return `${v.minute} ${v.hour} * * ${days}`;
}

function fromCron(cron: string): ScheduleValue | null {
  // parses back for editor pre-fill; returns null if non-preset cron
  // (Phase 1에서는 항상 preset에서 출발하므로 null 거의 발생 안 함.
  //  null일 경우 editor는 "이 스케줄은 편집기로 표현 불가" 토스트 + 삭제만 가능)
}
```

### 7.4 AutoMessagesTab 레이아웃

```
[BotProfileCard]
  ┌─────────────────────────────────────────┐
  │ [아바타] 이름 input          [저장]      │
  └─────────────────────────────────────────┘

[자동 메시지 목록]              [+ 자동 메시지 추가] (10개 미만일 때만)
  ┌─────────────────────────────────────────┐
  │ ⚙ enabled toggle │ #채널명 │ 평일 09:00  │
  │ 📄 "메시지 미리보기 첫 2줄..."           │
  │ 다음 발송: 5/13 (화) 09:00              │
  │                    [편집]  [삭제]        │
  └─────────────────────────────────────────┘
```

### 7.5 AutoMessageEditor 모달 (z-60)

- 채널 드롭다운 (TEXT/ANNOUNCEMENT + 공개 채널만)
- ScheduleInput
- TipTap 에디터 (`.daily-popup-editor` CSS scope 재사용 — 이미지 노드만 제거)
- 다음 발송 시각 미리보기 (cron-parser로 즉시 계산)
- [저장] [취소]

### 7.6 데이터 흐름

```
사용자가 "추가" 클릭
  → AutoMessageEditor 열림 → 입력 후 저장 클릭
  → useAutoMessages.create() → POST /classes/[id]/auto-messages
  → 서버: validate → 봇 lazy 생성 (필요시) → AutoMessage insert → scheduler.registerJob()
  → 응답: new AutoMessage
  → 클라이언트: UI 즉시 반영 + toast 성공

cron 발생 시 (예: 09시):
  → node-cron 콜백 → execute(autoMessageId, io)
  → prisma.message.create + socket emit (기존 chat 흐름)
  → 채팅 화면에 봇 메시지 등장 (isBot 표시)
  → nextRunAt + lastRunAt 갱신
```

---

## 8. Error Handling & Edge Cases

### 8.1 권한 가드

| 시도 | 1차 (UI) | 2차 (API) |
|---|---|---|
| 학생이 자동메시지 탭 접근 | 탭 자체 숨김 (canEditClassSettings false) | endpoint 403 |
| 다른 클래스의 channelId | 드롭다운 노출 안 됨 | `channel.classId === paramClassId` 검증 |
| 11번째 자동메시지 추가 | + 버튼 disabled | count 체크 후 400 |
| 비공개 채널 선택 | 드롭다운에서 제외 | `isPrivate=false` 검증 |

### 8.2 cron 검증

- 클라이언트: ScheduleInput이 preset만 받으니 cron 식 항상 유효
- 서버: `parseExpression(cron)` try/catch → 실패 시 400. 방어적, 클라이언트 우회 대비

### 8.3 채널 / 클래스 삭제 시

- `AutoMessage.channelId` FK Cascade → 자동 삭제
- scheduler.execute()에서 채널 존재 확인 — 없으면 silently skip + unregisterJob
- 클래스 삭제 → ClassBot + 봇 user + AutoMessage 모두 Cascade. 봇이 작성한 Message는 봇 user 삭제 시 cascade (해당 클래스 채널·메시지도 모두 cascade)

### 8.4 봇 user의 enrollment

- 봇 user는 클래스에 enrollment 없음
- scheduler in-process 호출은 enrollment 검증 우회 (직접 prisma.message.create)
- 비공개 채널 자동메시지는 Phase 1에서 미허용 (드롭다운 제외)

### 8.5 컨테이너 재시작 race

- 부팅 시 `enabled=true` 자동 재등록
- 재시작 동안 누락된 1회 발송은 OK (매일 알림이라 다음 날 자동 발송)
- Phase 2: 보충 발송 로직 검토

### 8.6 시간대 DST

- KST는 DST 없음 → node-cron `timezone: 'Asia/Seoul'` 안전

### 8.7 메시지 길이

- system_settings.maxMessageLength (기본 2000) 적용. 일관성 유지.

### 8.8 봇 이름 충돌

- 봇 user의 email은 `class-bot-{classId}@campfire.internal` (UNIQUE) → 충돌 없음
- 봇 user의 name은 매니저가 자유 설정 — 일반 사용자와 동명이인 가능 (UI에 isBot 배지로 구분)

---

## 9. Testing Strategy

### 9.1 단위 테스트 (vitest)

| 대상 | 케이스 |
|---|---|
| `toCron(ScheduleValue)` | 매일, 평일, 주말, 월수금 등 5+ |
| `fromCron(cron)` | preset cron 식 → ScheduleValue 복원 |
| `tiptap-to-markdown` | bold, italic, heading 1~3, list, blockquote, codeblock |
| `validateAutoMessageInput` | cron 오류, content 길이 초과, channelId 검증 |

### 9.2 API 통합 테스트

각 endpoint:
- 정상 (management+) → 200/201/204
- 학생 → 403
- 11개째 추가 → 400 "최대 10개"
- 다른 클래스 channelId → 400
- 잘못된 cron 식 → 400
- 비공개 채널 channelId → 400
- 봇 lazy 생성 검증 (PUT /bot 첫 호출 후 User + ClassBot 존재)

### 9.3 스케줄러 통합 테스트 (apps/api)

- node-cron mock 또는 짧은 cron(`* * * * *`)으로 실제 발송 검증
- prisma.message.create 호출 확인
- socket emit mock 확인
- nextRunAt + lastRunAt 갱신 확인
- 채널 삭제 후 execute() 호출 시 silently skip + unregister

### 9.4 회귀 방지

- 기존 `/api/v1/bot/send` (시스템 봇) 동작 영향 없음 검증
- 기존 봇 메시지 렌더(isBot 표시) 정상

### 9.5 수동 검증 체크리스트 (PR body)

1. 매니저 로그인 → 클래스 설정 → "자동 메시지" 탭 표시
2. 봇 프로필 카드: 이름 입력 + 저장 → User + ClassBot row 생성
3. 자동 메시지 추가: 평일 09시 + 일반 채널 + "출석 체크" → 저장
4. 다음 발송 시각 표시 정상 (예: 내일 09:00)
5. cron `* * * * *`로 임시 변경 → 1분 뒤 채팅에 봇 메시지 등장
6. 메시지에 isBot 배지 표시
7. enabled 토글 off → 발송 안 됨
8. PATCH 후 nextRunAt 즉시 갱신
9. 11개째 추가 시도 → "최대 10개" 에러
10. 학생 계정 → 자동 메시지 탭 hidden

---

## 10. Future Work (이 spec 범위 외)

1. 일회성 (one-shot) 자동 메시지 지원
2. 누락된 cron tick 보충 발송
3. 봇 메시지의 thread reply / @mention 처리 정책
4. cron 식 자유 입력 (고급 모드)
5. 비공개 채널에 자동 메시지 (봇을 ChannelMember에 추가)
6. 봇 권한 확장 (자동 강퇴 봇 등)
7. AutoMessage 발송 audit 로그 (별도 테이블 또는 AuditLog 활용)

---

## 11. 작업 순서 가이드 (writing-plans skill에 전달)

1. Prisma schema + migration (ClassBot + AutoMessage + reverse relations)
2. shared contracts (AutoMessageDto, ClassBotDto)
3. tiptap-to-markdown 헬퍼 + 테스트
4. ScheduleInput preset ↔ cron 헬퍼 + 테스트
5. apps/api: node-cron + cron-parser 설치, scheduler 모듈 구현 + 부팅 시 init
6. /api/v1/classes/[id]/bot endpoint (GET + PUT, lazy 생성)
7. /api/v1/classes/[id]/auto-messages endpoint (GET + POST)
8. /api/v1/classes/[id]/auto-messages/[id] endpoint (PATCH + DELETE)
9. useAutoMessages hook
10. BotProfileCard 컴포넌트
11. ScheduleInput 컴포넌트
12. AutoMessageEditor sub-modal
13. AutoMessageList + AutoMessagesTab 통합
14. ClassSettingsModal에 탭 추가
15. 수동 검증

각 단계마다 단위 테스트 + commit. `pnpm verify` exit 0 게이트 유지.
