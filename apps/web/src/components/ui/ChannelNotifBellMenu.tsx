'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Bell, BellOff, BellRing } from 'lucide-react';
import { Tooltip } from '@/components/ui/Tooltip';
import { NotifLevelMenuItems } from '@/components/ui/NotifLevelMenuItems';
import { getChannelLevel, setChannelLevel, type NotifLevel } from '@/lib/notification-settings';
import { isNativeMobile, pushBackHandler } from '@/lib/mobile-bridge';

/**
 * 채팅 헤더의 알림 레벨 컨트롤 — 종 아이콘 클릭 시 아래로 드롭다운(멘션만 / 알림 끄기).
 * 현재 레벨을 종 모양(Bell/BellOff)으로 반영하고, 다른 곳(사이드바 케밥)의 변경도
 * `campfire:mute-changed` 이벤트로 동기화한다. body 포털 + fixed로 헤더 overflow 클리핑 회피.
 */
export function ChannelNotifBellMenu({ channelId, isDm = false }: { channelId: string | null; isDm?: boolean }) {
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<NotifLevel>('MENTIONS');
  const btnRef = useRef<HTMLButtonElement>(null);
  const [style, setStyle] = useState<CSSProperties>();

  // 채널이 바뀌면 메뉴를 닫는다 — 스테일 오픈 상태에서 새 채널에 잘못 적용되는 것 방지.
  useEffect(() => { setOpen(false); }, [channelId]);

  // 현재 레벨 동기화(채널 변경 + 다른 곳 토글/hydrate)
  useEffect(() => {
    const sync = () => setLevel(channelId ? getChannelLevel(channelId) : 'MENTIONS');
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
      // 우측 정렬하되 좁은 화면에서 왼쪽으로 넘치지 않도록 클램프.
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

  const muted = level === 'NONE';
  const all = level === 'ALL';

  return (
    <>
      <Tooltip text="알림 설정">
        <button
          ref={btnRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          disabled={!channelId}
          className={`rounded-lg p-2.5 md:p-1.5 transition-colors ${muted ? 'text-red-600 dark:text-red-400' : all ? 'text-indigo-600 dark:text-indigo-400' : 'text-subtle-foreground hover:text-hover-foreground'} disabled:opacity-40`}
          aria-label="알림 설정"
          aria-haspopup="menu"
          aria-expanded={open}
        >
          {muted ? <BellOff size={16} /> : all ? <BellRing size={16} /> : <Bell size={16} />}
        </button>
      </Tooltip>
      {open && channelId && typeof document !== 'undefined' && createPortal(
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="fixed z-50 w-56 rounded-lg border border-border-strong bg-surface-raised py-1 shadow-xl" style={style} role="menu">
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
