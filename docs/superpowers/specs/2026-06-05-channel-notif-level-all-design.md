# 채널 알림 3단계 (전체 / 멘션만 / 끄기) 설계

> 기존 2단계(멘션만/끄기)에 **전체 메시지(ALL)** 레벨 추가. 멘션 없어도 그 채널의 모든 새 메시지에
> 데스크톱·푸시·소리 알림. 기본값은 멘션만 유지, 전체는 opt-in.

- **작성일**: 2026-06-05
- **상태**: 설계 승인됨 (구현 계획 대기)
- **선행**: [[project_channel_notification_level]] (2단계 + 드롭다운 UI + cross-class 수정, prod 배포 완료)

---

## 1. 배경 / 결정

현재 `ChannelNotifLevel = { MENTIONS, NONE }` 이진. Slack의 "All messages"에 해당하는 3번째 레벨을 추가한다.

부하 검토 결론: **시스템 폭주 아님.** ALL은 per-(user,channel) opt-in이라, 메시지당 추가 비용 = `channelId` 인덱스 쿼리 1회 + 그 채널 ALL-구독자 수만큼의 푸시. `@전체` 멘션이 이미 쓰는 채널-전원 push fanout 기계를 재사용한다. 기본값이 ALL이 아니므로 알림 피로도 없음.

### 확정 결정
- **3단계**: ALL / MENTIONS(기본) / NONE.
- **DM은 ALL 제외** — DM은 이미 모든 메시지를 알리므로 무의미. DM 메뉴는 2옵션(알림 받기/끄기) 유지.
- **ALL 푸시는 항상 발송** — 기존 푸시처럼 웹 활성 여부 무관(모바일 푸시는 본디 백그라운드용). DnD·차단·음소거(NONE은 해당 없음, ALL이니까)·발신자 제외.
- 소리·뱃지·안읽음 로직 미변경.

---

## 2. 동작 매트릭스

| 표면 | ALL(전체) | MENTIONS(기본) | NONE(끄기) |
|---|---|---|---|
| 데스크톱/인앱 토스트 | **모든 메시지** (보고 있는 그 채널만 억제, DnD 제외) | 멘션 시 (현행) | 없음 |
| 모바일 푸시 | **모든 메시지** (그 채널 ALL-구독자에게) | 멘션·DM (현행) | 없음 |
| 소리 | 현행 (탭 숨김 시) | 현행 | 없음 |
| 사이드바 뱃지/안읽음 | 미변경 | 미변경 | 미변경(표시 유지) |

**불변식**: MENTIONS(기본)·NONE 동작은 현재와 동일. ALL만 신규.

---

## 3. 아키텍처 (변경점)

### 3.1 데이터 모델 (Review Gate — 마이그레이션)
`prisma/schema.prisma`:
- `enum ChannelNotifLevel`에 `ALL` 추가 → `ALTER TYPE "ChannelNotifLevel" ADD VALUE 'ALL'`.
- `model ChannelNotificationSetting`에 `@@index([channelId])` 추가 — ALL fanout 쿼리(`where channelId, level=ALL`)용. (기존 인덱스는 `[userId]`뿐.)

> ⚠️ enum value 추가 + 인덱스 추가 마이그레이션. offline `migrate diff`로 SQL 생성, **적용은 오너 승인(ESCALATION)** 후. (Postgres `ADD VALUE`는 트랜잭션 밖 실행 주의 — 마이그레이션 SQL에 명시.)

### 3.2 PUT 라우트
`apps/web/src/app/api/v1/channels/[channelId]/notification/route.ts`:
- zod `level: z.enum(['ALL', 'MENTIONS', 'NONE'])`.
- `MENTIONS` → 행 삭제(기본=행 없음). `ALL`/`NONE` → upsert(level 세팅). (현재 NONE만 upsert였던 분기를 `level !== 'MENTIONS'`로 일반화.)
- DM 가드(`isDmParticipant`) 유지. DM에서 ALL 요청은 들어올 일 없으나(메뉴 2옵션), 와도 그냥 저장돼도 무해(DM 푸시는 항상 감).

### 3.3 클라이언트 상태 (3-state)
`apps/web/src/lib/notification-settings.ts`:
- `mutedChannels: Set<string>` → `channelLevels: Map<string, 'ALL' | 'NONE'>` (MENTIONS = 키 없음).
- `getChannelLevel(id)` = `channelLevels.get(id) ?? 'MENTIONS'` (시그니처 동일).
- `isChannelMuted(id)` = `getChannelLevel(id) === 'NONE'` (시그니처 동일, 소비처 4곳 무변경).
- 신규 `isChannelAll(id)` = `getChannelLevel(id) === 'ALL'`.
- `setChannelLevel(id, level)`: `MENTIONS`면 Map 삭제, 아니면 set. 변화 없으면 no-op. PUT + `campfire:mute-changed`.
- `hydrateMutedIds(ids)` → `hydrateLevels(entries: {channelId, level}[])`: clear + 각 항목 set + 마이그레이션 + emit.
- `hydrateMutedChannels(channels)` 병합: `notifLevel === 'ALL'|'NONE'`→set, `'MENTIONS'`→delete, undefined→skip.

### 3.4 init / 채널 GET
- `apps/web/src/app/api/v1/init/route.ts`: `mutedChannelIds`(NONE만) → `channelLevels: {channelId, level}[]` (level ≠ MENTIONS인 행 전체, 모든 클래스). 쿼리: `where userId, level in ['ALL','NONE']`.
- `classes/[classId]/channels/route.ts`: 이미 `notifLevel` 반환(ALL도 자동 포함).
- `AppShell.tsx`: init `.then`에서 `hydrateMutedIds(mutedChannelIds)` → `hydrateLevels(channelLevels ?? [])`.

### 3.5 데스크톱/인앱 토스트
`apps/web/src/lib/mention-toast.ts` `shouldNotifyMention`에 `level?: NotifLevel` 인자:
```
if (isDnd) return false;
if (level === 'NONE') return false;           // (isMuted 대체/병행)
if (isActivelyViewing && payload.channelId === activeChannelId) return false;
if (level === 'ALL') return true;             // 멘션 아니어도 알림
return isMentionForUser(payload, currentUserId);
```
`AppShell.tsx` 호출부: `isMuted` 대신 `level: getChannelLevel(payload.channelId)` 전달. (서버 변경 불필요 — 데스크톱 토스트는 클라가 룸 전체 메시지(chat:message:received)를 받아 판정.)

### 3.6 푸시 fanout (서버 — 핵심)
`apps/api/src/socket/chat-handler.ts` 푸시 블록(363–386):
- `pushRecipientIds`(멘션/DM) 계산 후, **그 채널 `level=ALL` 구독자**를 단일 쿼리로 합집합:
```ts
const allSubs = await prisma.channelNotificationSetting.findMany({
  where: { channelId: parsed.data.channelId, level: 'ALL', userId: { not: socket.user.id } },
  select: { userId: true },
});
const pushRecipientIds = Array.from(new Set([
  ...groupMentionedIds, ...userMentionedIds, ...allMentionedIds, ...dmRecipientIds,
  ...allSubs.map((s) => s.userId),
]));
```
- 이후 기존 차단 필터 + NONE 필터(`excludeMutedRecipients`) 그대로 적용. ALL 구독자는 NONE이 아니므로 통과.
- **뱃지**: ALL-only 수신자는 멘션 Notification이 없어 `badgeByUser`에 없음 → 기본 1(현행 `?? 1`). 허용(멘션 인박스는 멘션 전용 유지, ALL 메시지는 인박스에 안 쌓음).
- 채널 가시성: ALL 구독자는 그 채널 설정을 가진 사람이라 이미 접근권 보유(설정 자체가 멤버십 전제). 별도 가시성 필터 불필요.

### 3.7 UI
- `apps/web/src/components/ui/NotifLevelMenuItems.tsx`: `variant='channel'`에 **전체 메시지**(모든 메시지 알림) 옵션을 맨 위에 추가(전체/멘션만/끄기 순). `variant='dm'`은 2옵션 유지.
- 종 아이콘 3번째 상태: ALL = 채워진 종 또는 인디고 톤(`ChannelNotifBellMenu`). MENTIONS=기본 종, NONE=빨강 BellOff.
- 케밥(`ChannelKebabMenu`)도 동일 3옵션(채널은 DM 아님).

---

## 4. 회귀 위험 & 방어
| 지점 | 방어 |
|---|---|
| 클라 Set→Map 리팩터(소비처 4곳) | `isChannelMuted`/`getChannelLevel`/`setChannelLevel` 시그니처 유지 → 소비처 무변경. 타입체크로 보장 |
| 푸시 fanout(전 발송) | 멘션 경로 불변, ALL 구독자만 union 추가. allSubs 쿼리 1회/메시지(channelId 인덱스). 단위 테스트로 "ALL 구독자 포함 + 발신자/차단/NONE 제외" |
| shouldNotifyMention ALL 분기 | 기존 분기 위에 ALL 케이스만 추가. MENTIONS/NONE 불변 |
| enum 마이그레이션 | Review Gate, ADD VALUE 트랜잭션 주의 |
| DM에 ALL 노출 | 메뉴 variant로 차단 |

---

## 5. 테스트 계획
**apps/api**: 푸시 fanout — ALL 구독자가 멘션 없어도 push 대상에 포함, 발신자·차단·NONE 제외, 멘션 수신자와 합집합 dedup.
**apps/web**: notification-settings 3-state(get/set/hydrate/병합), shouldNotifyMention(ALL→멘션無 true / 활성채널·DnD·NONE 억제), NotifLevelMenuItems 3옵션(채널)·2옵션(DM), 라우트 PUT ALL upsert.
**prod 실증**: 멀티클래스 계정으로 채널 ALL 설정 → 그 채널 비멘션 메시지에 데스크톱 토스트 + (실기기 가능 시)푸시. 새로고침 후 ALL 유지(init channelLevels).

**DoD**: `pnpm verify` 0, 신규 테스트 동행, 마이그레이션은 Review Gate 절차.

---

## 6. 파일 영향
수정: `prisma/schema.prisma`(+마이그레이션), `notification/route.ts`, `notification-settings.ts`, `init/route.ts`, `AppShell.tsx`, `mention-toast.ts`, `chat-handler.ts`, `NotifLevelMenuItems.tsx`, `ChannelNotifBellMenu.tsx`. shared DTO `notifLevel`은 이미 `'MENTIONS'|'NONE'` → `'ALL'` 포함하도록 확장.
