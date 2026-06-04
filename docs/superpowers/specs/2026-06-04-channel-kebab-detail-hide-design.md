# 채널 케밥·상세 모달·숨김 설계 (1차, TASK-6140 + TASK-6143)

> 채널 톱니(⚙)를 제거하고 케밥(⋯) + 채널 상세 모달(타이틀 클릭)로 개인 설정(즐겨찾기·숨기기)을 일원화. 숨긴 채널은 개인별 "숨김 채널" 카테고리로. **알림 억제·멘션 예외는 2차로 분리(이번 범위 제외).**

## 범위

포함(1차): 채널 상세 모달(타이틀 클릭), 케밥(⋯) 메뉴, 즐겨찾기/숨기기/숨김해제, 개인별 "숨김 채널" 카테고리, 숨김 시 즐겨찾기 자동 해제.
**제외(2차)**: 숨김 채널 알림 억제(#5), 멘션 시 일시 노출→읽으면 재숨김(#6). **1차에서는 숨겨도 알림은 현행대로 발생**한다(문서화된 한계).

## 현재 상태 / 빌딩블록

- 즐겨찾기: `UserChannelFavorite` + `POST /channels/:id/favorite`(토글: 있으면 삭제, 없으면 생성) + `FavoritesSection`. **재사용**.
- 숨김 패턴: `DmHide`(DM 전용, `@@id([userId,channelId])`). 채널용 신규 모델의 본.
- 채널 목록 payload: `GET /classes/:id/channels`가 per-user `isFavorited`를 맵으로 머지(route ~70-89). `isHidden` 동일 방식 추가.
- 매니저 설정: `ChannelSettingsModal`(이름·주제 수정, 삭제) + 사이드바 톱니(`ChatSidebar`, 매니저 게이트). 톱니 제거·모달 확장 대상.
- 헤더 채널명: `ChatPanel` ~400 (`# channelName`). 클릭 진입점.

## 백엔드

### 모델 — `prisma/schema.prisma`
`DmHide`와 동일 구조의 `ChannelHide`:
```prisma
/// 본인만 채널을 사이드바에서 숨기는 테이블(개인 뷰). TASK-6143.
model ChannelHide {
  userId    String   @map("user_id")
  channelId String   @map("channel_id")
  hiddenAt  DateTime @default(now()) @map("hidden_at")

  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  channel Channel @relation(fields: [channelId], references: [id], onDelete: Cascade)

  @@id([userId, channelId])
  @@index([userId])
  @@map("channel_hides")
}
```
- `User`에 `channelHides ChannelHide[]`, `Channel`에 `channelHides ChannelHide[]` 관계 추가.
- 마이그레이션: 워크트리엔 DB 없으므로 `prisma migrate diff`로 오프라인 생성(reference 메모리 패턴), 배포 시 deploy.sh가 적용.

### API — `apps/web/src/app/api/v1/channels/[channelId]/hide/route.ts` (신규)
- `POST` = 숨김: enrollment(접근권) 확인 → `channelHide.upsert` 생성 + **같은 채널의 `userChannelFavorite` 삭제**(자동 즐겨찾기 해제) (한 트랜잭션). 응답 `{ data: { ok: true } }`.
- `DELETE` = 숨김 해제: `channelHide.deleteMany({ channelId, userId })`.
- 권한: 해당 클래스 enrollment 보유자(전 사용자). DM 채널은 대상 아님(기존 DmHide 사용) — TEXT/ANNOUNCEMENT 등 일반 채널만.

### payload — `GET /classes/:id/channels`
`favoriteByChannel`와 동일하게 사용자 `ChannelHide`를 1회 조회 → `hiddenByChannel` Set → `data`에 `isHidden: hiddenByChannel.has(ch.id)` 추가. (타입: `ChannelDto`에 `isHidden?: boolean`.)

## 프론트

### 1) 채널 상세 모달 — `ChannelSettingsModal` 확장(또는 `ChannelDetailModal`로 리네임)
- 진입: `ChatPanel` 헤더 채널명을 버튼화 → 클릭 시 오픈(DM 채널 제외 — DM 헤더는 기존 프로필 팝업 유지).
- props 확장: `viewerRole`/`canEdit`(매니저 여부), `isFavorited`, `isHidden`, `onToggleFavorite`, `onHide`, `onUnhide`.
- 수강생: 이름·주제 **읽기전용 표시** + [즐겨찾기 토글] [숨기기/숨김해제].
- 매니저: 이름·주제 **편집**(기존) + 삭제(기존) + [즐겨찾기 토글] [숨기기/숨김해제].
- 즐겨찾기/숨김 상태는 모달 열 때 채널 객체(`isFavorited`/`isHidden`)에서 받음.

### 2) 케밥(⋯) — `ChatSidebar`
- 기존 톱니(⚙, 매니저 게이트, `Settings` 아이콘) **제거**.
- 각 채널 행 hover 시 케밥(⋯, `MoreVertical`/`MoreHorizontal`) — **전 사용자**.
- 클릭 → 작은 메뉴(PortalPopover 등 기존 패턴): "즐겨찾기 등록/해제", "숨기기". 숨김 채널 행에선 "숨김 해제".
- 액션 → favorite 토글 POST / hide POST·DELETE → 성공 시 채널 목록 invalidate(기존 favorite 흐름과 동일).

### 3) "숨김 채널" 카테고리 — 사이드바
- 일반 카테고리/즐겨찾기 렌더에서 `isHidden` 채널 **제외**.
- 사이드바 최하단에 "숨김 채널" 섹션(접기 가능) — `isHidden` 채널만. 개인 뷰(본인 payload 기준).
- 0개면 섹션 미표시.

## 데이터 흐름
```
케밥/모달 "숨기기" → POST /channels/:id/hide (hide upsert + favorite 삭제)
  → 채널 목록 refetch → isHidden=true, isFavorited=false
  → 사이드바: 일반/즐겨찾기에서 빠지고 "숨김 채널" 섹션에 노출
"숨김 해제"(케밥/모달) → DELETE /channels/:id/hide → 원래 카테고리로 복귀
타이틀 클릭 → 상세 모달(권한별 뷰)
```

## 엣지 케이스
- **즐겨찾기+숨김 동시 불가**: hide 시 favorite 삭제. unhide는 favorite 복원하지 않음(사용자가 다시 등록).
- **숨김 채널 입장**: 목록에만 격리, 클릭 시 입장/읽기 정상. 해제는 모달/케밥.
- **톱니 제거 순서**: 모달 진입(타이틀 클릭) 배선 후 톱니 제거 — 매니저 설정 접근 공백 방지.
- **DM**: 본 기능 대상 아님(기존 DmHide·DM 헤더 유지).
- **권한**: hide/unhide/favorite은 enrollment 보유자 전원. 이름·주제 수정·삭제는 기존 매니저 권한 그대로.
- **알림(중요)**: 1차에선 숨겨도 새 메시지 알림 현행 발생. 2차(#5·#6)에서 억제+멘션 예외. 사용자 공지 필요.

## 테스트
- **백엔드 단위/통합**: hide POST가 ChannelHide 생성 + favorite 삭제, unhide DELETE가 제거. payload `isHidden` 반영. enrollment 없는 사용자 403.
- **프론트**: 모달 권한 분기(수강생 읽기전용 / 매니저 편집·삭제 노출), 케밥 액션 호출, 사이드바 필터(숨김 채널이 일반·즐겨찾기에서 빠지고 숨김 섹션에만), 숨김 시 즐겨찾기 해제 반영.
- **회귀**: 기존 매니저 이름변경·삭제 동작 유지(모달 확장 후), 즐겨찾기 토글·정렬 유지, 채널 목록 렌더(숨김 0개 시 기존과 동일).

## 비범위 (2차/YAGNI)
- 숨김 채널 알림 억제(#5) · 멘션 시 일시 노출→읽으면 재숨김(#6).
- 드래그앤드롭 복구(모달/케밥 해제로 충분 — 오너 결정).
- 숨김 채널의 클래스 공유 categoryId 변경(숨김은 개인, 카테고리는 공유 — 건드리지 않음).
