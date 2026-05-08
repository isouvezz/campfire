'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';

interface SearchResult {
  id: string;
  channelId: string;
  channelName: string;
  userId: string;
  userName: string;
  content: string;
  createdAt: string;
}

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate?: (channelId: string, messageId: string) => void;
  channels?: { id: string; name: string }[];
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildHighlightPattern(query: string): RegExp | null {
  const terms = query.split(/\s+/).filter((t) => t.length >= 2);
  if (terms.length === 0) return null;
  return new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi');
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

interface SearchFilters {
  channel: string;
  /** YYYY-MM-DD 형식 — 빈 문자열이면 미적용. */
  from: string;
  to: string;
  hasAttachments: boolean;
}

const DEFAULT_FILTERS: SearchFilters = { channel: '', from: '', to: '', hasAttachments: false };

export function SearchModal({ isOpen, onClose, onNavigate, channels }: SearchModalProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [filters, setFilters] = useState<SearchFilters>(DEFAULT_FILTERS);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const highlightPattern = useMemo(() => buildHighlightPattern(query), [query]);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (isOpen) {
      inputRef.current?.focus();
      setQuery('');
      setResults([]);
      setFilters(DEFAULT_FILTERS);
      setShowAdvanced(false);
    }
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      abortRef.current?.abort();
    };
  }, [isOpen]);

  const search = useCallback(async (q: string, f: SearchFilters) => {
    if (q.length < 2) {
      setResults([]);
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsSearching(true);
    try {
      const params = new URLSearchParams({ q });
      if (f.channel) params.set('channelId', f.channel);
      // 날짜 필터는 ISO로 변환 — server는 Date 생성자로 파싱.
      if (f.from) params.set('from', f.from);
      // to는 inclusive end-of-day로 — 'YYYY-MM-DD'면 23:59:59 보장.
      if (f.to) params.set('to', `${f.to}T23:59:59.999Z`);
      if (f.hasAttachments) params.set('hasAttachments', 'true');
      const res = await fetch(`/api/v1/search?${params}`, { signal: controller.signal });
      if (res.ok) {
        const json = await res.json() as { data: SearchResult[] };
        setResults(json.data);
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
    }
    setIsSearching(false);
  }, []);

  function handleChange(value: string) {
    setQuery(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => search(value, filters), 300);
  }

  function updateFilter<K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) {
    const next = { ...filters, [key]: value };
    setFilters(next);
    if (query.length >= 2) search(query, next);
  }

  const hasActiveFilter = filters.from || filters.to || filters.hasAttachments;

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/60" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label="메시지 검색" className="fixed left-1/2 top-1/4 z-50 w-full max-w-lg -translate-x-1/2 animate-fade-in rounded-xl border border-[#202225] bg-[#313338] shadow-2xl">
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
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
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

        {/* 상세 필터 — 날짜 + 첨부 */}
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
                  const reset = { ...filters, from: '', to: '', hasAttachments: false };
                  setFilters(reset);
                  if (query.length >= 2) search(query, reset);
                }}
                className="col-span-1 mt-1 rounded bg-zinc-800 px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200 sm:col-span-2"
              >
                상세 필터 초기화
              </button>
            )}
          </div>
        )}

        {/* 결과 */}
        <div className="max-h-80 overflow-y-auto">
          {isSearching && (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-zinc-500">
              <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
                <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" />
              </svg>
              검색 중...
            </div>
          )}
          {!isSearching && query.length >= 2 && results.length === 0 && (
            <div className="flex flex-col items-center justify-center py-10 text-zinc-500">
              <Search size={28} className="mb-3 opacity-30" />
              <p className="text-sm font-medium">검색 결과가 없습니다</p>
              <p className="mt-1 text-xs text-zinc-600">다른 키워드로 검색해 보세요</p>
            </div>
          )}
          {results.map((r) => (
            <button
              key={r.id}
              onClick={() => {
                onNavigate?.(r.channelId, r.id);
                onClose();
              }}
              className="w-full border-b border-[#202225]/50 px-4 py-3 text-left transition-colors duration-150 hover:bg-[#35373c]"
            >
              <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                <span>#{r.channelName}</span>
                <span>·</span>
                <span>{r.userName}</span>
                <span>·</span>
                <span>{new Date(r.createdAt).toLocaleDateString('ko-KR')}</span>
              </div>
              <div className="mt-0.5 line-clamp-2 text-sm text-zinc-300">{highlightTerms(r.content, highlightPattern)}</div>
            </button>
          ))}
        </div>

        {/* 단축키 힌트 */}
        <div className="border-t border-[#202225] px-4 py-2 text-[10px] text-zinc-600">
          ESC 닫기 · 최소 2글자 입력
        </div>
      </div>
    </>
  );
}
