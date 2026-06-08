'use client';

import { useEffect, useRef, useState } from 'react';
import { Video, ChevronRight, MonitorUp } from 'lucide-react';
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
  // 화면 공유 활성 — VoiceParticipants(LiveKit 컨텍스트)가 'voice-share-active'로 통지.
  const [shareActive, setShareActive] = useState(false);
  const prevShareRef = useRef(false);

  useEffect(() => {
    function onShare(e: Event) {
      setShareActive((e as CustomEvent<{ active: boolean }>).detail?.active ?? false);
    }
    window.addEventListener('voice-share-active', onShare);
    // 마운트(채널 복귀 포함) 시 현재 공유 상태를 요청 — 전이만 emit해 생기던 stale 방지.
    window.dispatchEvent(new Event('voice-share-request'));
    return () => window.removeEventListener('voice-share-active', onShare);
  }, []);

  // 새 공유 시작(rising edge) 시 카메라 시트를 자동으로 열어 모바일에서 공유를 놓치지 않게 한다.
  // 사용자가 시트를 닫으면 다시 강제로 열지 않음(상승 에지에서만 1회).
  useEffect(() => {
    const rose = shareActive && !prevShareRef.current;
    prevShareRef.current = shareActive;
    if (rose && connected && !isDesktop) setSheet('grid');
  }, [shareActive, connected, isDesktop]);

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
          shareActive ? (
            <><MonitorUp size={16} className="shrink-0 animate-pulse" /> 화면 공유 중 · 보기</>
          ) : (
            <><span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-red-500" /> 통화 중 · 카메라 보기</>
          )
        ) : (
          <><Video size={16} className="shrink-0" /> 🔊 {channelName} 화상 입장</>
        )}
        <ChevronRight size={16} className="ml-auto shrink-0 text-subtle-foreground" />
      </button>

      <MobileBottomSheet open={sheet === 'prejoin'} onClose={() => setSheet(null)} title="화상 입장" heightClass="h-[80vh]">
        <VoicePrejoinPanel channelName={channelName} isConnecting={isConnecting} error={joinError} onJoin={handleJoin} />
      </MobileBottomSheet>

      <MobileBottomSheet open={sheet === 'grid'} onClose={() => setSheet(null)} title={shareActive ? '화면 공유' : '카메라'} heightClass="h-[80vh]">
        <div id="vc-grid-slot" className="h-full" />
      </MobileBottomSheet>
    </div>
  );
}
