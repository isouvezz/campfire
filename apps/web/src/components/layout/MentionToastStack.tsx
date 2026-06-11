'use client';

import { X, AtSign, Mail } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import type { MentionToastData } from '@/lib/mention-toast';

interface MentionToastStackProps {
  toasts: MentionToastData[];
  /** 토스트 클릭 — 해당 채널/메시지로 이동. */
  onSelect: (toast: MentionToastData) => void;
  /** 닫기(X). */
  onDismiss: (id: string) => void;
}

/**
 * 멘션/DM 인앱 알림 토스트 — 우측 상단(하단 유틸 Toast와 별도).
 * 탭이 보일 때만 노출(호출 측 게이트). 키컬러(멘션=주황/DM=파랑) 테두리+글로우로 강조.
 * 자동 소멸 없음 — 클릭(이동)·X(닫기)·새 알림(교체) 전까지 상주(호출 측이 최신 1개만 유지).
 */
export function MentionToastStack({ toasts, onSelect, onDismiss }: MentionToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed right-4 top-4 z-[110] flex flex-col gap-2"
      role="status"
      aria-live="polite"
      aria-label="멘션 알림"
    >
      {toasts.map((t) => {
        // 키컬러 강조 — 멘션=주황, DM=파랑. 1.5px 테두리 + 은은한 동색 글로우로 어두운 배경에서도 눈에 띄게.
        const accent = t.isDm
          ? 'border-blue-500 shadow-[0_0_0_1px_rgba(59,130,246,0.18),0_8px_26px_rgba(59,130,246,0.22)] dark:shadow-[0_0_0_1px_rgba(59,130,246,0.25),0_8px_28px_rgba(59,130,246,0.30),0_10px_30px_rgba(0,0,0,0.4)]'
          : 'border-orange-500 shadow-[0_0_0_1px_rgba(249,115,22,0.18),0_8px_26px_rgba(249,115,22,0.22)] dark:shadow-[0_0_0_1px_rgba(249,115,22,0.25),0_8px_28px_rgba(249,115,22,0.28),0_10px_30px_rgba(0,0,0,0.4)]';
        return (
        <div
          key={t.id}
          role="button"
          tabIndex={0}
          onClick={() => onSelect(t)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(t); } }}
          className={`flex w-80 max-w-[90vw] cursor-pointer items-start gap-2.5 rounded-lg border-[1.5px] ${accent} bg-surface-raised/95 dark:bg-surface-panel/95 p-3 backdrop-blur-sm transition-colors hover:bg-surface-hover ${t.exiting ? 'animate-mention-toast-out' : 'animate-mention-toast-in'}`}
        >
          <Avatar userId={t.senderId} name={t.sender} avatarUrl={t.avatarUrl} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              {t.isDm
                ? <Mail size={13} className="shrink-0 text-blue-600 dark:text-blue-400" aria-hidden />
                : <AtSign size={13} className="shrink-0 text-orange-600 dark:text-orange-400" aria-hidden />}
              <span className="truncate text-sm font-semibold text-foreground-strong">{t.sender}</span>
              <span className="shrink-0 text-[11px] text-muted-foreground">{t.isDm ? 'DM' : t.channelLabel}</span>
            </div>
            <p className="mt-0.5 line-clamp-2 break-words text-[13px] text-hover-foreground">{t.preview}</p>
          </div>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onDismiss(t.id); }}
            className="-mr-1 -mt-1 shrink-0 rounded p-1 text-subtle-foreground opacity-70 transition-opacity hover:opacity-100"
            aria-label="알림 닫기"
          >
            <X size={14} />
          </button>
        </div>
        );
      })}
    </div>
  );
}
