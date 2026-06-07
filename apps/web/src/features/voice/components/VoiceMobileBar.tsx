'use client';

import { useEffect, useState } from 'react';
import { Video, ChevronRight } from 'lucide-react';
import { useIsDesktop } from '@/lib/use-media-query';
import { MobileBottomSheet } from './MobileBottomSheet';
import { VoicePrejoinPanel } from './VoicePrejoinPanel';

interface VoiceMobileBarProps {
  channelName: string;
  /** 이 화상 채널에 접속(joined)했는지. */
  connected: boolean;
  isConnecting: boolean;
  joinError: string | null;
  /** 입장 — useVoiceChannel.join(channelId, classId)를 호출하는 콜백. */
  onJoin: () => void;
}

/**
 * 모바일 전용(md:hidden) 화상 채널 상단 바. 채널 헤더 아래에 위치.
 * - 미접속: '화상 입장' → 프리조인 바텀시트.
 * - 접속(이 채널): '통화 중 · 카메라 보기' → 카메라 그리드 바텀시트(#vc-grid-slot 제공).
 * 데스크톱은 VoiceChannelView 메인이 담당하므로 이 바는 md:hidden.
 */
export function VoiceMobileBar({ channelName, connected, isConnecting, joinError, onJoin }: VoiceMobileBarProps) {
  const [sheet, setSheet] = useState<null | 'prejoin' | 'grid'>(null);
  const isDesktop = useIsDesktop();

  // 그리드 시트 open/close 시 그리드 portal이 #vc-grid-slot을 재취득하도록 알림.
  useEffect(() => {
    const t = setTimeout(() => window.dispatchEvent(new Event('vc-grid-slot-changed')), 0);
    return () => clearTimeout(t);
  }, [sheet]);

  // 데스크톱으로 넘어가면 시트를 언마운트 — 시트의 #vc-grid-slot이 데스크톱 메인 슬롯과 중복되지 않게.
  useEffect(() => {
    if (isDesktop) setSheet(null);
  }, [isDesktop]);

  // 접속 성공 시 프리조인 시트 닫기. (연결 중/에러 동안은 시트를 열어 둬 피드백을 보여 줌.)
  useEffect(() => {
    if (connected && sheet === 'prejoin') setSheet(null);
  }, [connected, sheet]);

  function handleJoin() { onJoin(); }

  return (
    <div className="md:hidden">
      <button
        type="button"
        onClick={() => setSheet(connected ? 'grid' : 'prejoin')}
        className={`flex w-full items-center gap-2 border-b border-border px-4 py-3.5 text-sm dark:border-border-strong ${connected ? 'bg-green-600/15 text-green-700 dark:bg-green-900/20 dark:text-green-300' : 'bg-surface text-foreground dark:bg-popover dark:text-foreground-bright'}`}
      >
        {connected ? (
          <><span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-red-500" /> 통화 중 · 카메라 보기</>
        ) : (
          <><Video size={16} className="shrink-0" /> 🔊 {channelName} 화상 입장</>
        )}
        <ChevronRight size={16} className="ml-auto shrink-0 text-subtle-foreground" />
      </button>

      <MobileBottomSheet open={sheet === 'prejoin'} onClose={() => setSheet(null)} title="화상 입장" heightClass="h-[80vh]">
        <VoicePrejoinPanel channelName={channelName} isConnecting={isConnecting} error={joinError} onJoin={handleJoin} />
      </MobileBottomSheet>

      <MobileBottomSheet open={sheet === 'grid'} onClose={() => setSheet(null)} title="카메라">
        <div id="vc-grid-slot" className="h-full" />
      </MobileBottomSheet>
    </div>
  );
}
