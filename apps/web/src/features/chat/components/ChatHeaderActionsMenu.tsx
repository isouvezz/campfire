'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical, Search, AtSign, Pin, MessagesSquare, Users, Check } from 'lucide-react';
import { NotifLevelMenuItems } from '@/components/ui/NotifLevelMenuItems';
import { getChannelLevel, setChannelLevel, type NotifLevel } from '@/lib/notification-settings';
import { isNativeMobile, pushBackHandler } from '@/lib/mobile-bridge';

interface ChatHeaderActionsMenuProps {
  channelId: string;
  isDm: boolean;
  showMembers: boolean;
  active: { mention: boolean; pin: boolean; thread: boolean; members: boolean };
  /** 미확인 알림(멘션/스레드답글) 존재 — 케밥 트리거와 '내 멘션' 행에 빨간 점. */
  hasUnread?: boolean;
  onSearch?: () => void;
  onToggleMention: () => void;
  onTogglePin: () => void;
  onToggleThread: () => void;
  onToggleMembers: () => void;
}

/**
 * 모바일 채팅 헤더의 액션 통합 케밥(⋮) — 검색·내 멘션·고정·스레드·멤버·알림 설정을 한 메뉴에.
 * 데스크톱은 기존 아이콘 행을 그대로 쓰고, 좁은 모바일에서만 이 케밥으로 대체(아이콘 나열 길이 축소).
 * body 포털 + fixed로 헤더 overflow 클리핑 회피(ChannelNotifBellMenu 패턴).
 */
export function ChatHeaderActionsMenu({
  channelId,
  isDm,
  showMembers,
  active,
  hasUnread = false,
  onSearch,
  onToggleMention,
  onTogglePin,
  onToggleThread,
  onToggleMembers,
}: ChatHeaderActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<NotifLevel>('MENTIONS');
  const btnRef = useRef<HTMLButtonElement>(null);
  const [style, setStyle] = useState<CSSProperties>();

  // 채널이 바뀌면 닫기
  useEffect(() => { setOpen(false); }, [channelId]);

  // 알림 레벨 동기화(채널 변경 + 다른 곳 토글)
  useEffect(() => {
    const sync = () => setLevel(getChannelLevel(channelId));
    sync();
    window.addEventListener('campfire:mute-changed', sync);
    return () => window.removeEventListener('campfire:mute-changed', sync);
  }, [channelId]);

  useLayoutEffect(() => {
    if (!open) return;
    const PANEL_W = 224;
    const compute = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      const right = Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - PANEL_W - 8));
      setStyle({ top: r.bottom + 4, right });
    };
    compute();
    window.addEventListener('resize', compute);
    window.addEventListener('scroll', compute, true);
    return () => {
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // 네이티브 안드로이드 백버튼 — 메뉴 열려 있으면 앱 종료 대신 닫기
  useEffect(() => {
    if (!open || !isNativeMobile()) return;
    return pushBackHandler(() => { setOpen(false); return true; });
  }, [open]);

  const run = (fn: () => void) => { fn(); setOpen(false); };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative rounded-lg p-2.5 text-muted-foreground transition-colors hover:bg-hover hover:text-foreground-strong"
        aria-label={hasUnread ? '채널 메뉴 (새 알림 있음)' : '채널 메뉴'}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <MoreVertical size={20} />
        {hasUnread && !open && (
          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#f04747] ring-2 ring-canvas" aria-hidden />
        )}
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="fixed z-50 w-56 rounded-lg border border-border-strong bg-surface-raised py-1 shadow-xl" style={style} role="menu">
            {onSearch && <MenuRow icon={<Search size={16} />} label="검색" onClick={() => run(onSearch)} />}
            <MenuRow icon={<AtSign size={16} />} label="내 멘션" active={active.mention} onClick={() => run(onToggleMention)} trailing={hasUnread ? <span className="h-2 w-2 rounded-full bg-[#f04747]" aria-label="새 알림" /> : undefined} />
            <MenuRow icon={<Pin size={16} />} label="고정된 메시지" active={active.pin} onClick={() => run(onTogglePin)} />
            <MenuRow icon={<MessagesSquare size={16} />} label="스레드" active={active.thread} onClick={() => run(onToggleThread)} />
            {showMembers && (
              <MenuRow icon={<Users size={16} />} label="멤버 목록" active={active.members} onClick={() => run(onToggleMembers)} />
            )}
            <div className="my-1 border-t border-border-strong" />
            <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-subtle-foreground">알림</div>
            <NotifLevelMenuItems
              level={level}
              variant={isDm ? 'dm' : 'channel'}
              onSelect={(next) => { setChannelLevel(channelId, next); setOpen(false); }}
            />
          </div>
        </>,
        document.body,
      )}
    </>
  );
}

function MenuRow({ icon, label, active, onClick, trailing }: { icon: React.ReactNode; label: string; active?: boolean; onClick: () => void; trailing?: React.ReactNode }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors hover:bg-control/60 ${active ? 'text-orange-600 dark:text-orange-400' : 'text-foreground-bright'}`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="flex-1 truncate">{label}</span>
      {trailing && <span className="shrink-0">{trailing}</span>}
      {active && <Check size={14} className="shrink-0 text-orange-600 dark:text-orange-400" />}
    </button>
  );
}
