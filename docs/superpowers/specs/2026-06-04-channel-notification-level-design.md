# 채널별 알림 레벨 (멘션만 / 끄기) 설계

> Notion TASK-6145. 채널마다 사용자별 알림 레벨을 두어, "끄기" 채널은 데스크톱 알림·푸시·소리를
> 모두 억제한다. 현재 음소거가 클라이언트 localStorage라 *소리만* 끄고 푸시/데스크톱은 못 막던
> 결함을 바로잡고, 서버에 저장해 모바일 푸시가 음소거를 존중하게 만든다.

- **작성일**: 2026-06-04
- **상태**: 설계 승인됨 (구현 계획 대기)
- **관련**: TASK-6145, 기존 `apps/web/src/lib/notification-settings.ts`(이진 음소거)

---

## 1. 배경 / 문제

현재 채널 음소거는 **클라이언트 전용**이다.

- 저장: `apps/web/src/lib/notification-settings.ts` → `localStorage['campfire:muted-channels']`.
- `isChannelMuted(channelId)`가 막는 것은 **소리뿐**(`useMessages.ts:257`)과 시각 표시(사이드바)다.
- **데스크톱 알림**은 음소거를 보지 않는다 — `shouldNotifyMention`(`mention-toast.ts:48`)은
  DND·활성채널·멘션 여부만 본다.
- **푸시**(`apps/api/src/lib/push/index.ts`)는 `User.status === 'DND'`만 거른다. 클라 localStorage를
  볼 수 없으니 per-channel 음소거를 **알 방법이 없다**.

즉 사용자가 음소거해도 모바일 푸시·데스크톱 알림은 그대로 온다. TASK-6145는 이를
"채널별 알림 레벨"로 제대로 만드는 것이다.

### 스코프 결정 (확정)

- **2단계만**: `멘션만`(기본) / `끄기`. "전체 메시지(멘션 없어도 매 메시지 알림)" 레벨은
  YAGNI로 제외(교육 채널 50~100명 환경에서 푸시 폭주 위험, 오너 확인 결과 불필요).
- **채널별만**: 글로벌 기본값 + 채널 오버라이드는 v1 제외(채널마다 개별 설정).
- `@전체`(everyone) 멘션은 별개 개념이며 **`멘션만` 레벨이 이미 잡는다**(현 `mentionsEveryone` 처리).

---

## 2. 동작 정의

레벨은 **(user, channel)** 단위. 행이 없으면 기본 `MENTIONS`.

| 표면 | `멘션만` (MENTIONS, 기본) | `끄기` (NONE) |
|---|---|---|
| 데스크톱 알림 | 멘션 시 (현행 `shouldNotifyMention`) | **억제** |
| 푸시(모바일) | 멘션·DM 시 (현행 fanout) | **억제** |
| 소리 | 현행 유지 (탭 숨김 시, `isSoundEnabled` && !DND) | **억제** (현 음소거와 동일) |
| 사이드바 멘션 뱃지 | 표시 | **표시 유지** |

핵심 규칙:

1. **기본값 `MENTIONS` = 현재 비음소거 동작과 100% 동일.** 미음소거 채널은 변화 없음(회귀 0).
2. **`NONE`은 완전 off** — `@나` 직접 멘션·`@@그룹`·`@전체`·DM 푸시까지 전부 억제. 멘션을 받고
   싶으면 `MENTIONS`를 쓴다.
3. **안읽음/뱃지/카운팅은 손대지 않는다.** `끄기`는 *알림*만 억제하고, 사이드바 멘션 뱃지는
   그대로 표시(Slack 음소거와 동일). 안읽음 추적·markAsRead 로직 미수정 → 회귀면적 최소화.
4. 소리는 `MENTIONS`에서 현행 그대로(탭 숨김 시 매 메시지). 레벨이 소리 동작 자체를 바꾸지 않음
   — `NONE`일 때만 소리도 꺼짐. (현재도 음소거 채널은 무음이므로 동작 보존)

---

## 3. 아키텍처 (선례: `UserChannelFavorite`)

`UserChannelFavorite`(per-user 채널 토글 + 토글 라우트 + 채널 목록 합류)와 **동일한 패턴**을 미러링한다.
새로운 인프라 없음.

### 3.1 저장 — Prisma 모델 (신규)

`prisma/schema.prisma`:

```prisma
enum ChannelNotifLevel {
  MENTIONS
  NONE
}

model ChannelNotificationSetting {
  id        String            @id @default(uuid())
  userId    String            @map("user_id")
  channelId String            @map("channel_id")
  level     ChannelNotifLevel @default(MENTIONS)
  createdAt DateTime          @default(now()) @map("created_at")
  updatedAt DateTime          @updatedAt @map("updated_at")

  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  channel Channel @relation(fields: [channelId], references: [id], onDelete: Cascade)

  @@unique([userId, channelId])
  @@index([userId])
  @@map("channel_notification_settings")
}
```

`User`·`Channel` 모델에 역방향 relation 1줄씩 추가(`UserChannelFavorite`와 동일 방식).

> ⚠️ **Review Gate**: Prisma 마이그레이션은 금지/리뷰 영역(CONSTITUTION 1.2, DoD).
> 워크트리엔 DB가 없어 `prisma migrate diff`로 SQL을 오프라인 생성하고, **마이그레이션 적용은
> 오너 승인(ESCALATION) 후** 진행한다. enum 추가 + 테이블 1개라 단순.

### 3.2 API

**A. 채널 목록 응답에 레벨 합류** — `apps/web/src/app/api/v1/classes/[classId]/channels/route.ts`
(GET). `favorites` 합류(70~89행)와 동일하게 `channel_notification_settings`를 `userId` +
`channelId in [...]`로 1회 조회해 `notifLevel`(없으면 `MENTIONS`)을 각 채널 DTO에 추가.

`packages/shared/src/contracts/index.ts` 채널 DTO에 `notifLevel?: 'MENTIONS' | 'NONE'` 추가
(`isFavorited?` 옆).

**B. 레벨 설정 라우트(신규)** — `apps/web/src/app/api/v1/channels/[channelId]/notification/route.ts`,
`PUT`. body `{ level: 'MENTIONS' | 'NONE' }`. enrollment 검증(favorite 라우트 패턴) 후 upsert:
`MENTIONS`면 행 삭제(기본값이므로 행 불필요) 또는 upsert — **삭제 방식 채택**(기본값 = 행 없음,
저장 깔끔). 응답 `{ level }`.

### 3.3 푸시 게이팅 (apps/api)

`apps/api/src/socket/chat-handler.ts` 푸시 블록(378~401행). `finalPushIds` 계산 직후, **차단 체크
(`UserBlock`, 370~377행)와 동일한 단일 쿼리**로 `level = NONE` 수신자를 제외:

```ts
const mutedRows = pushRecipientIds.length
  ? await prisma.channelNotificationSetting.findMany({
      where: { channelId: parsed.data.channelId, userId: { in: finalPushIds }, level: 'NONE' },
      select: { userId: true },
    })
  : [];
const mutedSet = new Set(mutedRows.map((r) => r.userId));
const finalPushIds2 = finalPushIds.filter((uid) => !mutedSet.has(uid));
```

(차단 필터와 합쳐 한 곳에서 처리해도 됨. @all 대량 멘션에서도 쿼리 1회 유지.)

> 참고: 인앱 알림 fanout(`Notification` 생성)은 그대로 둔다 — 사이드바 뱃지/안읽음 유지를 위해
> 알림 레코드는 만들되, **푸시 발송만** 억제. (뱃지 표시 정책과 일관.)

### 3.4 데스크톱 알림 게이팅 (apps/web)

`shouldNotifyMention`(`apps/web/src/lib/mention-toast.ts`)에 `isMuted` 파라미터 추가하거나,
호출부 `AppShell.tsx handleNotification`(283행)에서 음소거 채널이면 early-return. 음소거 판단은
**3.5의 서버 백드 스토어**에서 조회.

### 3.5 클라이언트 상태 — 서버 백드 스토어

`apps/web/src/lib/notification-settings.ts`의 muted-channels 부분을 **서버 백드 store**로 교체한다.
`isSoundEnabled`/`toggleSound`(전역 소리)는 localStorage 그대로 유지(이번 변경과 무관).

- 신규 Zustand store(또는 기존 채널 store 확장): `Map<channelId, 'MENTIONS' | 'NONE'>`.
  채널 목록 GET 응답의 `notifLevel`로 초기화.
- `isChannelMuted(channelId)` = `store.get(channelId) === 'NONE'`(없으면 false=MENTIONS).
- 토글 시 낙관적 업데이트 + `PUT .../notification`. 실패 시 롤백.
- 기존 `window 'campfire:mute-changed'` 이벤트 메커니즘은 store 구독으로 대체(또는 유지).

**읽는 4곳을 store 참조로 교체**(시그니처 동일 유지로 변경 최소화):

| 위치 | 현재 | 변경 |
|---|---|---|
| `useMessages.ts:257` | `isChannelMuted` (소리) | store 기반 동일 함수 |
| `useThreadReplyNotifications.ts:106` | `isChannelMuted` | store 기반 |
| `ChatSidebar.tsx:867` | `isChannelMuted`(시각) | store 기반 |
| `ChatPanel.tsx:154,533` | `isChannelMuted`/`toggleMuteChannel` | store 기반 + 서버 PUT |
| `AppShell.tsx`(신규) | — | 데스크톱 알림 게이팅에 store 조회 추가 |

### 3.6 마이그레이션 (기존 localStorage 음소거 보존)

배포 후 첫 로드 1회: `localStorage['campfire:muted-channels']`를 읽어 각 채널을 `PUT NONE`으로 서버
이관한 뒤 키 제거. 멱등(이미 비어있으면 no-op). 실패해도 치명적 아님(설정만 손실).

### 3.7 UI

ChatPanel 헤더의 기존 🔔/🔕 토글(`ChatPanel.tsx:533`) 유지 — `MENTIONS`↔`NONE` 이진 매핑.
서버 PUT 연결. (2단계라 별도 드롭다운 불필요. 향후 3단계 확장 시 메뉴화.)

---

## 4. 회귀 위험 & 방어

| 위험 지점 | 방어 |
|---|---|
| 푸시 백엔드(전 발송 영향) | `NONE` 수신자만 필터(단일 쿼리). `MENTIONS`/기본은 경로 불변. 단위 테스트로 "NONE 수신자 제외" 검증 |
| 데스크톱 알림 결정부 | `shouldNotifyMention`에 음소거 인자만 추가, 기존 분기 불변 |
| 4개 읽기 지점 | `isChannelMuted` 시그니처 유지(소스만 store로). 동작 동일 |
| 안읽음/뱃지 | **미수정** — 알림 레코드·markAsRead·카운트 로직 그대로 |
| 마이그레이션 유실 | 멱등 1회 이관, 실패 무해 |
| Prisma 마이그레이션 | Review Gate 승인 + offline `migrate diff`, enum+테이블1개 단순 |

**불변식**: 기본값 `MENTIONS`에서 모든 표면 동작 = 배포 전과 동일. 오직 `NONE`만 새 억제.

---

## 5. 테스트 계획

**apps/api**
- 푸시 게이팅 단위: `level=NONE` 수신자가 `sendPushToUsers` 대상에서 제외, `MENTIONS`/행없음은 포함.
- `PUT .../notification`: enrollment 없으면 403, `NONE` upsert/`MENTIONS` 삭제, 응답 `{level}`.

**apps/web**
- store: 채널 목록 `notifLevel`로 초기화, `isChannelMuted` 매핑, 낙관적 토글 + 실패 롤백.
- 마이그레이션: localStorage 음소거 → PUT NONE 호출 + 키 제거(멱등).
- `shouldNotifyMention`: 음소거 채널이면 멘션이어도 false.
- 소리 게이팅: `NONE` 채널 무음(기존 테스트 유지).

**DoD**: `pnpm verify` exit 0, 변경 도메인 audit, 비밀정보 없음, Prisma 마이그레이션은 Review Gate 절차.

---

## 6. 파일 영향 요약

신규:
- `prisma/schema.prisma`(모델+enum) / 마이그레이션 SQL(offline diff)
- `apps/web/src/app/api/v1/channels/[channelId]/notification/route.ts`
- 서버 백드 알림 레벨 store(`apps/web/src/lib/...` 또는 기존 store 확장)

수정:
- `apps/web/src/app/api/v1/classes/[classId]/channels/route.ts`(notifLevel 합류)
- `packages/shared/src/contracts/index.ts`(DTO 필드)
- `apps/api/src/socket/chat-handler.ts`(푸시 NONE 필터)
- `apps/web/src/lib/mention-toast.ts` + `AppShell.tsx`(데스크톱 게이팅)
- `apps/web/src/lib/notification-settings.ts`(muted 부분 store로 이관)
- `useMessages.ts` / `useThreadReplyNotifications.ts` / `ChatSidebar.tsx` / `ChatPanel.tsx`(store 참조)
