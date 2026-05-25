'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import {
  DEFAULT_SEARCH_FILTERS,
  MIN_SEARCH_QUERY_LENGTH,
  SEARCH_DEBOUNCE_MS,
  buildSearchHighlightPattern,
  buildSearchQueryParams,
  formatSearchResultDate,
  hasAdvancedSearchFilter,
  type SearchFilters,
} from './_lib';

interface SearchResult {
  id: string;
  channelId: string;
  channelName: string;
  userId: string;
  userName: string;
  content: string;
  createdAt: string;
}

interface UserSuggestion {
  id: string;
  name: string;
}

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate?: (channelId: string, messageId: string) => void;
  channels?: { id: string; name: string; classId?: string }[];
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

export function SearchModal({ isOpen, onClose, onNavigate, channels }: SearchModalProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [filters, setFilters] = useState<SearchFilters>(DEFAULT_SEARCH_FILTERS);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  // Author filter state
  const [authorQuery, setAuthorQuery] = useState('');
  const [authorSuggestions, setAuthorSuggestions] = useState<UserSuggestion[]>([]);
  const [selectedAuthorName, setSelectedAuthorName] = useState('');
  const [showAuthorDropdown, setShowAuthorDropdown] = useState(false);
  const authorDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const highlightPattern = useMemo(() => buildSearchHighlightPattern(query), [query]);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const authorAbortRef = useRef<AbortController | null>(null);
  const resultsContainerRef = useRef<HTMLDivElement>(null);
  const activeRowRef = useRef<HTMLButtonElement | null>(null);

  const classId = channels?.[0]?.classId ?? '';

  useEffect(() => {
    if (isOpen) {
      previousFocusRef.current = document.activeElement as HTMLElement;
      inputRef.current?.focus();
      setQuery('');
      setResults([]);
      setSearchError(false);
      setFilters(DEFAULT_SEARCH_FILTERS);
      setShowAdvanced(false);
      setActiveIndex(0);
      setAuthorQuery('');
      setAuthorSuggestions([]);
      setSelectedAuthorName('');
      setShowAuthorDropdown(false);
    } else {
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    }
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      if (authorDebounceRef.current) clearTimeout(authorDebounceRef.current);
      abortRef.current?.abort();
      authorAbortRef.current?.abort();
    };
  }, [isOpen]);

  // Reset activeIndex when results change
  useEffect(() => {
    setActiveIndex(0);
  }, [results]);

  // Scroll active row into view
  useEffect(() => {
    if (activeRowRef.current) {
      activeRowRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  const search = useCallback(async (q: string, f: SearchFilters) => {
    if (q.length < MIN_SEARCH_QUERY_LENGTH) {
      setResults([]);
      setSearchError(false);
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsSearching(true);
    setSearchError(false);
    try {
      const params = buildSearchQueryParams(q, f);
      const res = await fetch(`/api/v1/search?${params}`, { signal: controller.signal });
      if (res.ok) {
        const json = await res.json() as { data: SearchResult[] };
        setResults(json.data);
      } else {
        setSearchError(true);
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      setSearchError(true);
    } finally {
      if (!controller.signal.aborted) setIsSearching(false);
    }
  }, []);

  function handleChange(value: string) {
    setQuery(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => search(value, filters), SEARCH_DEBOUNCE_MS);
  }

  function updateFilter<K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) {
    const next = { ...filters, [key]: value };
    setFilters(next);
    if (query.length >= MIN_SEARCH_QUERY_LENGTH) search(query, next);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      const r = results[activeIndex];
      if (r) {
        onNavigate?.(r.channelId, r.id);
        onClose();
      }
    }
  }

  async function fetchAuthorSuggestions(q: string) {
    if (!q.trim() || !classId) {
      setAuthorSuggestions([]);
      setShowAuthorDropdown(false);
      return;
    }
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
    setAuthorSuggestions([]);
    setShowAuthorDropdown(false);
    updateFilter('userId', '');
  }

  const hasActiveFilter = hasAdvancedSearchFilter(filters);
  const showResults = !isSearching && !searchError && query.length >= MIN_SEARCH_QUERY_LENGTH;

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/60" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label="메시지 검색" className="fixed left-1/2 top-[max(1rem,8vh)] z-50 flex w-full max-w-lg -translate-x-1/2 animate-fade-in flex-col rounded-xl border border-[#202225] bg-[#313338] shadow-2xl max-h-[90dvh]">
        {/* 검색 입력 */}
        <div className="flex items-center gap-2 border-b border-[#202225] px-4 py-3">
          <Search size={18} className="text-zinc-500" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => handleChange(e.target.value)}
            placeholder="메시지 검색..."
            className="flex-1 bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none"
            onKeyDown={handleKeyDown}
          />
          <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-500 hover:text-white" aria-label="닫기">
            <X size={16} />
          </button>
        </div>

        {/* 필터 — 채널 + advanced toggle */}
        <div className="flex items-center gap-2 border-b border-[#202225]/50 px-4 py-2">
          <span className="text-[11px] text-zinc-500">필터:</span>
          <select
            value={filters.channel}
            onChange={(e) => updateFilter('channel', e.target.value)}
            className="rounded bg-zinc-800 px-2 py-1 text-[11px] text-zinc-300 focus:outline-none"
          >
            <option value="">전체 채널</option>
            {channels?.map((ch) => (
              <option key={ch.id} value={ch.id}>{ch.name}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className={`ml-auto rounded px-2 py-1 text-[11px] ${showAdvanced || hasActiveFilter ? 'bg-orange-500/15 text-orange-300' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'}`}
          >
            상세 {hasActiveFilter ? '●' : ''}
          </button>
        </div>

        {/* 상세 필터 — 날짜 + 첨부 + 작성자 */}
        {showAdvanced && (
          <div className="grid grid-cols-1 gap-2 border-b border-[#202225]/50 px-4 py-2 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-[11px] text-zinc-500">
              <span className="w-12 shrink-0">시작</span>
              <input
                type="date"
                value={filters.from}
                onChange={(e) => updateFilter('from', e.target.value)}
                className="flex-1 rounded bg-zinc-800 px-2 py-1 text-zinc-300 focus:outline-none"
              />
            </label>
            <label className="flex items-center gap-2 text-[11px] text-zinc-500">
              <span className="w-12 shrink-0">종료</span>
              <input
                type="date"
                value={filters.to}
                onChange={(e) => updateFilter('to', e.target.value)}
                className="flex-1 rounded bg-zinc-800 px-2 py-1 text-zinc-300 focus:outline-none"
              />
            </label>
            {/* 작성자 필터 */}
            {classId && (
              <div className="col-span-1 sm:col-span-2">
                <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                  <span className="w-12 shrink-0">작성자</span>
                  <div className="relative flex-1">
                    {selectedAuthorName ? (
                      <div className="flex items-center gap-1 rounded bg-zinc-800 px-2 py-1">
                        <span className="text-zinc-300">{selectedAuthorName}</span>
                        <button
                          type="button"
                          onClick={clearAuthor}
                          className="ml-auto text-zinc-500 hover:text-zinc-200"
                          aria-label="작성자 필터 해제"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ) : (
                      <input
                        type="text"
                        value={authorQuery}
                        onChange={(e) => handleAuthorQueryChange(e.target.value)}
                        onBlur={() => setTimeout(() => setShowAuthorDropdown(false), 150)}
                        placeholder="이름으로 검색..."
                        className="w-full rounded bg-zinc-800 px-2 py-1 text-zinc-300 placeholder-zinc-600 focus:outline-none"
                      />
                    )}
                    {showAuthorDropdown && (
                      <div className="absolute left-0 right-0 top-full z-10 mt-0.5 rounded border border-[#202225] bg-[#2b2d31] shadow-lg">
                        {authorSuggestions.map((u) => (
                          <button
                            key={u.id}
                            type="button"
                            onMouseDown={() => selectAuthor(u)}
                            className="w-full px-3 py-1.5 text-left text-[11px] text-zinc-300 hover:bg-zinc-700"
                          >
                            {u.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
            <label className="col-span-1 flex items-center gap-2 text-[11px] text-zinc-300 sm:col-span-2">
              <input
                type="checkbox"
                checked={filters.hasAttachments}
                onChange={(e) => updateFilter('hasAttachments', e.target.checked)}
                className="rounded border-zinc-600 bg-zinc-800"
              />
              <span>첨부 파일이 있는 메시지만</span>
            </label>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  const reset = { ...filters, from: '', to: '', hasAttachments: false, userId: '' };
                  setFilters(reset);
                  setSelectedAuthorName('');
                  setAuthorQuery('');
                  if (query.length >= MIN_SEARCH_QUERY_LENGTH) search(query, reset);
                }}
                className="col-span-1 mt-1 rounded bg-zinc-800 px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200 sm:col-span-2"
              >
                상세 필터 초기화
              </button>
            )}
          </div>
        )}

        {/* 결과 */}
        <div ref={resultsContainerRef} className="max-h-80 min-h-0 flex-1 overflow-y-auto">
          {isSearching && (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-zinc-500">
              <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
                <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" />
              </svg>
              검색 중...
            </div>
          )}
          {!isSearching && searchError && (
            <div className="flex flex-col items-center justify-center py-10 text-zinc-500">
              <p className="text-sm font-medium text-red-400">검색에 실패했습니다. 다시 시도해 주세요.</p>
            </div>
          )}
          {showResults && results.length === 0 && (
            <div className="flex flex-col items-center justify-center py-10 text-zinc-500">
              <Search size={28} className="mb-3 opacity-30" />
              <p className="text-sm font-medium">검색 결과가 없습니다</p>
              <p className="mt-1 text-xs text-zinc-600">다른 키워드로 검색해 보세요</p>
            </div>
          )}
          {showResults && results.length > 0 && (
            <div className="border-b border-[#202225]/50 px-4 py-1.5">
              <span className="text-[11px] text-zinc-500">{results.length}개 결과</span>
            </div>
          )}
          {results.map((r, i) => (
            <button
              key={r.id}
              ref={i === activeIndex ? activeRowRef : null}
              onClick={() => {
                onNavigate?.(r.channelId, r.id);
                onClose();
              }}
              className={`w-full border-b border-[#202225]/50 px-4 py-3 text-left transition-colors duration-150 ${i === activeIndex ? 'bg-[#35373c]' : 'hover:bg-[#35373c]'}`}
            >
              <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                <span>#{r.channelName}</span>
                <span>·</span>
                <span>{r.userName}</span>
                <span>·</span>
                <span>{formatSearchResultDate(r.createdAt)}</span>
              </div>
              <div className="mt-0.5 line-clamp-2 text-sm text-zinc-300">{highlightTerms(r.content, highlightPattern)}</div>
            </button>
          ))}
        </div>

        {/* 단축키 힌트 */}
        <div className="border-t border-[#202225] px-4 py-2 text-[10px] text-zinc-600">
          ESC 닫기 · ↑↓ 탐색 · Enter 이동 · 최소 2글자 입력
        </div>
      </div>
    </>
  );
}
