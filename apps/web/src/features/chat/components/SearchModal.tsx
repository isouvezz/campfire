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
      <div role="dialog" aria-modal="true" aria-label="메시지 검색" className="fixed left-1/2 top-[max(1rem,8vh)] z-50 flex w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 animate-fade-in flex-col rounded-xl border border-border-strong bg-surface shadow-2xl">
        <div className="flex items-center gap-2 px-4 py-3">
          <Search size={18} className="text-subtle-foreground" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="메시지·작성자 검색 후 Enter..."
            className="flex-1 bg-transparent text-sm text-foreground-strong placeholder-subtle-foreground focus:outline-none"
            onKeyDown={handleKeyDown}
          />
          <button onClick={onClose} className="rounded-lg p-1.5 text-subtle-foreground hover:text-foreground-strong" aria-label="닫기">
            <X size={16} />
          </button>
        </div>
        <div className="border-t border-border-strong px-4 py-2 text-[10px] text-faint-foreground">
          Enter 검색 · ESC 닫기 · 최소 {MIN_SEARCH_QUERY_LENGTH}글자 입력
        </div>
      </div>
    </>
  );
}
