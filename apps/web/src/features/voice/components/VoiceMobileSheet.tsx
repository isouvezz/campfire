'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronUp, X } from 'lucide-react';
import { useIsDesktop } from '@/lib/use-media-query';
import { isNativeMobile, pushBackHandler } from '@/lib/mobile-bridge';

/**
 * 모바일 전용(md 미만): 접속 중 카메라 그리드를 바텀시트로 연다.
 * 시트가 열리면 #vc-grid-slot을 제공 → VoiceRoom의 그리드 portal이 여기에 그려진다.
 * 데스크톱에선 VoiceChannelView가 메인에 슬롯을 제공하므로, 이 컴포넌트는 md:hidden이며
 * 데스크톱에서 #vc-grid-slot이 동시에 둘 생기지 않는다(VoiceChannelView 메인은 데스크톱에서만 마운트).
 */
export function VoiceMobileSheet() {
  const isDesktop = useIsDesktop();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const sheetOpen = !isDesktop && open;

  useEffect(() => {
    // 시트 open/close 또는 브레이크포인트 교차 시 그리드 portal이 슬롯을 다시 찾도록 알림.
    // 데스크톱으로 리사이즈되면 이 시트의 슬롯은 언마운트되고(아래 !isDesktop 가드),
    // VoiceChannelView 메인 슬롯이 마운트되므로 portal이 올바른 슬롯을 다시 잡아야 한다.
    const t = setTimeout(() => window.dispatchEvent(new Event('vc-grid-slot-changed')), 0);
    return () => clearTimeout(t);
  }, [open, isDesktop]);

  // Escape로 닫기 — 시트가 열려 있을 때만.
  useEffect(() => {
    if (!sheetOpen) return;
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setOpen(false); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sheetOpen]);

  // 초기 포커스(닫기 버튼)·닫힐 때 트리거로 포커스 복원.
  useEffect(() => {
    if (!sheetOpen) return;
    const trigger = triggerRef.current;
    closeRef.current?.focus();
    return () => { trigger?.focus(); };
  }, [sheetOpen]);

  // 바디 스크롤 락 — 시트가 열려 있는 동안.
  useEffect(() => {
    if (!sheetOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [sheetOpen]);

  // 네이티브 안드로이드 백버튼 — 시트가 열려 있으면 앱 최소화 대신 닫는다.
  useEffect(() => {
    if (!sheetOpen || !isNativeMobile()) return;
    return pushBackHandler(() => { setOpen(false); return true; });
  }, [sheetOpen]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-[calc(8.5rem+env(safe-area-inset-bottom))] right-4 z-40 flex items-center gap-1.5 rounded-full border border-[#202225] bg-[#232428] px-3 py-2 text-xs text-zinc-200 shadow-xl md:hidden"
      >
        <ChevronUp size={14} /> 카메라 보기
      </button>
      {sheetOpen && (
        <>
          <div className="fixed inset-0 z-[80] bg-black/50 md:hidden" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="카메라"
            className="fixed inset-x-0 bottom-0 z-[81] h-[70vh] rounded-t-2xl border-t border-[#202225] bg-[#1e1f22] pb-[env(safe-area-inset-bottom)] md:hidden"
          >
            <div className="flex h-10 items-center justify-between px-4">
              <span className="text-xs text-zinc-400">카메라</span>
              <button ref={closeRef} type="button" onClick={() => setOpen(false)} aria-label="닫기" className="-m-2 p-2"><X size={18} className="text-zinc-400" /></button>
            </div>
            <div id="vc-grid-slot" className="h-[calc(70vh-2.5rem-env(safe-area-inset-bottom,0px))]" />
          </div>
        </>
      )}
    </>
  );
}
