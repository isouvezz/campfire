# Spec: DM·사이드바 UX 개선 7건

- **Date**: 2026-05-08
- **Status**: Approved (브레인스토밍 합의)
- **Owner**: AI 에이전트 (Claude)
- **Reviewers**: 재헌

## 1. Why

운영 검증 중 DM·사이드바 영역에서 7개 UX 결함 발견. 빈 DM 섹션 노출, 나가기 불가, 클래스 선택 풀림 등 실 사용자가 거슬릴 수준.

## 2. PR 단위

| PR | 작업 # | 분류 | 규모 |
| --- | --- | --- | --- |
| PR 1 | #1·#4·#5·#6·#7 | UI fix 묶음 | 1~2h + deploy |
| PR 2 | #3 | DM 시드 SQL (코드 변경 X) | 30m + 사용자 검증 |
| PR 3 | #2 | DM 나가기 (A 정책) — 별 spec/plan | 3~4h |

PR 1 → 시드 → PR 2 검증 → PR 3 순서.

## 3. PR 1 — UI fix 묶음

### #1 DM 메뉴 conditional 표시
- **위치**: `apps/web/src/components/layout/Sidebar.tsx` line ~333
- **변경**: 현재 무조건 렌더되는 DM 섹션 (헤더 `다이렉트 메시지` + 목록)을 `{dmList.length > 0 && <섹션>}`로 감쌈
- **새 DM 수신 시 자동 노출**: `dm-list-refresh` 이벤트로 dmList 갱신되면 자연스럽게 섹션 등장 (별도 처리 불필요)

### #4 DM 컨텍스트에서 멤버 아이콘 숨김
- **위치**: `apps/web/src/features/chat/components/ChatPanel.tsx` line ~224
- **변경**: 멤버 아이콘 버튼 `{channelType !== 'DM' && (<button>...멤버 아이콘...</button>)}`로 감쌈
- **이유**: DM은 1:1 대화, 멤버 패널 의미 없음

### #5 클래스 선택 시각 유지
- **위치**: `apps/web/src/components/layout/Sidebar.tsx`
- **현재 동작**: URL `/dm/{channelId}`로 이동 시 routeClassId가 null → 사이드바의 모든 클래스 highlight 풀림
- **변경**:
  - `lastClassId` state 추가 (localStorage persist)
  - DM 클릭 전 selectedClassId가 있으면 `lastClassId`에 저장
  - 사이드바의 클래스 highlight 로직: `selectedClassId === c.id || (selectedClassId === null && lastClassId === c.id && URL이 /dm/)`
  - 다른 클래스 선택 시 `lastClassId` 갱신
- **fallback**: localStorage 없거나 못 읽으면 URL 기반 동작 그대로 (현재 동작)
- **주의**: AppShell의 `selectedClassId`는 그대로 URL 기반. 사이드바의 시각 highlight만 추가 layer.

### #6 기어 아이콘 가시성
- **위치**: `apps/web/src/components/layout/Sidebar.tsx` SortableChannelItem (텍스트 채널) + voice 채널 settings 버튼
- **현재**: `text-zinc-600` (어둠 ~~50%) — hover 후에도 잘 안 보임
- **변경**: `text-zinc-500` 기본 + `hover:text-zinc-200 hover:bg-zinc-700` (현재 hover 동작 그대로 + 기본 톤 한 단계 밝게)
- **opacity-0 → opacity-100 fade-in은 그대로 유지** (직전 fix)

### #7 빈 채팅창 → 클래스 placeholder
- **위치**: `apps/web/src/app/classes/[classId]/page.tsx` 또는 동등 라우트
- **현재 동작**: 클래스 클릭 시 첫 채널 자동 선택. 채널 0개 클래스 또는 fetch loading 직전 빈 화면 노출 가능
- **변경**:
  - 클래스 페이지 진입 시 채널 자동 선택 로직은 유지
  - 채널이 0개일 경우 또는 fetch 로딩 중이면 placeholder 표시
  - placeholder 내용: 클래스 이름·설명·채널 수·멤버 수 + "채널을 선택하거나 생성하세요" 안내
  - 관리 권한자에게는 "채널 만들기" 버튼 노출
- **가설**: 사용자가 본 "빈 채팅창"이 위 케이스 중 무엇인지 모호. 본 PR로 둘 다 cover됨 — 사용자가 검증 시 확인.

## 4. PR 2 — DM 데이터 시드 (#3)

### 시드 데이터
- **대상**: 클래스 `cls-backend-5` (백엔드 부트캠프 5기) 김강사 (`instructor@likelion.org` 또는 운영 DB의 김강사 계정)
- **DM 상대**: 같은 클래스 학생 8명 (운영 enrollments에서 sample)
- **메시지 분포**:
  - 짧은 DM (1~3 메시지) × 3명
  - 보통 (10~20 메시지) × 3명
  - 긴 (30~50 메시지) × 2명
- **목적**: 사이드바 DM 목록 정렬·스크롤·UI 검증, 채팅창 스크롤 검증

### 적용
- SQL INSERT만 (코드 변경 X)
- 운영 DB 직접 적용 (PR 없음, 별 SQL 파일로 트리거)
- 사용자가 김강사 계정 로그인 후 DM 목록·채팅 UI 시각 검증

## 5. PR 3 — DM 나가기 (#2, A 정책)

### 정책: 각자 hide (A)
- 본인이 leave해도 상대방은 그대로 봄
- DM 메시지 history는 유지 (양쪽 권리 보호)
- 새 메시지 수신 시 자동 reactivate

### DB 변경
새 테이블 `dm_hides`:
```prisma
model DmHide {
  userId    String   @map("user_id")
  channelId String   @map("channel_id")
  hiddenAt  DateTime @default(now()) @map("hidden_at")
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  channel   Channel  @relation(fields: [channelId], references: [id], onDelete: Cascade)

  @@id([userId, channelId])
  @@index([userId])
  @@map("dm_hides")
}
```

비파괴적 추가 (Tier 2 자체 머지 가능).

### API
- `DELETE /api/v1/dm/{channelId}` — 본인 hide. body 없음.
- `POST /api/v1/dm/{channelId}/reactivate` — 명시 reactivate (자동 reactivate가 아니라 수동 원하는 경우 — 추후 사용. 본 PR에선 자동만)

### Auto-reactivate
- `apps/api/src/socket/chat-handler.ts`의 메시지 전송 시: receiver가 해당 channel에 DmHide 있으면 row 삭제 (reactivate)
- 또는 receiver의 DM 목록 query 시 새 메시지가 hide 시점 이후이면 hide row 자동 삭제

후자가 race-free + 단순. DM 목록 query (`/api/v1/dm` GET) 안에 cleanup 로직.

### UI
- 사이드바 DM 항목 hover 시 X 버튼 (#6 기어 아이콘과 같은 패턴)
- 클릭 시 confirm 모달 ("대화를 사이드바에서 숨길까요? 메시지는 보존되며, 새 메시지가 오면 다시 나타납니다.")
- 확인 시 DELETE 호출 → 사이드바에서 즉시 사라짐

### 별 spec/plan
PR 3은 별 spec(`2026-05-08-dm-leave-design.md`) + plan으로 분리. 본 spec에서는 정책·구조만 합의.

## 6. 작업 순서

1. **PR 1** (UI fixes) → main 머지 → deploy → 사용자 시각 검증
2. **PR 2** (시드 SQL) — 별 SQL 파일로 운영 적용 → 사용자가 김강사 계정으로 검증
3. **PR 3** (DM 나가기) — 별 spec/plan 작성 후 진행

## 7. Out of scope

- DM 다중 참가자 (group DM) — 현재 1:1만
- DM 메시지 검색 (이미 search route 존재, 별 PR)
- DM 알림 설정 (mute 등) — 백로그
- 클래스 페이지 라우팅 구조 변경 (#7은 현 라우트 placeholder만 보강)

## 8. 위험·완화

| 위험 | 완화 |
| --- | --- |
| #5 lastClassId가 사용자 의도와 어긋남 (예: 클래스 archive 됐는데 highlight) | DM 클릭 시 그 시점의 selectedClassId만 저장. archived 클래스 fallback 시 highlight 안 함 |
| #7 placeholder 디자인이 또 어색 | 사용자 검증에서 catch — 작은 fix 후속 가능 |
| #2 auto-reactivate race | DM 목록 query 안에 cleanup. 메시지 전송 path 안 건드림 |
| 시드 데이터가 운영 사용자 헷갈리게 함 | 김강사 한 명에게만. 다른 사용자 영향 0 |

## 9. Success criteria

### PR 1
- [ ] DM 0건 사용자 사이드바에 DM 섹션 안 보임
- [ ] DM 채널 진입 시 우측 상단 멤버 아이콘 안 보임
- [ ] DM 클릭해도 사이드바의 마지막 선택 클래스 highlight 유지
- [ ] 채널 hover 시 기어 아이콘 명확히 보임 (zinc-200 톤)
- [ ] 채널 0개 클래스 또는 loading 시 placeholder UI 노출

### PR 2
- [ ] 김강사 계정 로그인 → 사이드바 DM 섹션에 8명 노출
- [ ] DM 클릭 시 메시지 길이 분포대로 스크롤 동작
- [ ] UI 스크롤·정렬 사용자 시각 OK

### PR 3
- [ ] DM hover X 버튼 → 확인 → 사이드바에서 사라짐
- [ ] 상대방 화면엔 그대로 (메시지 보존)
- [ ] 새 메시지 받으면 자동 reactivate
