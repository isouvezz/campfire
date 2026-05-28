# 슬랙식 검색 결과 화면 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 채팅 검색을 슬랙처럼 — 검색어 입력 후 Enter 시 채팅 영역이 전체 검색 결과 화면으로 전환되고(라이브 드롭다운 제거), 필터·무한스크롤·작성자명 매칭을 지원한다.

**Architecture:** `SearchModal`을 입력 전용으로 축소하고, Enter 시 `AppShell`의 ephemeral `searchView` 상태를 세팅한다. chat 콘텐츠 영역은 `searchView` 활성 시 신규 `SearchResultsView`(필터 바 + 무한스크롤 결과)를 ChatPanel 대신 렌더한다. 검색 API에 `offset` 페이지네이션과 작성자명 매칭을 추가한다.

**Tech Stack:** Next.js 14 App Router, React, TypeScript, Tailwind, PostgreSQL FTS(raw SQL via Prisma), vitest.

**Spec:** `docs/superpowers/specs/2026-05-28-slack-style-search-results-design.md`

---

## 파일 구조

- **Modify** `apps/web/src/app/api/v1/search/route.ts` — `offset` 페이지네이션, `hasMore`, 작성자명(`u.name`) 매칭.
- **Modify** `apps/web/src/features/chat/components/_lib.ts` — `SearchResult` 타입, `SEARCH_PAGE_SIZE` 상수, `buildSearchQueryParams`에 `{limit,offset}` opts 추가, `mergeSearchResults` 순수 함수.
- **Modify** `apps/web/src/features/chat/components/_lib.test.ts` — `mergeSearchResults`·`buildSearchQueryParams` 단위테스트.
- **Create** `apps/web/src/features/chat/components/SearchResultsView.tsx` — 검색 결과 화면(헤더+필터바+무한스크롤 리스트).
- **Modify** `apps/web/src/features/chat/components/SearchModal.tsx` — 입력 전용으로 축소.
- **Modify** `apps/web/src/components/layout/AppShell.tsx` — `searchView` 상태, 렌더 스왑, 모달 `onSearch` 배선, 네비 시 해제.

각 Task는 독립 커밋. 단위테스트가 가능한 순수 로직(Task 2)은 TDD. 컴포넌트/라우트는 완전한 코드 제공 + typecheck/lint 검증, 런타임 동작은 배포 후 chrome-devtools.

---

## Task 1: 검색 API — 작성자명 매칭 + offset 페이지네이션

**Files:**
- Modify: `apps/web/src/app/api/v1/search/route.ts`

이 Task는 raw SQL + DB 의존이라 단위테스트 대신 코드 정확성 + typecheck로 검증한다. 동작은 배포 후 런타임 확인.

- [ ] **Step 1: `offset` 파싱 추가**

`route.ts`의 `limit` 파싱 줄 바로 아래에 추가:

```ts
  const limit = Math.min(parseInt(req.nextUrl.searchParams.get('limit') ?? '20', 10) || 20, 50);
  const offset = Math.max(parseInt(req.nextUrl.searchParams.get('offset') ?? '0', 10) || 0, 0);
```

- [ ] **Step 2: 접근 채널 0개 early-return에 `hasMore` 추가**

```ts
  if (accessibleChannelIds.length === 0) {
    return NextResponse.json({ data: [], hasMore: false });
  }
```

- [ ] **Step 3: FTS 분기 — 작성자명 OR 매칭 + LIMIT+1 + OFFSET**

`if (tsQuery) { try { ... }` 안의 `$queryRaw` 블록을 아래로 교체(매칭 조건에 `u.name` 추가, `LIMIT ${limit + 1} OFFSET ${offset}`):

```ts
      const rows = await prisma.$queryRaw<SearchResultRow[]>`
        SELECT m.id, m.channel_id, m.user_id, m.content, m.created_at,
               u.name AS user_name, c.name AS channel_name
        FROM messages m
        JOIN users u ON u.id = m.user_id
        JOIN channels c ON c.id = m.channel_id
        WHERE m.deleted_at IS NULL
          AND m.channel_id = ANY(${accessibleChannelIds})
          ${channelId ? Prisma.sql`AND m.channel_id = ${channelId}` : Prisma.empty}
          ${userId ? Prisma.sql`AND m.user_id = ${userId}` : Prisma.empty}
          ${fromFilter}
          ${toFilter}
          ${attachmentFilter}
          AND (
            to_tsvector('simple', m.content) @@ to_tsquery('simple', ${tsQuery})
            OR to_tsvector('simple', u.name) @@ to_tsquery('simple', ${tsQuery})
          )
        ORDER BY m.created_at DESC
        LIMIT ${limit + 1} OFFSET ${offset}
      `;
```

- [ ] **Step 4: 응답 조립 — slice + hasMore (FTS 분기와 공통)**

현재 `data = rows.map(...)` (FTS 성공), `catch` 폴백, `else` 폴백이 각각 `data`에 할당한다. 이를 **`rawData`(최대 limit+1건)** 로 받도록 변경하고 마지막에 공통 slice/hasMore를 적용한다.

FTS 성공 매핑을 `rawData` 변수로:

```ts
  let rawData: { id: string; channelId: string; channelName: string; userId: string; userName: string; content: string; createdAt: string }[];

  if (tsQuery) {
    try {
      const rows = await prisma.$queryRaw<SearchResultRow[]>`...Step 3 쿼리...`;
      rawData = rows.map((r) => ({
        id: r.id, channelId: r.channel_id, channelName: r.channel_name,
        userId: r.user_id, userName: r.user_name, content: r.content,
        createdAt: r.created_at.toISOString(),
      }));
    } catch {
      rawData = await searchWithLike(q, accessibleChannelIds, channelId, userId, validFrom, validTo, hasAttachments, limit, offset);
    }
  } else {
    rawData = await searchWithLike(q, accessibleChannelIds, channelId, userId, validFrom, validTo, hasAttachments, limit, offset);
  }

  const hasMore = rawData.length > limit;
  return NextResponse.json({ data: rawData.slice(0, limit), hasMore });
```

(기존 `let data: {...}[];` 선언과 `return NextResponse.json({ data });`는 위 코드로 대체되므로 제거.)

- [ ] **Step 5: ILIKE 폴백 — `offset` 인자 + 작성자명 OR + LIMIT+1**

`searchWithLike` 시그니처에 `offset: number` 추가하고 쿼리를 교체:

```ts
async function searchWithLike(
  q: string,
  channelIds: string[],
  channelId: string | null,
  userId: string | null,
  fromDate: Date | null,
  toDate: Date | null,
  hasAttachments: boolean,
  limit: number,
  offset: number,
) {
  const fromFilter = fromDate ? Prisma.sql`AND m.created_at >= ${fromDate}` : Prisma.empty;
  const toFilter = toDate ? Prisma.sql`AND m.created_at <= ${toDate}` : Prisma.empty;
  const attachmentFilter = hasAttachments
    ? Prisma.sql`AND EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id)`
    : Prisma.empty;

  const rows = await prisma.$queryRaw<SearchResultRow[]>`
    SELECT m.id, m.channel_id, m.user_id, m.content, m.created_at,
           u.name AS user_name, c.name AS channel_name
    FROM messages m
    JOIN users u ON u.id = m.user_id
    JOIN channels c ON c.id = m.channel_id
    WHERE m.deleted_at IS NULL
      AND m.channel_id = ANY(${channelIds})
      ${channelId ? Prisma.sql`AND m.channel_id = ${channelId}` : Prisma.empty}
      ${userId ? Prisma.sql`AND m.user_id = ${userId}` : Prisma.empty}
      ${fromFilter}
      ${toFilter}
      ${attachmentFilter}
      AND (m.content ILIKE ${'%' + q + '%'} OR u.name ILIKE ${'%' + q + '%'})
    ORDER BY m.created_at DESC
    LIMIT ${limit + 1} OFFSET ${offset}
  `;

  return rows.map((r) => ({
    id: r.id, channelId: r.channel_id, channelName: r.channel_name,
    userId: r.user_id, userName: r.user_name, content: r.content,
    createdAt: r.created_at.toISOString(),
  }));
}
```

- [ ] **Step 6: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/app/api/v1/search/route.ts
git commit -m "feat(search): 검색 API 작성자명 매칭·offset 페이지네이션 추가"
```

---

## Task 2: _lib 순수 함수 (TDD) — SearchResult 타입, buildSearchQueryParams opts, mergeSearchResults

**Files:**
- Modify: `apps/web/src/features/chat/components/_lib.ts`
- Test: `apps/web/src/features/chat/components/_lib.test.ts`

- [ ] **Step 1: 실패하는 테스트 작성**

`_lib.test.ts` 끝에 추가(상단 import에 `mergeSearchResults`, `SEARCH_PAGE_SIZE`, `type SearchResult` 추가 — 기존 import 구문에 합치기):

```ts
import {
  // ...기존 import 유지...
  buildSearchQueryParams,
  mergeSearchResults,
  SEARCH_PAGE_SIZE,
  type SearchResult,
} from './_lib';

describe('mergeSearchResults', () => {
  const r = (id: string): SearchResult => ({
    id, channelId: 'c1', channelName: 'general', userId: 'u1', userName: '홍길동',
    content: 'hi', createdAt: '2026-05-28T00:00:00.000Z',
  });

  it('빈 prev에 next 추가', () => {
    expect(mergeSearchResults([], [r('a'), r('b')]).map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('중복 id 제거하고 순서 보존', () => {
    const merged = mergeSearchResults([r('a'), r('b')], [r('b'), r('c')]);
    expect(merged.map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('완전 중복이면 변화 없음', () => {
    const merged = mergeSearchResults([r('a'), r('b')], [r('a'), r('b')]);
    expect(merged.map((x) => x.id)).toEqual(['a', 'b']);
  });
});

describe('buildSearchQueryParams opts', () => {
  const filters = { channel: '', from: '', to: '', hasAttachments: false, userId: '' };

  it('opts 없으면 limit/offset 미포함 (기존 동작)', () => {
    const p = buildSearchQueryParams('hello', filters);
    expect(p.get('q')).toBe('hello');
    expect(p.has('limit')).toBe(false);
    expect(p.has('offset')).toBe(false);
  });

  it('limit/offset 반영', () => {
    const p = buildSearchQueryParams('hello', filters, { limit: 30, offset: 60 });
    expect(p.get('limit')).toBe('30');
    expect(p.get('offset')).toBe('60');
  });

  it('offset 0이면 offset 미포함', () => {
    const p = buildSearchQueryParams('hello', filters, { limit: 30, offset: 0 });
    expect(p.get('limit')).toBe('30');
    expect(p.has('offset')).toBe(false);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test _lib`
Expected: FAIL — `mergeSearchResults`/`SEARCH_PAGE_SIZE`/`SearchResult` not exported, `buildSearchQueryParams` opts 인자 미지원.

- [ ] **Step 3: `_lib.ts` 구현**

`_lib.ts`의 `SearchFilters` 인터페이스 위(또는 검색 헬퍼 영역)에 `SearchResult` 타입과 페이지 크기 상수 추가:

```ts
/** 검색 결과 1건 — API 응답 `data[]` 형태. SearchModal/SearchResultsView 공용. */
export interface SearchResult {
  id: string;
  channelId: string;
  channelName: string;
  userId: string;
  userName: string;
  content: string;
  createdAt: string;
}

/** 검색 결과 화면 페이지당 로드 건수(무한 스크롤). */
export const SEARCH_PAGE_SIZE = 30;
```

`buildSearchQueryParams`를 opts 지원으로 교체(기존 호출 `buildSearchQueryParams(q, f)`도 그대로 컴파일되도록 opts 선택):

```ts
export function buildSearchQueryParams(
  query: string,
  filters: SearchFilters,
  opts: { limit?: number; offset?: number } = {},
): URLSearchParams {
  const params = new URLSearchParams({ q: query });
  if (filters.channel) params.set('channelId', filters.channel);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', `${filters.to}${SEARCH_TO_END_OF_DAY_SUFFIX}`);
  if (filters.hasAttachments) params.set('hasAttachments', 'true');
  if (filters.userId) params.set('userId', filters.userId);
  if (opts.limit != null) params.set('limit', String(opts.limit));
  if (opts.offset) params.set('offset', String(opts.offset));
  return params;
}
```

`_lib.ts` 끝부분(또는 검색 헬퍼 근처)에 `mergeSearchResults` 추가:

```ts
/** 다음 페이지 검색 결과를 기존 결과에 append, id 기준 중복 제거(순서 보존). */
export function mergeSearchResults(prev: SearchResult[], next: SearchResult[]): SearchResult[] {
  const seen = new Set(prev.map((x) => x.id));
  const merged = [...prev];
  for (const item of next) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test _lib`
Expected: PASS (신규 + 기존 테스트 모두).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/chat/components/_lib.ts apps/web/src/features/chat/components/_lib.test.ts
git commit -m "feat(search): _lib에 SearchResult·mergeSearchResults·페이지네이션 파라미터 추가"
```

---

## Task 3: SearchResultsView 컴포넌트 (신규)

**Files:**
- Create: `apps/web/src/features/chat/components/SearchResultsView.tsx`

검색 결과 전체 화면. 헤더(쿼리/건수/닫기) + 필터 바(채널/날짜/작성자/첨부) + 무한스크롤 결과 리스트. 슬랙풍 다크 UI.

- [ ] **Step 1: 컴포넌트 작성**

```tsx
'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import {
  DEFAULT_SEARCH_FILTERS,
  SEARCH_PAGE_SIZE,
  buildSearchHighlightPattern,
  buildSearchQueryParams,
  formatSearchResultDate,
  mergeSearchResults,
  type SearchFilters,
  type SearchResult,
} from './_lib';

interface UserSuggestion {
  id: string;
  name: string;
}

interface SearchResultsViewProps {
  query: string;
  classId: string | null;
  channels?: { id: string; name: string }[];
  onNavigate: (channelId: string, messageId: string) => void;
  onClose: () => void;
}

function highlightTerms(content: string, pattern: RegExp | null): ReactNode {
  if (!pattern) return content;
  const parts = content.split(pattern);
  return parts.map((part, i) =>
    pattern.test(part)
      ? <mark key={i} className="rounded bg-orange-500/30 px-0.5 text-orange-100">{part}</mark>
      : <span key={i}>{part}</span>,
  );
}

export function SearchResultsView({ query, classId, channels, onNavigate, onClose }: SearchResultsViewProps) {
  const [filters, setFilters] = useState<SearchFilters>(DEFAULT_SEARCH_FILTERS);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(false);

  // 작성자 필터 자동완성
  const [authorQuery, setAuthorQuery] = useState('');
  const [authorSuggestions, setAuthorSuggestions] = useState<UserSuggestion[]>([]);
  const [selectedAuthorName, setSelectedAuthorName] = useState('');
  const [showAuthorDropdown, setShowAuthorDropdown] = useState(false);
  const authorDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const authorAbortRef = useRef<AbortController | null>(null);

  const highlightPattern = useMemo(() => buildSearchHighlightPattern(query), [query]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const offsetRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  // offset 0 재검색 (query/filters 변경 시) 또는 다음 페이지(append=true)
  const runSearch = useCallback(async (append: boolean) => {
    if (query.trim().length < 2) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const offset = append ? offsetRef.current : 0;
    setIsLoading(true);
    setError(false);
    try {
      const params = buildSearchQueryParams(query, filters, { limit: SEARCH_PAGE_SIZE, offset });
      const res = await fetch(`/api/v1/search?${params}`, { signal: controller.signal });
      if (!res.ok) { setError(true); return; }
      const json = await res.json() as { data: SearchResult[]; hasMore: boolean };
      offsetRef.current = offset + json.data.length;
      setHasMore(json.hasMore);
      setResults((prev) => (append ? mergeSearchResults(prev, json.data) : json.data));
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      setError(true);
    } finally {
      if (!controller.signal.aborted) setIsLoading(false);
    }
  }, [query, filters]);

  // query 또는 filters 변경 → offset 0부터 재검색
  useEffect(() => {
    offsetRef.current = 0;
    void runSearch(false);
    return () => abortRef.current?.abort();
  }, [runSearch]);

  // 무한 스크롤
  function handleScroll() {
    const el = scrollRef.current;
    if (!el || isLoading || !hasMore) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 200) {
      void runSearch(true);
    }
  }

  function updateFilter<K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) {
    setFilters((f) => ({ ...f, [key]: value }));
  }

  async function fetchAuthorSuggestions(q: string) {
    if (!q.trim() || !classId) { setAuthorSuggestions([]); setShowAuthorDropdown(false); return; }
    authorAbortRef.current?.abort();
    const controller = new AbortController();
    authorAbortRef.current = controller;
    try {
      const params = new URLSearchParams({ q, classId });
      const res = await fetch(`/api/v1/users/search?${params}`, { signal: controller.signal });
      if (res.ok) {
        const json = await res.json() as { data: UserSuggestion[] } | UserSuggestion[];
        const list = Array.isArray(json) ? json : json.data;
        setAuthorSuggestions(list);
        setShowAuthorDropdown(list.length > 0);
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
    }
  }

  function handleAuthorQueryChange(value: string) {
    setAuthorQuery(value);
    if (authorDebounceRef.current) clearTimeout(authorDebounceRef.current);
    authorDebounceRef.current = setTimeout(() => fetchAuthorSuggestions(value), 200);
  }

  function selectAuthor(user: UserSuggestion) {
    setSelectedAuthorName(user.name);
    setAuthorQuery('');
    setAuthorSuggestions([]);
    setShowAuthorDropdown(false);
    updateFilter('userId', user.id);
  }

  function clearAuthor() {
    setSelectedAuthorName('');
    setAuthorQuery('');
    updateFilter('userId', '');
  }

  return (
    <div className="flex h-full flex-col bg-[#313338]">
      {/* 헤더 */}
      <div className="flex items-center gap-2 border-b border-[#202225] px-4 py-3">
        <Search size={18} className="shrink-0 text-zinc-400" />
        <div className="min-w-0 flex-1">
          <span className="text-sm font-semibold text-white">&ldquo;{query}&rdquo;</span>
          <span className="ml-2 text-xs text-zinc-500">
            검색 결과 {results.length}건{hasMore ? '+' : ''}
          </span>
        </div>
        <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-700 hover:text-white" aria-label="검색 닫기">
          <X size={18} />
        </button>
      </div>

      {/* 필터 바 */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#202225]/60 px-4 py-2">
        <select
          value={filters.channel}
          onChange={(e) => updateFilter('channel', e.target.value)}
          className="rounded bg-zinc-800 px-2 py-1 text-[12px] text-zinc-300 focus:outline-none"
        >
          <option value="">전체 채널</option>
          {channels?.map((ch) => <option key={ch.id} value={ch.id}>{ch.name}</option>)}
        </select>
        <input
          type="date"
          value={filters.from}
          onChange={(e) => updateFilter('from', e.target.value)}
          className="rounded bg-zinc-800 px-2 py-1 text-[12px] text-zinc-300 focus:outline-none"
          aria-label="시작일"
        />
        <span className="text-[12px] text-zinc-600">~</span>
        <input
          type="date"
          value={filters.to}
          onChange={(e) => updateFilter('to', e.target.value)}
          className="rounded bg-zinc-800 px-2 py-1 text-[12px] text-zinc-300 focus:outline-none"
          aria-label="종료일"
        />
        {/* 작성자 필터 */}
        {classId && (
          <div className="relative">
            {selectedAuthorName ? (
              <div className="flex items-center gap-1 rounded bg-zinc-800 px-2 py-1 text-[12px] text-zinc-300">
                <span>작성자: {selectedAuthorName}</span>
                <button type="button" onClick={clearAuthor} className="text-zinc-500 hover:text-zinc-200" aria-label="작성자 필터 해제">
                  <X size={12} />
                </button>
              </div>
            ) : (
              <input
                type="text"
                value={authorQuery}
                onChange={(e) => handleAuthorQueryChange(e.target.value)}
                onBlur={() => setTimeout(() => setShowAuthorDropdown(false), 150)}
                placeholder="작성자..."
                className="w-28 rounded bg-zinc-800 px-2 py-1 text-[12px] text-zinc-300 placeholder-zinc-600 focus:outline-none"
              />
            )}
            {showAuthorDropdown && (
              <div className="absolute left-0 top-full z-10 mt-0.5 min-w-[140px] rounded border border-[#202225] bg-[#2b2d31] shadow-lg">
                {authorSuggestions.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onMouseDown={() => selectAuthor(u)}
                    className="block w-full px-3 py-1.5 text-left text-[12px] text-zinc-300 hover:bg-zinc-700"
                  >
                    {u.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <label className="flex items-center gap-1.5 text-[12px] text-zinc-300">
          <input
            type="checkbox"
            checked={filters.hasAttachments}
            onChange={(e) => updateFilter('hasAttachments', e.target.checked)}
            className="rounded border-zinc-600 bg-zinc-800"
          />
          <span>첨부만</span>
        </label>
      </div>

      {/* 결과 리스트 */}
      <div ref={scrollRef} onScroll={handleScroll} className="min-h-0 flex-1 overflow-y-auto">
        {error && (
          <div className="flex flex-col items-center justify-center py-16 text-zinc-500">
            <p className="text-sm font-medium text-red-400">검색에 실패했습니다. 다시 시도해 주세요.</p>
          </div>
        )}
        {!error && results.length === 0 && !isLoading && (
          <div className="flex flex-col items-center justify-center py-16 text-zinc-500">
            <Search size={32} className="mb-3 opacity-30" />
            <p className="text-sm font-medium">검색 결과가 없습니다</p>
            <p className="mt-1 text-xs text-zinc-600">다른 키워드나 필터로 검색해 보세요</p>
          </div>
        )}
        {results.map((r) => (
          <button
            key={r.id}
            onClick={() => onNavigate(r.channelId, r.id)}
            className="block w-full border-b border-[#202225]/50 px-4 py-3 text-left transition-colors hover:bg-[#35373c]"
          >
            <div className="flex items-center gap-2 text-[11px] text-zinc-500">
              <span className="font-medium text-zinc-400">#{r.channelName}</span>
              <span>·</span>
              <span>{r.userName}</span>
              <span>·</span>
              <span>{formatSearchResultDate(r.createdAt)}</span>
            </div>
            <div className="mt-0.5 line-clamp-2 text-sm text-zinc-300">{highlightTerms(r.content, highlightPattern)}</div>
          </button>
        ))}
        {isLoading && (
          <div className="flex items-center justify-center gap-2 py-6 text-sm text-zinc-500">
            <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
              <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" />
            </svg>
            불러오는 중...
          </div>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/chat/components/SearchResultsView.tsx`
Expected: exit 0, lint 출력 없음.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/features/chat/components/SearchResultsView.tsx
git commit -m "feat(search): 검색 결과 화면 SearchResultsView 컴포넌트 추가"
```

---

## Task 4: SearchModal 입력 전용 축소

**Files:**
- Modify: `apps/web/src/features/chat/components/SearchModal.tsx`

라이브 검색·결과·필터·작성자드롭다운·결과 키보드네비를 제거하고, 검색어 입력 + Enter→`onSearch` + Esc→닫기만 남긴다.

- [ ] **Step 1: 컴포넌트 전체 교체**

`SearchModal.tsx` 전체를 아래로 교체:

```tsx
'use client';

import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { MIN_SEARCH_QUERY_LENGTH } from './_lib';

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Enter 시 검색 실행 — 결과는 채팅 영역(SearchResultsView)에서 표시. */
  onSearch: (query: string) => void;
}

export function SearchModal({ isOpen, onClose, onSearch }: SearchModalProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      previousFocusRef.current = document.activeElement as HTMLElement;
      inputRef.current?.focus();
      setQuery('');
    } else {
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    }
  }, [isOpen]);

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'Enter') {
      const q = query.trim();
      if (q.length >= MIN_SEARCH_QUERY_LENGTH) {
        onSearch(q);
      }
    }
  }

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/60" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label="메시지 검색" className="fixed left-1/2 top-[max(1rem,8vh)] z-50 flex w-full max-w-lg -translate-x-1/2 animate-fade-in flex-col rounded-xl border border-[#202225] bg-[#313338] shadow-2xl">
        <div className="flex items-center gap-2 px-4 py-3">
          <Search size={18} className="text-zinc-500" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="메시지·작성자 검색 후 Enter..."
            className="flex-1 bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none"
            onKeyDown={handleKeyDown}
          />
          <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-500 hover:text-white" aria-label="닫기">
            <X size={16} />
          </button>
        </div>
        <div className="border-t border-[#202225] px-4 py-2 text-[10px] text-zinc-600">
          Enter 검색 · ESC 닫기 · 최소 {MIN_SEARCH_QUERY_LENGTH}글자 입력
        </div>
      </div>
    </>
  );
}
```

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: **AppShell이 아직 `onNavigate`/`channels`를 넘기고 `onSearch`를 안 넘기므로 타입 에러 발생** — Task 5에서 해소. (이 Task 단독 typecheck는 AppShell 에러가 남는다. 커밋은 진행하되 Task 5와 연속 실행.)

> 주의: Task 4와 Task 5는 한 묶음으로 연속 실행한다(중간 typecheck는 AppShell prop 불일치로 실패하는 게 정상).

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/features/chat/components/SearchModal.tsx
git commit -m "refactor(search): SearchModal을 입력 전용으로 축소"
```

---

## Task 5: AppShell 배선 — searchView 상태·렌더 스왑·네비 해제

**Files:**
- Modify: `apps/web/src/components/layout/AppShell.tsx`

- [ ] **Step 1: import + 상태 추가**

`AppShell.tsx` 상단 import에 추가:

```ts
import { SearchResultsView } from '@/features/chat/components/SearchResultsView';
```

`const [isSearchOpen, setIsSearchOpen] = useState(false);` 아래에 추가:

```ts
const [searchView, setSearchView] = useState<{ query: string } | null>(null);
```

- [ ] **Step 2: chat 콘텐츠 렌더 스왑**

현재 chat 콘텐츠 분기(`{selectedClassId && !selectedChannel && (...) ? <ClassEmptyPlaceholder/> : <ChatPanel .../>}`, AppShell:784–843)를 `searchView` 우선 분기로 감싼다. 분기 전체를 아래로 교체:

```tsx
            {searchView ? (
              <SearchResultsView
                query={searchView.query}
                classId={selectedClassId}
                channels={searchableChannels}
                onNavigate={(channelId, messageId) => {
                  const ch = channels.find((c) => c.id === channelId);
                  if (ch) {
                    router.push(`/c/${ch.classId || selectedClassId}/chat/${channelId}`);
                  } else if (selectedClassId) {
                    router.push(`/c/${selectedClassId}/dm/${channelId}`);
                  } else {
                    router.push(`/dm/${channelId}`);
                  }
                  setTargetMessageId(messageId);
                  setSearchView(null);
                }}
                onClose={() => setSearchView(null)}
              />
            ) : selectedClassId && !selectedChannel && (params.channelId === '_' || params.channelId === undefined) ? (
              <ClassEmptyPlaceholder
                classId={selectedClassId}
                className={classes.find((c) => c.classId === selectedClassId)?.className}
                classDescription={classes.find((c) => c.classId === selectedClassId)?.description}
                channelCount={channels.filter((ch) => ch.type !== 'DM' && ch.type !== 'VOICE').length}
                canManage={session?.user?.role === 'ADMIN' || isManagementRole(currentClassRole)}
                onCreateChannel={() => window.dispatchEvent(new Event('open-create-channel-modal'))}
              />
            ) : (
              <ChatPanel
                /* ...기존 ChatPanel props 전부 유지... */
              />
            )}
```

(주의: `<ChatPanel .../>`의 기존 props는 변경 없이 그대로 둔다. 위는 분기 구조만 보여준 것.)

- [ ] **Step 3: SearchModal 배선 교체 (onNavigate → onSearch)**

AppShell의 `<SearchModal .../>`(AppShell:893–910)를 아래로 교체:

```tsx
      <SearchModal
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        onSearch={(q) => {
          setSearchView({ query: q });
          setIsSearchOpen(false);
        }}
      />
```

(`channels`/`onNavigate` prop 제거 — 축소된 모달은 받지 않음.)

- [ ] **Step 4: 채널 전환 시 searchView 해제**

채널 선택 핸들러 `handleChannelSelect`와 DM 선택 핸들러 `handleDmSelect` 본문 시작부에 `setSearchView(null);`를 추가한다. 두 함수 위치는 `grep -n "const handleChannelSelect\|const handleDmSelect" apps/web/src/components/layout/AppShell.tsx`로 확인. 예:

```ts
  const handleChannelSelect = (ch: ChannelDto) => {
    setSearchView(null);
    // ...기존 본문...
  };
```

- [ ] **Step 5: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/components/layout/AppShell.tsx src/features/chat/components/SearchModal.tsx`
Expected: exit 0, lint 출력 없음. (Task 4의 prop 불일치가 여기서 해소됨.)

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(search): 검색 결과 화면 배선 — searchView 상태·렌더 스왑·네비 해제"
```

---

## Task 6: 전체 검증

**Files:** 없음(검증 전용).

- [ ] **Step 1: 전체 verify**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test && pnpm --filter @campfire/web lint`
Expected: typecheck exit 0, 모든 테스트 통과(`_lib` 검색 테스트 포함), lint 0.

- [ ] **Step 2: 미사용 export 정리 확인**

축소된 `SearchModal`이 더 이상 쓰지 않게 된 `_lib` 심볼(`SEARCH_DEBOUNCE_MS`, `DEFAULT_SEARCH_FILTERS`, `hasAdvancedSearchFilter`)이 다른 곳에서 쓰이는지 확인:

Run: `grep -rn "SEARCH_DEBOUNCE_MS\|hasAdvancedSearchFilter" apps/web/src --include=*.ts*`
- `SearchResultsView`/다른 곳에서 안 쓰면 그대로 둔다(다른 코드가 import할 수 있으므로 **삭제하지 않음** — 본 작업이 만든 orphan만 정리). lint의 no-unused로 잡히면 해당 파일에서만 제거.

- [ ] **Step 3: 런타임 검증(배포 후, chrome-devtools)**

배포 후 운영(campfire.likelion.net, cls-backend-5)에서:
1. Cmd+K → 검색어 입력 → Enter → 채팅 영역이 결과 화면으로 전환(모달 닫힘).
2. 작성자 이름으로 검색 → 해당 작성자 메시지 노출.
3. 결과 30건 초과 시 아래 스크롤 → 추가 로딩.
4. 상단 필터(채널/날짜/작성자/첨부) 변경 → 즉시 재검색.
5. 결과 클릭 → 해당 채널 이동 + 메시지 하이라이트 + 검색 화면 해제.
6. ✕/사이드바 채널 클릭 → 원래 채널 뷰 복귀.

---

## 자체 점검 결과

- **Spec 커버리지**: 모달 축소(T4)·결과 화면(T3)·필터 이관(T3)·무한스크롤(T3+API offset T1)·작성자명 매칭(T1)·ephemeral 상태/네비 해제(T5)·순수함수 테스트(T2) — 전 항목 매핑됨.
- **타입 일관성**: `SearchResult`는 T2에서 `_lib.ts`로 단일 정의, T3가 import. `buildSearchQueryParams(q,f,{limit,offset})` 시그니처 T2 정의 ↔ T3 호출 일치. `onSearch(query)` prop T4 정의 ↔ T5 배선 일치.
- **빌드 그린 순서**: T4 단독은 AppShell prop 불일치로 typecheck 실패 → T4·T5 연속 실행으로 해소(플랜에 명시).
