'use client';

import { useEffect } from 'react';

interface MonitorClipModalProps {
  requestId: string;
  userName: string;
  /** 캡션 보조 텍스트(예: "14:03 · 요청 매니저"). */
  subtitle?: string;
  onClose: () => void;
}

/** 재생 뷰어 — 캡쳐 모니터링 뷰어와 동일한 스타일(어두운 배경 위 중앙 미디어 + 캡션 + 코너 닫기). */
export function MonitorClipModal({ requestId, userName, subtitle, onClose }: MonitorClipModalProps) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/80 p-6" onClick={onClose}>
      <div className="relative" onClick={(e) => e.stopPropagation()}>
        {/* muted=자동재생 정책 통과(영상 전용), playsInline=iOS 전체화면 방지 */}
        <video
          src={`/api/v1/monitor-clips/${requestId}/video`}
          controls
          autoPlay
          muted
          playsInline
          className="max-h-[82vh] w-auto max-w-[88vw] rounded-lg bg-black shadow-2xl"
        />

        <div className="mt-2 text-center text-sm text-white">
          {userName}{subtitle ? <span className="text-zinc-400"> · {subtitle}</span> : null}
        </div>

        <button
          onClick={onClose}
          className="absolute -right-3 -top-3 flex h-8 w-8 items-center justify-center rounded-full bg-zinc-800 text-white hover:bg-zinc-700"
          aria-label="닫기"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
