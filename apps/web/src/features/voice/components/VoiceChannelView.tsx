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
 * - 모바일(md 미만) 미접속: 메인(프리조인)을 전체폭으로 렌더해 입장 진입점을 제공한다.
 * - 모바일 접속 후: 채팅을 전체폭 메인으로 두고 카메라는 VoiceMobileSheet 바텀시트가 담당.
 * 카메라 메인(데스크톱) 또는 시트(모바일 접속)만 #vc-grid-slot을 만든다. 모바일 미접속의
 * main은 프리조인이라 그리드 슬롯이 없어 슬롯 id 유일성이 유지된다.
 */
export function VoiceChannelView({ main, chat, connected }: VoiceChannelViewProps) {
  const isDesktop = useIsDesktop();
  const [chatOpen, setChatOpen] = useState(true);
  // 모바일에서 아직 입장 전이면 프리조인(main)을 전체폭으로 보여 입장할 수 있게 한다.
  const showMainMobile = !isDesktop && !connected;

  // main(#vc-controls-slot-main/#vc-grid-slot 포함) 마운트 조건이 바뀌면 portal 소비자(컨트롤바·그리드)가
  // 슬롯을 재취득하도록 알림. (PIP 복귀 시 데스크톱은 pathname만으론 타이밍이 어긋남)
  useEffect(() => {
    const t = setTimeout(() => window.dispatchEvent(new Event('vc-grid-slot-changed')), 0);
    return () => clearTimeout(t);
  }, [connected, isDesktop]);
  return (
    <div className="flex h-full flex-col md:flex-row">
      {/* 메인 카메라/프리조인 영역 — 데스크톱은 항상, 모바일은 미접속(프리조인)일 때만 마운트.
          모바일 접속 후엔 마운트하지 않아 #vc-grid-slot은 바텀시트만 보유한다(슬롯 유일성). */}
      {(isDesktop || showMainMobile) && (
        <div className="relative flex min-w-0 flex-1 flex-col">
          {main}
          {isDesktop && (
            <button
              type="button"
              onClick={() => setChatOpen((v) => !v)}
              className="absolute right-2 top-2 z-10 rounded-lg bg-black/40 p-1.5 text-zinc-300 hover:bg-black/60"
              aria-label={chatOpen ? '채팅 접기' : '채팅 펼치기'}
              title={chatOpen ? '채팅 접기' : '채팅 펼치기'}
            >
              {chatOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
            </button>
          )}
        </div>
      )}
      {/* 채팅: 데스크톱=우측 360px 고정(접기). 모바일 접속 후=전체폭. 모바일 미접속=숨김(프리조인 전체폭). */}
      <div
        className={`min-h-0 flex-col ${showMainMobile ? 'hidden' : 'flex'} ${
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
