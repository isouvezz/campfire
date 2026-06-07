'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Search, X, MessageSquarePlus } from 'lucide-react';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useToast } from '@/components/ui/Toast';
import { AvatarWithStatus } from '@/components/ui/AvatarWithStatus';

interface DmCandidate {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

interface NewDmModalProps {
  open: boolean;
  classId: string;
  onClose: () => void;
  /** DM 채널 생성·이동 콜백 (channelId, 상대 이름) */
  onStarted: (channelId: string, otherUserName: string) => void;
}

/** 새 다이렉트 메시지 시작 모달 — 멤버 검색 → 선택 시 DM 생성·이동. */
export function NewDmModal({ open, classId, onClose, onStarted }: NewDmModalProps) {
  const { toast } = useToast();
  const focusTrapRef = useFocusTrap<HTMLDivElement>();
  const inputRef = useRef<HTMLInputElement>(null);
  const creatingRef = useRef(false);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<DmCandidate[]>([]);
  const [loading, setLoading] = useState(false);

  useEscClose(onClose);

  // 열릴 때마다 검색 상태 초기화 + 인풋 포커스
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setResults([]);
    const t = window.setTimeout(() => inputRef.current?.focus(), 50);
    return () => window.clearTimeout(t);
  }, [open]);

  // 검색 (디바운스 없이 query 변경마다 — 기존 동작 유지, abort로 경쟁 방지)
  useEffect(() => {
    if (!open || !classId) { setResults([]); return; }
    setLoading(true);
    const controller = new AbortController();
    fetch(`/api/v1/users/search?q=${encodeURIComponent(query.trim())}&classId=${classId}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.data) setResults(json.data as DmCandidate[]);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [query, open, classId]);

  const startDm = useCallback(async (targetUserId: string, targetUserName: string) => {
    if (creatingRef.current) return;
    creatingRef.current = true;
    try {
      const res = await fetch('/api/v1/dm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId }),
      });
      if (res.ok) {
        const json = (await res.json()) as { data: { channelId: string; otherUser: { name: string } } };
        onStarted(json.data.channelId, json.data.otherUser.name ?? targetUserName);
        window.dispatchEvent(new Event('dm-list-refresh'));
        onClose();
      } else {
        toast('대화를 시작할 수 없습니다', 'error');
      }
    } catch {
      toast('대화를 시작할 수 없습니다', 'error');
    } finally {
      creatingRef.current = false;
    }
  }, [onStarted, onClose, toast]);

  if (!open || typeof document === 'undefined') return null;

  const trimmed = query.trim();

  return createPortal(
    // 단일 레이어(배경=정렬 컨테이너) — 딤드 클릭 시 닫힘. 내부 다이얼로그는 stopPropagation.
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[12vh] animate-fade-in"
      onClick={onClose}
    >
      <div
        ref={focusTrapRef}
        role="dialog"
        aria-modal="true"
        aria-label="새 메시지"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[70vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-border-strong bg-surface shadow-2xl"
      >
        {/* 헤더 */}
        <div className="flex items-center justify-between border-b border-border-strong px-5 py-3.5">
          <div className="flex items-center gap-2">
            <MessageSquarePlus size={16} className="text-orange-600 dark:text-orange-400" />
            <h2 className="text-[15px] font-semibold text-foreground-strong">새 메시지</h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-control hover:text-foreground-strong"
            aria-label="닫기"
          >
            <X size={18} />
          </button>
        </div>

        {/* 검색 */}
        <div className="px-4 pt-4">
          <div className="flex items-center gap-2 rounded-lg bg-code-bg px-3 py-2 ring-1 ring-transparent transition focus-within:ring-orange-500/60">
            <Search size={15} className="shrink-0 text-subtle-foreground" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="멤버 이름으로 검색"
              className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-faint-foreground"
            />
          </div>
        </div>

        {/* 결과 */}
        <div className="mt-2 flex-1 overflow-y-auto px-2 pb-3">
          {loading && (
            <div className="px-3 py-6 text-center text-xs text-subtle-foreground">검색 중…</div>
          )}

          {!loading && results.length > 0 && (
            <ul className="space-y-0.5">
              {results.map((u) => (
                <li key={u.id}>
                  <button
                    type="button"
                    onClick={() => void startDm(u.id, u.name)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-colors hover:bg-control/60"
                  >
                    <AvatarWithStatus userId={u.id} name={u.name} avatarUrl={u.avatarUrl} size="sm" />
                    <span className="truncate text-sm text-foreground">{u.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {!loading && trimmed && results.length === 0 && (
            <div className="px-3 py-6 text-center text-xs text-subtle-foreground">
              &lsquo;{trimmed}&rsquo; 검색 결과가 없습니다
            </div>
          )}

          {!loading && !trimmed && results.length === 0 && (
            <div className="px-3 py-8 text-center text-xs text-faint-foreground">
              대화할 멤버를 검색하세요
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
