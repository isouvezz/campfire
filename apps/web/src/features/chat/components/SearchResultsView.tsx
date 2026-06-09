'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { mentionLinksToPlainText } from '@campfire/shared';
import { AvatarWithStatus } from '@/components/ui/AvatarWithStatus';
import {
  DEFAULT_SEARCH_FILTERS,
  MIN_SEARCH_QUERY_LENGTH,
  SEARCH_PAGE_SIZE,
  buildSearchHighlightPattern,
  buildSearchQueryParams,
  formatSearchResultDateTime,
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
  onNavigate: (target: { channelId: string; messageId: string; parentMessageId?: string; classId: string | null; isDirectMessage: boolean }) => void;
  onClose: () => void;
}

function highlightTerms(content: string, pattern: RegExp | null): ReactNode {
  if (!pattern) return content;
  const parts = content.split(pattern);
  return parts.map((part, i) =>
    i % 2 === 1
      ? <mark key={i} className="rounded bg-orange-500/30 px-0.5 text-orange-900 dark:text-orange-100">{part}</mark>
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
  const isLoadingRef = useRef(false);

  // offset 0 재검색 (query/filters 변경 시) 또는 다음 페이지(append=true)
  const runSearch = useCallback(async (append: boolean) => {
    if (query.trim().length < MIN_SEARCH_QUERY_LENGTH) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const offset = append ? offsetRef.current : 0;
    isLoadingRef.current = true;
    setIsLoading(true);
    setError(false);
    try {
      const params = buildSearchQueryParams(query, filters, { limit: SEARCH_PAGE_SIZE, offset, classId });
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
      isLoadingRef.current = false;
      if (!controller.signal.aborted) setIsLoading(false);
    }
  }, [query, filters, classId]);

  // query 또는 filters 변경 → offset 0부터 재검색
  useEffect(() => {
    offsetRef.current = 0;
    void runSearch(false);
    return () => abortRef.current?.abort();
  }, [runSearch]);

  // 작성자 자동완성 debounce/abort 정리 (언마운트)
  useEffect(() => {
    return () => {
      if (authorDebounceRef.current) clearTimeout(authorDebounceRef.current);
      authorAbortRef.current?.abort();
    };
  }, []);

  // 무한 스크롤
  function handleScroll() {
    const el = scrollRef.current;
    if (!el || isLoadingRef.current || !hasMore) return;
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
    <div className="flex h-full flex-col bg-canvas">
      {/* 헤더 */}
      <div className="flex items-center gap-2 border-b border-border-strong px-4 py-3">
        <Search size={18} className="shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <span className="text-sm font-semibold text-foreground-strong">&ldquo;{query}&rdquo;</span>
          <span className="ml-2 text-xs text-subtle-foreground">
            검색 결과 {results.length}건{hasMore ? '+' : ''}
          </span>
        </div>
        <button onClick={onClose} className="rounded-lg p-1.5 text-muted-foreground hover:bg-control hover:text-foreground-strong" aria-label="검색 닫기">
          <X size={18} />
        </button>
      </div>

      {/* 필터 바 */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border-strong/60 px-4 py-2">
        <select
          value={filters.channel}
          onChange={(e) => updateFilter('channel', e.target.value)}
          className="rounded bg-hover px-2 py-1 text-[12px] text-hover-foreground focus:outline-none"
        >
          <option value="">전체 채널</option>
          {channels?.map((ch) => <option key={ch.id} value={ch.id}>{ch.name}</option>)}
        </select>
        <input
          type="date"
          value={filters.from}
          onChange={(e) => updateFilter('from', e.target.value)}
          className="rounded bg-hover px-2 py-1 text-[12px] text-hover-foreground focus:outline-none"
          aria-label="시작일"
        />
        <span className="text-[12px] text-faint-foreground">~</span>
        <input
          type="date"
          value={filters.to}
          onChange={(e) => updateFilter('to', e.target.value)}
          className="rounded bg-hover px-2 py-1 text-[12px] text-hover-foreground focus:outline-none"
          aria-label="종료일"
        />
        {/* 작성자 필터 */}
        {classId && (
          <div className="relative">
            {selectedAuthorName ? (
              <div className="flex items-center gap-1 rounded bg-hover px-2 py-1 text-[12px] text-hover-foreground">
                <span>작성자: {selectedAuthorName}</span>
                <button type="button" onClick={clearAuthor} className="text-subtle-foreground hover:text-foreground-bright" aria-label="작성자 필터 해제">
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
                className="w-28 rounded bg-hover px-2 py-1 text-[12px] text-hover-foreground placeholder-faint-foreground focus:outline-none"
              />
            )}
            {showAuthorDropdown && (
              <div className="absolute left-0 top-full z-10 mt-0.5 min-w-[140px] rounded border border-border-strong bg-surface-raised shadow-lg">
                {authorSuggestions.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onMouseDown={() => selectAuthor(u)}
                    className="block w-full px-3 py-1.5 text-left text-[12px] text-hover-foreground hover:bg-control"
                  >
                    {u.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <label className="flex items-center gap-1.5 text-[12px] text-hover-foreground">
          <input
            type="checkbox"
            checked={filters.hasAttachments}
            onChange={(e) => updateFilter('hasAttachments', e.target.checked)}
            className="rounded border-control-strong bg-hover"
          />
          <span>첨부만</span>
        </label>
      </div>

      {/* 결과 리스트 */}
      <div ref={scrollRef} onScroll={handleScroll} className="min-h-0 flex-1 overflow-y-auto">
        {error && (
          <div className="flex flex-col items-center justify-center py-16 text-subtle-foreground">
            <p className="text-sm font-medium text-red-600 dark:text-red-400">검색에 실패했습니다. 다시 시도해 주세요.</p>
          </div>
        )}
        {!error && results.length === 0 && !isLoading && (
          <div className="flex flex-col items-center justify-center py-16 text-subtle-foreground">
            <Search size={32} className="mb-3 opacity-30" />
            <p className="text-sm font-medium">검색 결과가 없습니다</p>
            <p className="mt-1 text-xs text-faint-foreground">다른 키워드나 필터로 검색해 보세요</p>
          </div>
        )}
        {results.length > 0 && (
        <div className="space-y-2 px-3 py-3">
          {results.map((r) => (
            <button
              key={r.id}
              onClick={() => onNavigate({ channelId: r.channelId, messageId: r.id, parentMessageId: r.threadId ?? undefined, classId: r.classId, isDirectMessage: r.channelType === 'DM' })}
              className="flex w-full gap-2.5 rounded-xl border border-border bg-surface-raised dark:border-popover px-3.5 py-3 text-left transition-colors hover:border-control-strong hover:bg-surface focus:outline-none focus-visible:ring-1 focus-visible:ring-subtle-foreground"
            >
              <div className="mt-0.5 shrink-0">
                <AvatarWithStatus userId={r.userId} name={r.userName} avatarUrl={r.userAvatar} size="sm" showStatus={false} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2 text-[11px]">
                  <span className="shrink-0 font-semibold text-foreground-bright">{r.userName}</span>
                  <span className="min-w-0 truncate text-muted-foreground">
                    {r.channelType === 'DM' ? `@${r.channelName}` : `#${r.channelName}`}
                  </span>
                  <span className="ml-auto shrink-0 text-subtle-foreground">{formatSearchResultDateTime(r.createdAt)}</span>
                </div>
                <div className="mt-0.5 line-clamp-2 text-sm text-hover-foreground">{highlightTerms(mentionLinksToPlainText(r.content), highlightPattern)}</div>
              </div>
            </button>
          ))}
        </div>
        )}
        {isLoading && (
          <div className="flex items-center justify-center gap-2 py-6 text-sm text-subtle-foreground">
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
