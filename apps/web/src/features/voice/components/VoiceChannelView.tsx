'use client';

import { useState, type ReactNode } from 'react';
import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import { useIsDesktop } from '@/lib/use-media-query';

interface VoiceChannelViewProps {
  /** 메인(카메라) 영역: 접속 시 그리드 슬롯, 미접속 시 프리조인. */
  main: ReactNode;
  /** 우측 채팅 패널(그 화상 채널의 ChatPanel). */
  chat: ReactNode;
}

/**
 * 화상 채널 뷰: 데스크톱(md↑)=메인 카메라(가변)+우측 채팅(고정 ~360px, 접기 가능).
 * 모바일(md 미만)=채팅을 전체폭 메인으로 렌더하고 카메라는 마운트하지 않는다(슬롯 미생성).
 * 모바일 카메라 그리드는 VoiceMobileSheet 바텀시트가 #vc-grid-slot을 제공해 담당한다.
 */
export function VoiceChannelView({ main, chat }: VoiceChannelViewProps) {
  const isDesktop = useIsDesktop();
  const [chatOpen, setChatOpen] = useState(true);
  return (
    <div className="flex h-full flex-col md:flex-row">
      {/* 메인 카메라 영역 — 데스크톱에서만 마운트(JS). 모바일은 카메라를 바텀시트로 플로팅하므로
          여기서 #vc-grid-slot을 만들지 않는다(슬롯 id 유일성 보장). */}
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
      {/* 채팅: 데스크톱에선 우측 360px 고정(접기), 모바일에선 전체폭 메인 */}
      <div
        className={`flex min-h-0 flex-col ${
          isDesktop
            ? `md:border-l md:border-[#202225] ${chatOpen ? 'md:w-[360px] md:flex-none' : 'md:hidden'} flex-1`
            : 'flex-1'
        }`}
      >
        {chat}
      </div>
    </div>
  );
}
