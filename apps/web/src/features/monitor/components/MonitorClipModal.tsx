'use client';

import { useEffect } from 'react';
import { VideoOff, AlertTriangle } from 'lucide-react';

interface MonitorClipModalProps {
  requestId: string;
  status: 'READY' | 'CAMERA_OFF' | 'FAILED' | 'NO_RESPONSE';
  userName: string;
  /** 색상 일관성용(미사용 시 이름 기반). */
  userId?: string;
  /** 캡션 보조 텍스트(예: "14:03 · 요청 매니저"). */
  subtitle?: string;
  onClose: () => void;
}

/** 재생 뷰어 — 캡쳐 모니터링 뷰어와 동일한 스타일(어두운 배경 위 중앙 미디어 + 캡션 + 코너 닫기). */
export function MonitorClipModal({ requestId, status, userName, subtitle, onClose }: MonitorClipModalProps) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/80 p-6" onClick={onClose}>
      <div className="relative" onClick={(e) => e.stopPropagation()}>
        {status === 'READY' ? (
          // muted=자동재생 정책 통과(영상 전용), playsInline=iOS 전체화면 방지
          <video
            src={`/api/v1/monitor-clips/${requestId}/video`}
            controls
            autoPlay
            muted
            playsInline
            className="max-h-[82vh] w-auto max-w-[88vw] rounded-lg bg-black shadow-2xl"
          />
        ) : (
          <div className="flex w-[420px] max-w-[88vw] flex-col items-center gap-3 rounded-lg bg-zinc-900 px-6 py-14 text-center shadow-2xl">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-zinc-800 text-zinc-400">
              {status === 'CAMERA_OFF' ? <VideoOff size={22} /> : <AlertTriangle size={22} className="text-red-400/80" />}
            </span>
            <p className="text-sm text-zinc-300">
              {status === 'CAMERA_OFF'
                ? '대상의 카메라가 꺼져 있어 캡쳐하지 못했어요.'
                : status === 'NO_RESPONSE'
                  ? '대상이 응답하지 않았어요. 오프라인이거나 캠프파이어를 사용 중이 아닐 수 있어요.'
                  : '클립 생성에 실패했어요. 다시 시도해 주세요.'}
            </p>
          </div>
        )}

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
