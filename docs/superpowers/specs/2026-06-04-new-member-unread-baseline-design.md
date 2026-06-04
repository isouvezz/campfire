# 신규 입장자 unread 기준선 설계 (TASK: 신규 멤버 전체 안읽음)

> 클래스에 새로 들어온 사용자가 사이드바에서 모든 채널이 "안 읽음"으로 보이는 문제를, 읽음 기록이 없을 때의 기준선을 "접근 시작 시각"으로 잡아 해결한다.

## 문제

신규 입장자가 사이드바에서 **모든 채널이 안읽음 뱃지/볼드**로 떠 매우 혼란스럽다는 문의.

## 근본 원인

1. **입장 시 `ChannelReadState` 미생성**: 초대 수락(`invitations/[token]/accept`)·멤버 추가 등 입장 경로가 `enrollment`만 만들고 채널별 읽음 기록을 만들지 않음.
2. **unread 계산이 "읽음 기록 없음 → 전체 메시지 = 안읽음"**: 두 라우트가 동일 패턴.
   - `apps/web/src/app/api/v1/classes/[classId]/unread/route.ts:68-74`
   - `apps/web/src/app/api/v1/unread/route.ts:66-70` (+ 멘션 카운트 82-84)

→ 신규 유저는 모든 채널에 읽음 기록이 없어 **과거 전체 메시지가 안읽음으로 카운트** → 사이드바 전체 안읽음.

## 접근 (확정)

읽음 기록(`lastReadAt`)이 없을 때 **기준선(since)** 을 "그 사용자가 그 채널을 볼 수 있게 된 시각"으로 잡고, 그 이후 메시지만 안읽음으로 카운트한다.

**기준선 우선순위 (pure 함수 `resolveUnreadSince`)**:
```
since = lastReadAt              // 실제 읽은 기록(가장 구체적)
      ?? channelMemberCreatedAt // 비공개 채널 직접 멤버로 추가된 시각
      ?? enrolledAt             // 클래스 입장 시각(공개 채널 기본)
      ?? null                   // 그 외(DM 등) → 기준선 없음
```
- `since`가 Date면 `message.createdAt > since`만 카운트.
- `since`가 null이면 **전체 카운트**(기존 동작) — DM처럼 입장 개념이 없는 채널. 신규 유저는 옛 DM이 없으므로 무해.

**효과**:
- 신규 입장자: 입장 전 메시지는 읽은 것으로 간주, 입장 후 메시지만 안읽음 → 슬랙/디스코드식 "들어오면 깨끗".
- **이미 영향받은 기존 유저도 다음 unread 조회부터 자동 정상화** (마이그레이션·백필 불필요).
- 모든 입장 경로(초대·매니저추가·일괄)를 한 번에 커버 — 입장 시 seed가 필요 없음.

## 아키텍처

### 신규: `apps/web/src/lib/unread-baseline.ts` (순수 함수)
```ts
export function resolveUnreadSince(input: {
  lastReadAt?: Date | null;
  channelMemberCreatedAt?: Date | null;
  enrolledAt?: Date | null;
}): Date | null {
  return input.lastReadAt ?? input.channelMemberCreatedAt ?? input.enrolledAt ?? null;
}
```
순수·테스트 대상. 양 라우트가 공용.

### 수정: `classes/[classId]/unread/route.ts`
- 이미 `enrollment`(해당 클래스) 조회 중 → `enrolledAt` select 추가.
- 후보 채널들에 대한 사용자의 `ChannelMember` 행을 1회 배치 조회 → `Map<channelId, createdAt>`.
- 채널별: `since = resolveUnreadSince({ lastReadAt, channelMemberCreatedAt, enrolledAt })`.
  - DM 채널은 enrolledAt/channelMember 없음 → since=null → 전체 카운트(현행 유지).
- `message.count({ createdAt: gt since })`, since null이면 createdAt 조건 없이.

### 수정: `unread/route.ts` (전역, 다중 클래스)
- `enrollments` select에 `enrolledAt` 추가 → `Map<classId, enrolledAt>`.
- 후보 채널 조회 시 `classId` 보유 → `Map<channelId, classId>`.
- 사용자 `ChannelMember` 배치 조회 → `Map<channelId, createdAt>`.
- 채널별: `enrolledAt = classId→enrolledAt`, `since = resolveUnreadSince(...)`.
  - 메시지 카운트(hasUnread) + 멘션 카운트(notification.message 필터) **동일 since** 적용.
  - DM은 since=null → 전체(현행).

## 엣지 케이스

- **DM**: enrollment/channelMember 없음 → since=null → 전체 카운트. 신규 유저는 옛 DM이 없어 무해(기존 동작 유지).
- **비공개 채널을 그룹으로 접근**: 직접 `ChannelMember`가 없어 `channelMemberCreatedAt` 없음 → `enrolledAt`로 폴백. 클래스 입장 후 그룹으로 늦게 추가된 경우 일부 과거 메시지를 안읽음으로 과집계할 수 있으나, "전체 메시지"보다 훨씬 나음. 정확한 기준선(`ChannelGroup.addedAt`)은 후속 개선(비범위).
- **ADMIN(미enroll 클래스 열람)**: enrollment 없음 → since=null → 전체 카운트(현행 유지). 신규 입장자 버그와 무관, 변경하지 않음.
- **lastReadAt이 있으면** 항상 최우선 → 기존 읽음 동작 무변경(회귀 없음).

## 테스트

- **단위(vitest)** `unread-baseline.test.ts`:
  - lastReadAt 있으면 그것 반환(다른 값 무시).
  - lastReadAt 없고 channelMemberCreatedAt 있으면 그것.
  - 둘 다 없고 enrolledAt 있으면 enrolledAt.
  - 전부 없으면 null.
  - null/undefined 혼재 입력 처리.
- **통합/수동(운영)**:
  - 신규 유저로 클래스 입장 → 사이드바 채널 안읽음 없음(입장 전 메시지 미카운트).
  - 입장 후 새 메시지 도착 → 해당 채널만 안읽음.
  - 기존 유저: 읽음 동작/뱃지 변화 없음(회귀 없음).

## 비범위 (YAGNI)

- 입장 시 `ChannelReadState` seed(접근법상 불필요).
- 비공개-그룹 접근의 정밀 기준선(`ChannelGroup.addedAt`).
- 과거 데이터 백필/마이그레이션(다음 조회부터 자동 정상화).
- ADMIN 미enroll 열람 동작 변경.
