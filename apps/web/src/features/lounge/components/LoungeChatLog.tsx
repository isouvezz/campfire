'use client';
import { useEffect, useRef, useCallback, useState } from 'react';
import { X } from 'lucide-react';
import { getMemberRoleNameColorClass } from '@/features/chat/components/_lib';
import type { LoungeChatMessage } from '../lib/lounge-chat';

interface Props {
  classId: string;
  messages: LoungeChatMessage[];
  currentUserId: string;
  loungeRole: string;
  onDelete: (id: string) => Promise<void>;
}

function formatHHmm(iso: string): string {
  return new Date(iso).toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function canDeleteMsg(msg: LoungeChatMessage, currentUserId: string, loungeRole: string): boolean {
  if (msg.userId === currentUserId) return true;
  const upper = loungeRole.toUpperCase();
  if (upper === 'ADMIN') return true;
  if (upper === 'INSTRUCTOR' || upper === 'ASSISTANT' || upper === 'MANAGER') return true;
  return false;
}

export function LoungeChatLog({ messages, currentUserId, loungeRole, onDelete }: Props) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const didInitialScrollRef = useRef(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 초기 로드 1회: 무조건 하단으로. 이후엔 사용자가 하단에 있을 때만 자동 스크롤 (I3)
  useEffect(() => {
    const c = scrollContainerRef.current;
    if (!c) return;
    if (!didInitialScrollRef.current && messages.length > 0) {
      c.scrollTop = c.scrollHeight;
      didInitialScrollRef.current = true;
      return;
    }
    const wasAtBottom = c.scrollTop + c.clientHeight >= c.scrollHeight - 50;
    if (wasAtBottom) c.scrollTop = c.scrollHeight;
  }, [messages.length]);

  // Cleanup confirm timer on unmount
  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    };
  }, []);

  const handleDeleteClick = useCallback((id: string) => {
    if (confirmingId === id) {
      // Second click: actually delete
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
      setConfirmingId(null);
      onDelete(id).catch(() => {});
    } else {
      // First click: enter confirm state
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
      setConfirmingId(id);
      confirmTimerRef.current = setTimeout(() => setConfirmingId(null), 1500);
    }
  }, [confirmingId, onDelete]);

  return (
    <div
      ref={scrollContainerRef}
      className="absolute bottom-14 left-4 z-20 w-[420px] max-w-[calc(100vw-32px)] max-h-40 overflow-y-auto bg-black/40 rounded-md px-3 py-2 space-y-1 text-xs"
    >
      {messages.length === 0 ? (
        <div className="text-center text-zinc-600 italic py-1">아직 채팅이 없습니다</div>
      ) : (
        messages.map((m) => {
          const canDel = canDeleteMsg(m, currentUserId, loungeRole);
          const isConfirming = confirmingId === m.id;
          return (
            <div key={m.id} className="group flex items-start gap-1 leading-relaxed">
              <span className={`shrink-0 font-medium ${getMemberRoleNameColorClass(m.userRole)}`}>
                {m.userName}
              </span>
              <span className="flex-1 break-words text-foreground">{m.text}</span>
              <span className="hidden group-hover:inline shrink-0 text-zinc-300 ml-1 mt-px">{formatHHmm(m.createdAt)}</span>
              {canDel && !m.id.startsWith('temp-') && (
                <button
                  onClick={() => handleDeleteClick(m.id)}
                  className={`shrink-0 items-center justify-center transition-colors ml-0.5 rounded px-0.5 ${
                    isConfirming
                      ? 'flex bg-red-500/80 text-white'
                      : 'hidden group-hover:flex [@media(hover:none)]:!flex text-zinc-500 hover:text-red-400'
                  }`}
                  aria-label={isConfirming ? '한 번 더 클릭하면 삭제' : '메시지 삭제'}
                >
                  {isConfirming ? <span className="text-[9px] font-medium">삭제?</span> : <X size={10} />}
                </button>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
