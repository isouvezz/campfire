'use client';

import { X, AtSign, Mail } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import type { MentionToastData } from '@/lib/mention-toast';

interface MentionToastStackProps {
  toasts: MentionToastData[];
  /** 토스트 클릭 — 해당 채널/메시지로 이동. */
  onSelect: (toast: MentionToastData) => void;
  /** 닫기(X) 또는 자동 소멸. */
  onDismiss: (id: string) => void;
}

/**
 * 멘션/DM 인앱 알림 토스트 — 우측 상단 스택(하단 유틸 Toast와 별도).
 * 탭이 보일 때만 노출(호출 측 게이트). 클릭 시 이동, X로 닫기, 자동 소멸은 호출 측 타이머.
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
      {toasts.map((t) => (
        <div
          key={t.id}
          role="button"
          tabIndex={0}
          onClick={() => onSelect(t)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(t); } }}
          className={`flex w-80 max-w-[90vw] cursor-pointer items-start gap-2.5 rounded-lg border border-border-strong bg-surface-raised/95 dark:border-[#3f4147] dark:bg-surface-panel/95 p-3 shadow-xl backdrop-blur-sm transition-colors hover:bg-surface-hover ${t.exiting ? 'animate-mention-toast-out' : 'animate-mention-toast-in'}`}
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
      ))}
    </div>
  );
}
