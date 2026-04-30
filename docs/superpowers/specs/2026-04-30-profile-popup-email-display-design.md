# 프로필 팝업 이메일 표시 — Design

- **작성일**: 2026-04-30
- **작성자**: Claude (재헌 위임 자율 작업)
- **상태**: Approved (브레인스토밍 §1~§4 합의)
- **Tier**: 1 (개인정보 노출 정책 — 사용자 명시 동의 받음)

## 1. 문제

채팅·멤버 패널 등에서 사용자 닉네임을 클릭해 뜨는 프로필 팝업에 이름/역할/상태만 보임. 닉네임을 변경한 학생을 식별할 수 없어 운영자(강사/관리자)와 동료 학생 모두 곤란.

## 2. 정책

> **같은 클래스 멤버 또는 DM 상대인 사용자의 이메일은 프로필 팝업에 노출한다. 봇은 미표시.**

- 사용자(재헌) 명시 동의: 학생 간 이메일 공개 무관 (사내 likelion.org 도메인).
- 권한 체크는 **신규 단일 endpoint**에서 일원화: 요청자와 대상이 공통 클래스 1개 이상 enrolled OR 둘 사이 active한 DM 채널 존재 OR 자기 자신.
- 권한 없으면 404 (존재 노출 회피).
- 봇(`globalRole === 'BOT'`)은 응답하되 클라이언트가 이메일을 안 보임.

## 3. 접근

**채팅 클릭은 lazy fetch, 패널 클릭은 prop 우선.**

- 신규 `GET /api/v1/users/{userId}` endpoint. 응답: `{ id, name, email, avatarUrl, status, statusMessage, statusEmoji, globalRole }`.
- `UserProfilePopup`이 prop으로 `userEmail`을 받으면 그대로 사용, 없으면 mount 시 lazy fetch.
- 채팅의 `ClickableUser`는 fetch 결과로 채워짐. `MemberPanel`/`ParticipantsPanel`/`ChannelMembersModal`은 이미 가지고 있는 email을 prop으로 직접 전달해 fetch 스킵.

이 구조는 호출자별로 데이터를 흩뜨리지 않고 popup 한 곳에 처리 로직을 응축한다. 채팅 메시지 payload나 socket 이벤트는 변경하지 않으므로 트래픽 영향 0.

## 4. 변경 사항

### 4.1 신규 endpoint — `apps/web/src/app/api/v1/users/[userId]/route.ts`

```ts
GET /api/v1/users/{userId}
```

- 인증 필수.
- 권한 분기:
  1. 자기 자신 → 통과.
  2. 둘이 공통으로 enrolled된 Enrollment 1개 이상 → 통과.
  3. 둘 사이에 deletedAt이 null인 DM ChannelMember 한 쌍 존재 → 통과.
  4. 외 → 404.
- 응답: `{ data: { id, name, email, avatarUrl, status, statusMessage, statusEmoji, globalRole } }`.

### 4.2 `UserProfilePopup.tsx`

- `userEmail` prop이 falsy면 mount 시 `/api/v1/users/{userId}` fetch.
- 응답이 늦거나 실패해도 팝업 자체는 표시 (이메일 영역만 비워두고 placeholder 텍스트 미표시).
- 이메일 표시: 이름 줄 아래 한 줄, `text-xs text-zinc-500 select-all`, 봇이면 미표시.
- 본인이면 fetch 안 함 (이미 session.user.email로 알 수 있음 — 본인 호출자가 prop으로 넘기면 그대로 사용).

### 4.3 `ClickableUser` 래퍼

- 변경 없음. `userEmail`을 prop으로 받지 않음 — popup이 lazy fetch로 처리.

### 4.4 `Sidebar.tsx` UserStatusPopup 라인

- 본인 popup은 이미 `userEmail={session?.user?.email ?? ''}`로 전달 중. 변경 없음.

## 5. Edge case

- **DM은 있으나 클래스가 다름**: DM 분기로 통과.
- **상대가 클래스 떠난 후**: enrollment 사라지고 DM도 없으면 404. 채팅 메시지 클릭 시 이메일은 안 보이고 다른 정보(이름/역할)만 표시됨.
- **봇 메시지 클릭**: globalRole === 'BOT'이면 이메일 영역 미표시.
- **로딩 지연**: fetch 진행 중에는 이메일 영역 미표시 (스켈레톤 없이 비움). 100ms 이내 응답이면 사용자 인식 거의 없음.
- **403 vs 404**: 모두 404로 통일해 존재 노출 회피.

## 6. 검증

1. **유닛 테스트** (`apps/web/src/__tests__/api/users.test.ts`)
   - 본인 조회 → 200 + email
   - 같은 클래스 동료 → 200 + email
   - DM 상대 → 200 + email
   - 관계 없음 → 404
   - 미인증 → 401
2. **typecheck / lint / build** PASS.
3. **런타임**:
   - 채팅에서 다른 사용자 닉네임 클릭 → popup 이름 아래에 이메일 노출.
   - MemberPanel에서 멤버 클릭 → popup 이메일 노출 (prop 경로).
   - 본인 자리(사이드바 하단) 클릭 → UserStatusPopup 이메일 노출 (이미 표시 중인지 확인).
   - 봇 메시지 클릭 → 이메일 영역 없음.

## 7. 비목표

- 이메일 마스킹·도메인 가림 없음 (사용자 정책 결정).
- 메시지 socket payload나 REST 응답에 email 추가 없음.
- Members API 권한 변경 없음 (이미 같은 클래스 멤버에게 email 응답 중).
- 사용자 검색 endpoint(`/api/v1/users/search`) 변경 없음.
