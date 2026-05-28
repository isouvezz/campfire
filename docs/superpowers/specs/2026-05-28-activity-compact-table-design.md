# 수강생 현황 — 조밀한 표 뷰

**날짜**: 2026-05-28
**상태**: 승인됨 (오너)
**브랜치**: `feat/activity-compact-table`

## 목표

클래스 설정 '수강생 현황'(activity 탭)을 카드 그리드에서 **조밀한 표(행) 뷰**로 전환해, 한 화면에 더 많은 수강생을 보이게 한다. 클래스당 50~100명을 가정한다.

## 결정 사항 (오너 합의)

1. 레이아웃: 멤버당 1행의 조밀한 표.
2. 정렬/검색: **정렬 가능한 컬럼 헤더 + 이름 검색창**.
3. 아바타: **작은 아바타(20px) + 상태점**.
4. 상태 메시지/이모지: **노출 안 함**.
5. 상단 **상태 요약 카운트**(온라인/자리비움/오프라인) 표시.
6. 데이터/API 변경 없음(기존 `/api/v1/classes/{id}/activity` 응답 그대로 사용).

## 레이아웃 / 컬럼

```
수강생 현황                          🟢 12  🟡 3  ⚫ 5   [🔍 이름 검색…]
─────────────────────────────────────────────────────────────────
수강생 ▾        현재 위치              오늘 누적 ▾   마지막 활동 ▾
─────────────────────────────────────────────────────────────────
🟢김민수 학생    📍 일반 채널 (12분째)   2시간 5분    방금
🟡이서연 학생    활동 없음              45분         8분 전
…  (한 화면에 20~40명)
```

- **수강생**: 작은 아바타(20px)+상태점 overlay, 이름, 역할 뱃지.
- **현재 위치**: 활성 dwell이면 `📍 라벨 (체류시간)`, 아니면 "활동 없음".
- **오늘 누적**: `activeMs` 한글 포맷.
- **마지막 활동**: `lastActivityAt` 상대시간.
- 모달 폭 초과 대비 `overflow-x-auto`(모바일 가로 스크롤 허용).

## 정렬 / 검색

- **정렬 가능한 컬럼 헤더**: 수강생(이름), 오늘 누적(activeMs), 마지막 활동(lastActivityAt), 상태(derivedStatus). 클릭 시 asc/desc 토글, `aria-sort` 반영.
- **기본 정렬**: 현행대로 상태순(자리비움>온라인>방해금지>오프라인)+이름 가나다순.
- **이름 검색창**: 클라이언트 필터, 한글 대소문자 무시, 입력 즉시 반영.
- **상태 요약 카운트**: 표시되는(필터 전) 멤버 기준 온라인/자리비움/오프라인 집계.

## 컴포넌트 구조

- `ClassActivityTab.tsx`: 데이터 fetch·소켓·realtime merge 로직 **그대로 유지**. 렌더만 카드 그리드 → 표로 교체. 검색어/정렬 상태(`useState`) 추가.
- **신규 `MemberActivityTable.tsx`**: 정렬·필터된 멤버 배열 + 정렬 상태 + 정렬 변경 콜백 + `now`를 받아 표를 렌더(presentational). 행은 내부 `MemberActivityRow`.
- `ClassActivityTab/_lib.ts` 확장:
  - `sortMembers(members, key, dir)` 로 일반화(`key`: `'status' | 'name' | 'activeMs' | 'lastActivityAt'`). 기존 status+name 정렬은 `key='status'` 기본값으로 보존.
  - `filterMembersByName(members, query)` 신규.
  - 카드에 있던 한글 포맷 헬퍼(`formatKoreanDuration`/`formatDwellElapsed`/`formatRelativeTimeKr`)를 여기로 **이관(단일 출처)**.
- **`CurrentLocationCard.tsx` + 테스트 제거**: 이 변경으로 orphan이 됨(이 탭에서만 사용 확인). 포맷 헬퍼는 `_lib.ts`로 이관해 보존.

## 실시간 / 성능

- 30초 자동 fetch + `dwell:update` 소켓 overlay **유지**.
- 현재 카드마다 1초 interval(체류/마지막활동 라벨 보간)을, 분 단위 표시에 맞춰 **표 레벨 단일 `now` 타이머(30초 tick)** 하나로 대체(타이머 수십~백 개 → 1개).

## 접근성 / 테스트

- 시맨틱 `<table>` + `<th scope="col">`, 정렬 헤더는 버튼 + `aria-sort`, 상태점 `aria-label`, 검색 input에 `label`.
- 테스트:
  - `_lib`: `sortMembers` 각 키·방향, `filterMembersByName`, 포맷 헬퍼.
  - `MemberActivityTable`: 행 렌더, 정렬 헤더 클릭 콜백, 검색 필터 반영(상위 상태), 빈 상태.

## 비범위 (Out of scope)

- `/activity` API·DTO 변경. 카드/목록 토글. 상태메시지 노출. 데이터 모델 변경.
