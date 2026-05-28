# 검색 결과 개선 설계 (카드 UI + 권한 정합성)

> 작성: 2026-05-28 / 상태: 설계 확정(구현 대기)

## 배경 / 목표

슬랙식 검색 결과 화면(#21) 배포 후 4건의 개선 요청:

1. **카드 UI**: 결과를 슬랙처럼 카드 형태로.
2. **행 레이아웃**: `[#채널][이름][날짜]` → `[아바타][이름][#채널][날짜+시간]` + 아래 본문 일부.
3. **타인 DM 차단(보안)**: 현재 ADMIN 계정 검색 시 타인 DM 내용이 노출됨.
4. **비밀채널 스코프(보안)**: 검색 권한이 실제 읽기 권한과 어긋나 본인이 못 여는 비밀채널이 검색에 노출됨.

3·4는 검색·멘션 공용 함수 `getAccessibleChannelIds`의 권한 스코프 버그다. 핵심은 **검색이 반환하는 채널 집합 = 사용자가 실제로 콘텐츠를 읽을 수 있는 채널(`canAccessChannelContent` true)** 로 정합화하고, 결과 카드를 슬랙 UX로 다듬는 것.

## 현행 문제 (확인됨)

`apps/web/src/lib/permissions/accessible-channels.ts`의 `getAccessibleChannelIds`:
- **ADMIN**: `findMany({})` → **모든 채널(모든 DM 포함)** 반환. → 타인 DM 노출(#3).
- **비밀 비-DM 분기**: `members.some(userId)` OR `클래스 관리역할(MANAGEMENT_ROLES)`. 두 가지 어긋남:
  - **과다**: `allowManagerBypass` 미검사 → bypass 꺼진 비밀채널도 매니저에게 노출(#4).
  - **과소**: 그룹 기반 접근(`channelGroups`) 미검사 → 그룹으로만 접근하는 채널 누락(#4).

대조 기준 `packages/shared/src/permissions/channel-access.ts`의 `canAccessChannelContent`:
공개→허용 / ADMIN→허용 / (비밀 & `allowManagerBypass` & 관리역할)→허용 / 그 외 명시 멤버·그룹 접근(`hasExplicitAccess`).

## 설계

### A. `getAccessibleChannelIds` 재정비 (#3 + #4)

반환 집합을 `canAccessChannelContent`와 일치시킨다.

**ADMIN 분기** — 비-DM 전체 + 본인 참가 DM만:
```ts
if (isAdmin) {
  const channels = await prisma.channel.findMany({
    where: {
      OR: [
        { type: { not: 'DM' } },
        { type: 'DM', OR: [
          { name: { startsWith: `dm:${userId}:` } },
          { name: { endsWith: `:${userId}` } },
        ] },
      ],
    },
    select: { id: true },
  });
  return channels.map((c) => c.id);
}
```

**비-ADMIN 분기** — 공개/비밀(멤버·그룹·bypass매니저)/본인 DM:
```ts
const channels = await prisma.channel.findMany({
  where: {
    OR: [
      { isPrivate: false, type: { not: 'DM' }, class: { enrollments: { some: { userId } } } },
      { isPrivate: true, type: { not: 'DM' }, OR: [
        { members: { some: { userId } } },
        { channelGroups: { some: { group: { members: { some: { userId } } } } } },
        { allowManagerBypass: true, class: { enrollments: { some: { userId, role: { in: [...MANAGEMENT_ROLES] } } } } },
      ] },
      { type: 'DM', OR: [
        { name: { startsWith: `dm:${userId}:` } },
        { name: { endsWith: `:${userId}` } },
      ] },
    ],
  },
  select: { id: true },
});
```

- 관계명: `Channel.members`(ChannelMember), `Channel.channelGroups`(ChannelGroup), `ChannelGroup.group`(Group), Group의 멤버 inverse 관계 — **구현 시 `Group` 모델의 GroupMember inverse 관계명 확인**(예상 `members`).
- 검색·멘션(`mentions/route.ts`) 양쪽이 이 함수를 쓰므로 함께 정합됨. 보안 민감 → 런타임 검증 필수.

### B. DM 결과 = 상대방 이름 (후처리)

DM 채널명은 `dm:{a}:{b}`. 검색 SQL에 `c.type AS channel_type` 추가. 핸들러에서:
1. 순수 함수 `dmPartnerId(channelName, selfId)`: `dm:a:b`에서 `selfId` 아닌 쪽 id 반환(형식 불일치 시 null).
2. DM 타입 결과들의 상대방 id 수집 → 한 번의 `user.findMany`로 이름 배치 조회 → 결과의 `channelName`을 상대방 이름으로 치환.
3. 응답 `SearchResult`에 `channelType` 포함 → 프론트가 DM은 `#` 대신 `@상대방` 형태로 렌더(채널 결과는 `#채널명` 유지).

### C. 결과 카드 UI (#1 + #2)

`SearchResultsView` 결과 행을 카드로:
```
┌────────────────────────────────────────────────┐
│ (아바타)  김강사   #전체-소통방    2026. 5. 27. 오후 10:31 │
│           안녕하세요 ...본문 2줄 클램프·검색어 하이라이트... │
└────────────────────────────────────────────────┘
```
- 컨테이너: 카드 간 간격(`space-y-1` 또는 카드별 `m`/`p`), 각 카드 `rounded-lg` + `hover:bg-[#35373c]` + 패딩. 기존 다크 토큰 유지.
- 헤더 1줄: `[아바타(둥근, ~28px)] [이름(굵게)] [#채널명 또는 @상대방(zinc-400)] [날짜+시간(zinc-500, ml-auto 우측 정렬)]`.
- 본문: 헤더 아래 `line-clamp-2`, 기존 `highlightTerms` 하이라이트 유지.
- 아바타: 기존 `AvatarWithStatus` 재사용(presence status 없으면 생략/중립). props는 `userName`·`userAvatar`.
- 날짜+시간: `_lib`의 `formatFullDateTime` 사용(기존 `formatSearchResultDate` 대체). 형식 확인 후 사용.
- 평면 리스트(채널 그룹핑 없음).

### D. API 응답 확장

검색 SQL(FTS+ILIKE 양쪽)에 `u.avatar_url AS user_avatar`, `c.type AS channel_type` 추가. `SearchResult`(`_lib.ts`)에 `userAvatar: string | null`, `channelType: string` 추가. DM `channelName`은 핸들러 후처리(B).

## 데이터 흐름

검색 입력 → `/api/v1/search`(권한=정합화된 getAccessibleChannelIds) → 결과 매핑(avatar·type 포함, DM은 상대 이름 치환) → `SearchResultsView` 카드 렌더(아바타·이름·채널/DM·날짜시간·본문).

## 에러 / 엣지

- DM 채널명 형식 비정상(`dm:` 아님) → `dmPartnerId` null → 채널명 fallback(원본 또는 'DM').
- 아바타 없음(`avatar_url` null) → AvatarWithStatus 기본(이니셜/플레이스홀더).
- 그룹 접근 채널: 검색에 정상 포함(과소 해소).
- bypass 꺼진 비밀채널: 매니저 검색에서 제외(과다 해소).

## 테스트

- **순수 함수 `dmPartnerId`** 단위테스트: `dm:me:other`+me→other / `dm:other:me`+me→other / 형식 불일치→null / 내 id 미포함→null.
- **권한(`getAccessibleChannelIds`)**: DB 의존 → 런타임 검증(배포 후):
  - ADMIN 검색 시 타인 DM 미노출, 본인 DM 노출.
  - 매니저 검색 시 `allowManagerBypass=false` 비밀채널 미노출.
  - 그룹 접근 채널 검색 노출.
- **UI**: 카드 레이아웃(아바타·이름·채널/DM·날짜시간·본문)·DM 상대 이름 → chrome-devtools.

## 성공 기준

- 결과가 카드 형태, `[아바타][이름][#채널/DM][날짜+시간]` + 본문 2줄로 표시.
- DM 결과는 상대방 이름으로 표시(raw `dm:..` 미노출).
- ADMIN 포함 누구도 **타인 DM**이 검색되지 않음.
- 검색 결과 채널 = 실제 읽기 가능 채널(bypass-off 비밀채널 제외, 그룹 접근 채널 포함).
- `pnpm --filter @campfire/web typecheck/lint/test` 통과(`dmPartnerId` 단위테스트 포함).

## 비목표 (YAGNI)

- 채널별 결과 그룹핑·정렬 토글.
- DM 외 채널명 변형, 검색 히스토리, URL 라우팅(기존 ephemeral 유지).
