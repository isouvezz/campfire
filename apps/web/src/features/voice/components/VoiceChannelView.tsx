'use client';

import { useState, type ReactNode } from 'react';
import { PanelRightClose, PanelRightOpen } from 'lucide-react';

interface VoiceChannelViewProps {
  /** 메인(카메라) 영역: 접속 시 그리드 슬롯, 미접속 시 프리조인. */
  main: ReactNode;
  /** 우측 채팅 패널(그 화상 채널의 ChatPanel). */
  chat: ReactNode;
}

/**
 * 화상 채널 뷰: 메인=카메라(가변), 우측=채팅(고정 ~360px, 접기 가능).
 * 모바일(md 미만)은 별도 처리(후속 작업) — 여기서는 md↑ 좌우 분할만 담당하고,
 * 모바일에서는 채팅을 전체폭 메인으로 둔다.
 */
export function VoiceChannelView({ main, chat }: VoiceChannelViewProps) {
  const [chatOpen, setChatOpen] = useState(true);
  return (
    <div className="flex h-full flex-col md:flex-row">
      {/* 메인 카메라 영역 — 모바일에선 숨기고(후속작업서 플로팅), md↑에서만 표시 */}
      <div className="relative hidden min-w-0 flex-1 md:flex md:flex-col">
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
      {/* 채팅: md↑에선 우측 360px 고정(접기), 모바일에선 전체폭 메인 */}
      <div className={`flex min-h-0 flex-col md:border-l md:border-[#202225] ${chatOpen ? 'flex-1 md:w-[360px] md:flex-none' : 'flex-1 md:hidden'}`}>
        {chat}
      </div>
    </div>
  );
}
