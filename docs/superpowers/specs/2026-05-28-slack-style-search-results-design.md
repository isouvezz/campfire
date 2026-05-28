# 슬랙식 검색 결과 화면 설계

> 작성: 2026-05-28 / 상태: 설계 확정(구현 대기)

## 배경 / 목표

현재 채팅 검색은 `SearchModal`(모달 오버레이)에서 검색어를 입력하면 300ms 디바운스로 **즉시 결과가 모달 안 드롭다운**에 나온다. 슬랙처럼 **입력 후 Enter를 누르면 채팅 영역이 검색 결과 화면으로 전환**되는 형태로 바꾼다. 라이브(타이핑 즉시) 검색을 제거하고, 결과를 본문 영역에 전체 화면으로 펼친다.

## 동작 (확정)

1. Cmd+K / 헤더 검색 버튼 / 모바일 검색 아이콘 → **모달(입력 전용)** 열림. 라이브 결과·필터·작성자 드롭다운 없음, 검색어 입력만.
2. Enter → 모달 닫힘 + AppShell `searchView` 상태 세팅 → **chat 콘텐츠 영역이 `SearchResultsView`로 전환**(ChatPanel 대신 렌더).
3. 결과 화면 상단: `🔍 "검색어" · N건` 제목 + **필터 바(채널/날짜 from·to/작성자/첨부 여부)** + 닫기 ✕. 필터 변경 시 즉시 재검색(offset 0부터).
4. 결과 리스트: 무한 스크롤 — 하단 근접 시 다음 페이지 로드.
5. 결과 클릭 → 기존 `onNavigate(channelId, messageId)`(해당 채널로 router.push + `targetMessageId` 하이라이트) 실행 + `searchView` 해제.
6. 종료: ✕ 클릭 / Esc / 사이드바에서 다른 채널 선택 → `searchView` 해제 → 원래 채널 뷰 복귀.

## 비목표 (YAGNI)

- 정렬 토글(관련도/최신순) — 현행 정렬 유지.
- 검색 히스토리 / 저장된 검색.
- 결과 화면 URL 라우팅 — **ephemeral 상태**로만 처리(브라우저 뒤로가기로 검색 복귀 불가, 채널 이동 시 자연 해제). 사용자 승인됨.
- 본문(메시지 리스트)이 아닌 다른 탭(화상 등)에서의 검색 진입 변경.

## 아키텍처

### 1. 상태 위치 (AppShell)

`AppShell`에 ephemeral 상태 추가:
```ts
const [searchView, setSearchView] = useState<{ query: string } | null>(null);
```
- chat 콘텐츠 div(현 AppShell:784–844, ChatPanel/placeholder 분기)에서 **`searchView` 활성 시 `<SearchResultsView>` 렌더**, 아니면 기존 ChatPanel/placeholder.
- `SearchModal`의 `onSearch(query)` → `setSearchView({ query }); setIsSearchOpen(false);`
- 채널 선택(`handleChannelSelect`)·DM 선택·멘션 네비 등 본문 전환 시 `setSearchView(null)`로 해제.

### 2. SearchModal 축소 (입력 전용)

기존 `SearchModal.tsx`에서 제거: 라이브 디바운스 검색(`search()`/`debounceRef`), 결과 state·렌더, 필터 UI(채널/날짜/작성자/첨부), 작성자 자동완성(`/api/v1/users/search`), 결과 키보드 네비(arrow/enter-over-results).

유지/변경:
- 검색어 입력 `<input>` + 검색 아이콘 + 닫기.
- **Enter** → `onSearch(query.trim())` (min 2자 미만이면 무시). prop `onNavigate` → `onSearch: (query: string) => void`로 교체.
- **Esc** → `onClose()`.
- 빈 입력 안내 문구(선택).

### 3. SearchResultsView (신규)

`apps/web/src/features/chat/components/SearchResultsView.tsx`

```ts
interface SearchResultsViewProps {
  query: string;
  classId: string | null;
  channels: { id: string; name: string }[];   // 필터 드롭다운 + (표시는 API channelName 사용)
  onNavigate: (channelId: string, messageId: string) => void;
  onClose: () => void;
}
```
내부:
- 필터 state(`SearchFilters`: channel/from/to/userId/hasAttachments) — 기존 모달의 필터 타입 재사용.
- 작성자 필터는 1차 구현에서 입력창 + `/api/v1/users/search` 자동완성 재사용(모달에서 이관) — 기능 동등.
- 결과 state `results: SearchResult[]`, `offset`, `hasMore`, `isLoading`, `error`.
- `query` 또는 필터 변경 시 offset 0으로 재검색(이전 결과 초기화).
- 무한 스크롤: 스크롤 컨테이너 onScroll에서 하단 근접(예: scrollBottom < 200px) & `hasMore` & !isLoading → 다음 offset fetch 후 결과 append(중복 id 제거).
- 헤더: `🔍 "{query}" · {results.length}건(+더 있으면 표기)`, 필터 바, 닫기 ✕(`onClose`).
- 결과 항목: 채널명(`#channelName`)·작성자·날짜·본문 2줄 클램프 + 용어 하이라이트(`buildSearchHighlightPattern`/`highlightTerms` 재사용). 클릭 → `onNavigate(channelId, id)`.
- 상태별 표시: 로딩(스피너/스켈레톤), 결과 0건 빈 상태, 에러 메시지.

### 4. 검색 API 페이지네이션

`apps/web/src/app/api/v1/search/route.ts`:
- 쿼리 파라미터 **`offset`**(정수, 기본 0) 추가. 기존 `limit`(기본 20, 최대 50) 유지.
- FTS·ILIKE 쿼리에 `OFFSET ${offset}` 추가, `LIMIT ${limit + 1}`로 조회 후 초과분으로 `hasMore` 판정(`hasMore = fetched > limit`, 반환은 앞 `limit`건만).
- 응답 형태: `{ data: SearchResult[], hasMore: boolean }`. 기존 `data` 형태·필터·접근제어(`getAccessibleChannelIds`)·deleted 제외 로직 불변.

**작성자명 매칭(확정):** 메인 검색어 `q`가 **메시지 내용 + 작성자 이름**을 동시 매칭한다.
- FTS 분기: 매칭 조건을
  `AND (to_tsvector('simple', m.content) @@ to_tsquery('simple', ${tsQuery}) OR to_tsvector('simple', u.name) @@ to_tsquery('simple', ${tsQuery}))`
  로 변경(내용 OR 작성자명).
- ILIKE 폴백: `AND (m.content ILIKE ${'%'+q+'%'} OR u.name ILIKE ${'%'+q+'%'})`.
- 작성자 **필터**(`userId`, 결과 화면 상단 필터 바)는 그대로 — 특정 작성자로 좁히는 용도. q의 작성자명 매칭과 별개로 공존.

### 5. 순수 함수 (단위테스트 대상)

기존 `apps/web/src/features/chat/components/_lib.ts`에 추가/확장(검색 헬퍼 일원화):
```ts
/** 다음 페이지 결과를 기존 결과에 병합, id 기준 중복 제거(순서 보존). 신규. */
export function mergeSearchResults(prev: SearchResult[], next: SearchResult[]): SearchResult[];

/** 기존 buildSearchQueryParams를 offset/limit 받도록 확장(시그니처 변경). */
export function buildSearchQueryParams(query: string, filters: SearchFilters, opts: { limit: number; offset: number }): string;
```
주의: 현행 `buildSearchQueryParams`는 limit만 받으므로 시그니처를 위와 같이 변경하고, 호출처(축소된 모달은 더 이상 호출 안 함 — `SearchResultsView`만 호출)를 일괄 갱신한다.

## 에러 / 엣지

- 빈/2자 미만 쿼리: Enter 무시(모달 유지).
- 결과 0건: "결과가 없습니다" 빈 상태.
- API 401/500: 결과 영역에 에러 문구 + 재시도 없음(1차).
- 필터로 결과 0건: 동일 빈 상태.
- searchView 활성 중 채널/탭 전환: searchView 해제(본문 복귀).
- 무한 스크롤 중복 호출 방지: `isLoading` 가드.

## 테스트

- `mergeSearchResults` 단위테스트: 빈+페이지1 / 페이지1+페이지2(중복 id 1건) → 중복 제거·순서 보존 / 완전 중복 → 변화 없음.
- `buildSearchQueryParams` 단위테스트: offset/limit 반영, 빈 필터 생략, 날짜·작성자·첨부 포함.
- API 페이지네이션: `hasMore` 판정(limit+1 방식) 동작 — 라우트 단위 또는 통합.
- 결과 화면 전환·무한스크롤·결과클릭 네비는 배포 후 chrome-devtools 런타임 검증.

## 성공 기준

- Cmd+K → 검색어 입력 → Enter → 채팅 영역이 결과 화면으로 전환(모달 닫힘).
- 결과 화면 상단 필터 변경 시 즉시 재검색.
- 결과 50건 초과 시 아래로 스크롤하면 추가 로딩.
- 결과 클릭 시 해당 채널로 이동 + 메시지 하이라이트, 검색 화면 해제.
- ✕/Esc/채널 전환 시 원래 채널 뷰 복귀.
- 라이브(타이핑 즉시) 결과는 더 이상 나오지 않음.
- 메인 검색어로 **작성자 이름**을 치면 그 작성자의 메시지가 결과에 나옴(내용 매칭과 함께).
- UI/UX는 슬랙 검색 결과 화면에 준함(상단 쿼리/건수 헤더 + 필터 바, 결과 항목에 채널·작성자·날짜·하이라이트, 무한 스크롤).
- `pnpm --filter @campfire/web typecheck/lint/test` 통과(순수 함수 단위테스트 포함).
