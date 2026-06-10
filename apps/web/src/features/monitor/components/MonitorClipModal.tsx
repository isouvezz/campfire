'use client';

import { useEffect } from 'react';
import { X, VideoOff, AlertTriangle } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';

interface MonitorClipModalProps {
  requestId: string;
  status: 'READY' | 'CAMERA_OFF' | 'FAILED';
  userName: string;
  /** 헤더 아바타 색상 일관성용(목록에서 전달). 없으면 이름 기반. */
  userId?: string;
  onClose: () => void;
}

export function MonitorClipModal({ requestId, status, userName, userId, onClose }: MonitorClipModalProps) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-[680px] max-w-[94vw] overflow-hidden rounded-2xl border border-border-strong bg-popover shadow-2xl animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 헤더 */}
        <div className="flex items-center gap-2.5 border-b border-border-strong px-4 py-3">
          <Avatar userId={userId ?? userName} name={userName} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-foreground-strong">{userName}</p>
            <p className="text-[11px] text-subtle-foreground">모니터 클립</p>
          </div>
          <button
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground-strong"
            aria-label="닫기"
          >
            <X size={16} />
          </button>
        </div>

        {/* 본문 */}
        {status === 'READY' ? (
          // muted=자동재생 정책 통과(클립은 영상 전용), playsInline=iOS 전체화면 방지
          <video
            src={`/api/v1/monitor-clips/${requestId}/video`}
            controls
            autoPlay
            muted
            playsInline
            className="block w-full bg-black"
          />
        ) : (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-raised text-subtle-foreground">
              {status === 'CAMERA_OFF' ? <VideoOff size={22} /> : <AlertTriangle size={22} className="text-red-500/80" />}
            </span>
            <p className="text-sm text-muted-foreground">
              {status === 'CAMERA_OFF'
                ? '대상의 카메라가 꺼져 있어 캡쳐하지 못했어요.'
                : '클립 생성에 실패했어요. 다시 시도해 주세요.'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
