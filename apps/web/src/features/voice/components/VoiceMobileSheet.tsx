'use client';

import { useEffect, useState } from 'react';
import { ChevronUp, X } from 'lucide-react';
import { useIsDesktop } from '@/lib/use-media-query';

/**
 * 모바일 전용(md 미만): 접속 중 카메라 그리드를 바텀시트로 연다.
 * 시트가 열리면 #vc-grid-slot을 제공 → VoiceRoom의 그리드 portal이 여기에 그려진다.
 * 데스크톱에선 VoiceChannelView가 메인에 슬롯을 제공하므로, 이 컴포넌트는 md:hidden이며
 * 데스크톱에서 #vc-grid-slot이 동시에 둘 생기지 않는다(VoiceChannelView 메인은 데스크톱에서만 마운트).
 */
export function VoiceMobileSheet() {
  const isDesktop = useIsDesktop();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // 시트 open/close 또는 브레이크포인트 교차 시 그리드 portal이 슬롯을 다시 찾도록 알림.
    // 데스크톱으로 리사이즈되면 이 시트의 슬롯은 언마운트되고(아래 !isDesktop 가드),
    // VoiceChannelView 메인 슬롯이 마운트되므로 portal이 올바른 슬롯을 다시 잡아야 한다.
    const t = setTimeout(() => window.dispatchEvent(new Event('vc-grid-slot-changed')), 0);
    return () => clearTimeout(t);
  }, [open, isDesktop]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-20 right-4 z-40 flex items-center gap-1.5 rounded-full border border-[#202225] bg-[#232428] px-3 py-2 text-xs text-zinc-200 shadow-xl md:hidden"
      >
        <ChevronUp size={14} /> 카메라 보기
      </button>
      {!isDesktop && open && (
        <>
          <div className="fixed inset-0 z-[80] bg-black/50 md:hidden" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="fixed inset-x-0 bottom-0 z-[81] h-[70vh] rounded-t-2xl border-t border-[#202225] bg-[#1e1f22] pb-[env(safe-area-inset-bottom)] md:hidden">
            <div className="flex h-10 items-center justify-between px-4">
              <span className="text-xs text-zinc-400">카메라</span>
              <button type="button" onClick={() => setOpen(false)} aria-label="닫기"><X size={18} className="text-zinc-400" /></button>
            </div>
            <div id="vc-grid-slot" className="h-[calc(70vh-2.5rem)]" />
          </div>
        </>
      )}
    </>
  );
}
