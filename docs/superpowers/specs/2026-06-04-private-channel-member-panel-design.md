# 비공개 채널 멤버 패널 통합 설계 (TASK-6077)

> 비공개 채널의 "멤버 관리 모달"과 "전체 멤버 목록"을 하나로 — 채널 접근권 있는 사람만 평면 목록으로 보여주고, 관리자는 거기서 초대.

## 문제 / 현재 상태

비공개 채널 헤더(`ChatPanel.tsx`)에 멤버 관련 아이콘이 **2개**:
1. **"멤버 관리"** 아이콘(비공개 전용, ~568–603) → `ChannelMembersModal`(클래스 전체 멤버·그룹 체크박스 추가/제거).
2. **"멤버 목록"** 아이콘(DM 제외, ~654–690) → `MemberPanel`(클래스 **전체** 명단, 채널과 무관).

→ 비공개 채널에서 "이 채널 접근권 관리"와 "클래스 전체 명단"이 따로 떠 혼란. 멤버 입장에선 정작 "이 채널에 누가 있는지"를 못 봄.

## 목표

비공개 채널에서 위 둘을 **하나의 우측 패널**로 통합: 채널에 **접근권 있는 사람만** 일반 채널처럼 **평면 목록**으로 노출. 관리자는 패널에서 "초대/관리" 버튼으로 추가/제거.

## 확정 결정 사항

- **적용 범위**: 비공개 채널만. 공개 채널은 기존(클래스 전체 명단) 그대로.
- **그룹 비노출**: 목록엔 그룹을 표시하지 않고 **사람만 평면으로**(일반 채널과 동일). 그룹 접근권은 관리자 모달에서만 다룸. → 복잡도·버그 최소화 (오너 지시).
- **컨테이너**: 공개 멤버 목록과 동일한 **우측 패널**(`MemberPanel` 확장).
- **권한**: 일반 멤버는 **보기 전용**. 관리자(INSTRUCTOR/ASSISTANT/MANAGER/ADMIN)만 "초대/관리" 버튼.
- **add/remove는 기존 `ChannelMembersModal` 재사용** — 신규 추가/제거 UI 없음.

## 아키텍처

### 백엔드 — 평면 사람 목록을 서버가 만들어 줌 (프론트 로직 최소)

`GET /channels/{id}/access` 응답에 **`people` 필드 추가**(기존 `members`/`groups`/`allowManagerBypass`/`isPrivate`는 유지 — 모달이 사용).

- `people: Member[]` — **채널 접근권 보유자 평면·중복제거 목록**.
- 구성 = `ChannelMember`(직접) **∪** (`ChannelGroup` → 각 그룹의 `GroupMember`) 의 userId 합집합.
- **클래스 현재 enrollment와 교집합**: enrollment에서 role·user 필드를 가져오고, 클래스에 더 이상 없는 유저(유령)는 제외.
- **userId로 dedup**: 여러 그룹 소속 + 직접 멤버가 겹쳐도 1명만.
- 정렬: `Member`와 동일(role asc, 이름). 그룹 출처(viaGroup)는 **응답에 넣지 않음**.

**`Member` 모양(기존 `/classes/{classId}/members`와 동일)**:
```ts
interface Member {
  userId: string;
  name: string;
  email?: string;
  avatarUrl?: string | null;
  role: string;
  status: string;
  statusMessage: string | null;
  statusEmoji: string | null;
}
```

**순수 리졸버 분리(테스트 대상)** — `apps/web/src/features/chat/lib/channel-access-people.ts`:
```ts
// 직접 멤버 userId + 그룹 멤버 userId 합집합을 enrollment 맵과 교집합하여 dedup된 Member[] 생성.
resolveChannelPeople(
  directUserIds: string[],
  groupMemberUserIds: string[],
  enrollments: Map<string, EnrollmentLite>, // userId → {role, user fields}
): Member[]
```
라우트는 Prisma로 directUserIds/groupMemberUserIds/enrollments를 모아 이 순수함수에 넘긴다(쿼리는 라우트, 합치기·dedup·교집합은 순수함수 → 단위테스트).

### 프론트 — `MemberPanel` 채널 인지화

`MemberPanel`에 선택적 채널 컨텍스트 추가. **공개/클래스 모드는 무변경**, 비공개 채널 모드만 분기:
- props 추가: `channelId?: string`, `isPrivateChannel?: boolean`, `canManageChannel?: boolean`.
- **데이터 소스 분기**: `isPrivateChannel && channelId`이면 `GET /channels/{channelId}/access` → `data.people`; 아니면 기존 `GET /classes/{classId}/members`.
- **렌더는 동일**(같은 `Member[]` 모양 → 역할 그룹핑·검색·접속표시·아바타 전부 재사용).
- **비공개 모드에서 클래스 관리 액션(역할 변경·추방) 숨김** — 그건 클래스 레벨 작업이라 채널 패널 맥락에 부적절. 행은 보기 전용(클릭 → 프로필 팝업).
- **관리자(`canManageChannel`)면 패널 상단 "초대/관리" 버튼** → 기존 `ChannelMembersModal` 오픈(추가/제거·그룹·bypass 토글 그대로).

### ChatPanel 정리
- 비공개 전용 "멤버 관리" 아이콘(~568–603) **제거**.
- 남은 "멤버 목록" 아이콘 하나가 `MemberPanel`을 연다(비공개면 채널 컨텍스트 전달).
- 비공개 채널 접근권 카운트 배지는 패널 헤더 count(=people 길이)로 자연 대체. 기존 `/access` 카운트 로딩(~131–151)은 제거 또는 패널 count로 일원화.

## 데이터 흐름

```
비공개 채널 입장 → "멤버" 아이콘 → MemberPanel(channelId, isPrivate, canManageChannel)
  → GET /channels/{id}/access
      라우트: ChannelMember + ChannelGroup→GroupMember + 클래스 enrollment 조회
            → resolveChannelPeople(dedup·교집합) → people: Member[]
  → 패널이 people 렌더(역할 그룹핑·접속표시; 그룹 비노출)
관리자 → "초대/관리" → ChannelMembersModal(기존 add/remove/groups/bypass)
  → 추가/제거 시 emitChannelAccessChanged(소켓) → 패널 재로딩(모달 닫힘 시 refetch)
```

## 엣지 케이스

- **다중 그룹 + 직접 중복**: userId Set dedup → 1회만.
- **클래스 탈퇴 유령**(ChannelMember/Group 잔존하나 enrollment 없음): enrollment 교집합으로 제외.
- **그룹 0명·삭제 그룹**: groupMemberUserIds에 기여 0 → 영향 없음.
- **접근권 0명(빈 비공개 채널)**: 패널 빈 상태 메시지.
- **매니저 bypass**(`allowManagerBypass=true`): `people`은 **명시적 접근권만** 반영 → bypass로 보는 매니저는 본인이 목록에 없을 수 있음(의도된 단순화; 정확한 "권한 있는 전원"이 아니라 "명시적 멤버"). 문서화.
- **모달에서 추가/제거 후**: 모달 닫힐 때 패널이 people refetch(기존 `isMemberModalOpen` 의존성 패턴 재사용)하여 즉시 반영.
- **공개 채널**: 분기 안 탐 → 기존 동작 100% 유지(회귀 방지).

## 테스트

- **단위(vitest)** `channel-access-people.test.ts`:
  - 직접만 / 그룹만 / 직접+그룹 union.
  - 다중 그룹 중복 + 직접 중복 → dedup 1회.
  - enrollment 없는 userId 제외(유령).
  - 빈 입력 → [].
  - role·이름 정렬, Member 필드 매핑.
- **통합/수동**:
  - 비공개 채널: 멤버는 접근권 사람만 보고 관리 액션 없음. 관리자는 "초대/관리"로 추가 → 패널 갱신.
  - 공개 채널: 기존 전체 명단·역할변경·추방 동작 그대로(회귀 없음).
  - 운영 Playwright(선택): cls-backend-5 비공개 채널에서 people 목록 노출 확인.

## 비범위 (YAGNI)

- 그룹 출처 배지·그룹 펼침 UI(오너 지시로 제외).
- 비공개 채널 패널에서의 인라인 추가/제거(모달로 충분).
- 매니저 bypass 인원까지 "권한 있는 전원" 정밀 산출(명시적 멤버로 단순화).
- 공개 채널 동작 변경.
