'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import { useIsDesktop } from '@/lib/use-media-query';

interface VoiceChannelViewProps {
  /** 메인(카메라) 영역: 접속 시 그리드 슬롯, 미접속 시 프리조인. */
  main: ReactNode;
  /** 우측 채팅 패널(그 화상 채널의 ChatPanel). */
  chat: ReactNode;
  /** 이 화상 채널에 접속(joined)했는지. 모바일 입장 진입점 분기에 사용. */
  connected: boolean;
}

/**
 * 화상 채널 뷰.
 * - 데스크톱(md↑): 메인 카메라(가변)+우측 채팅(고정 ~360px, 접기 가능).
 * - 모바일(md 미만): 채팅이 항상 전체폭 메인. 화상은 VoiceMobileBar의 바텀시트가 담당.
 */
export function VoiceChannelView({ main, chat, connected }: VoiceChannelViewProps) {
  const isDesktop = useIsDesktop();
  const [chatOpen, setChatOpen] = useState(true);

  // 접속/뷰포트 변화 시 그리드·컨트롤 portal이 슬롯을 재취득하도록 알림.
  useEffect(() => {
    const t = setTimeout(() => window.dispatchEvent(new Event('vc-grid-slot-changed')), 0);
    return () => clearTimeout(t);
  }, [connected, isDesktop]);

  return (
    <div className="flex h-full flex-col md:flex-row">
      {/* 카메라 main(프리조인/그리드 슬롯) — 데스크톱 전용. 모바일은 채팅이 메인이고
          화상은 VoiceMobileBar의 바텀시트가 담당하므로 main을 렌더하지 않는다. */}
      {isDesktop && (
        <div className="relative flex min-w-0 flex-1 flex-col">
          {main}
          <button
            type="button"
            onClick={() => setChatOpen((v) => !v)}
            className="absolute right-2 top-2 z-10 rounded-lg bg-black/40 p-1.5 text-zinc-300 hover:bg-black/60"
            aria-label={chatOpen ? '채팅 접기' : '채팅 펼치기'}
            title={chatOpen ? '채팅 접기' : '채팅 펼치기'}
          >
            {chatOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
          </button>
        </div>
      )}
      {/* 채팅: 데스크톱=우측 360px 고정(접기). 모바일=전체폭 메인(항상 표시). */}
      <div
        className={`flex min-h-0 flex-col ${
          isDesktop
            ? `md:border-l md:border-border-strong ${chatOpen ? 'md:w-[360px] md:flex-none' : 'md:hidden'} flex-1`
            : 'flex-1'
        }`}
      >
        {chat}
      </div>
    </div>
  );
}
