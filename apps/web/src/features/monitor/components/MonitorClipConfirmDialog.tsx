'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Video, Loader2, Camera, ShieldCheck, Clock } from 'lucide-react';

/**
 * 영상 캡쳐 전 설명·확인 다이얼로그. "캡쳐하기" 클릭 시 해당 버튼에 로딩 표시(녹화·업로드 동안).
 * portal + z-[200]로 프로필 팝업 위에 항상 표시.
 */
export function MonitorClipConfirmDialog({
  userName,
  loading,
  onConfirm,
  onCancel,
}: {
  userName: string;
  loading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape' && !loading) onCancel(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onCancel, loading]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={() => { if (!loading) onCancel(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="영상 캡쳐 확인"
        className="w-full max-w-sm overflow-hidden rounded-2xl border border-border-strong bg-popover shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 헤더 — 아이콘 배지 */}
        <div className="flex flex-col items-center gap-3 px-6 pt-7 pb-2 text-center">
          <span className="relative flex h-12 w-12 items-center justify-center rounded-full bg-red-500/12 text-red-500">
            <Video size={22} />
            <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-popover" />
          </span>
          <h3 className="text-base font-semibold text-foreground-strong">
            <span className="text-red-500">{userName}</span>님 영상 캡쳐
          </h3>
        </div>

        {/* 설명 */}
        <div className="px-6 pb-1 pt-1">
          <p className="text-center text-[13px] leading-relaxed text-muted-foreground">
            지금 켜져 있는 카메라 화면을 짧은 영상으로 저장합니다.
          </p>
          <ul className="mt-4 space-y-2.5">
            <li className="flex items-start gap-2.5 text-[13px] text-foreground">
              <Clock size={15} className="mt-0.5 shrink-0 text-subtle-foreground" />
              <span>약 <b className="font-semibold text-foreground-strong">5초</b> 분량으로 녹화됩니다.</span>
            </li>
            <li className="flex items-start gap-2.5 text-[13px] text-foreground">
              <Camera size={15} className="mt-0.5 shrink-0 text-subtle-foreground" />
              <span>대상의 <b className="font-semibold text-foreground-strong">카메라가 켜져 있어야</b> 캡쳐됩니다. 꺼져 있으면 캡쳐되지 않아요.</span>
            </li>
            <li className="flex items-start gap-2.5 text-[13px] text-foreground">
              <ShieldCheck size={15} className="mt-0.5 shrink-0 text-subtle-foreground" />
              <span>캡쳐본은 <b className="font-semibold text-foreground-strong">매니저만</b> ‘모니터 클립’에서 확인할 수 있습니다.</span>
            </li>
          </ul>
        </div>

        {/* 액션 */}
        <div className="mt-5 flex gap-2 border-t border-border-strong/70 p-3">
          <button
            onClick={onCancel}
            disabled={loading}
            className="flex-1 rounded-lg px-4 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-hover hover:text-foreground-strong disabled:opacity-40"
          >
            취소
          </button>
          <button
            onClick={onConfirm}
            disabled={loading}
            className="flex flex-[1.4] items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-red-500 disabled:cursor-wait disabled:opacity-90"
          >
            {loading ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                <span>캡쳐 중…</span>
              </>
            ) : (
              <>
                <Video size={15} />
                <span>캡쳐하기</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
