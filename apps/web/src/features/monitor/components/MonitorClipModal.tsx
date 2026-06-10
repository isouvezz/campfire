'use client';

interface MonitorClipModalProps {
  requestId: string;
  status: 'READY' | 'CAMERA_OFF' | 'FAILED';
  userName: string;
  onClose: () => void;
}

export function MonitorClipModal({ requestId, status, userName, onClose }: MonitorClipModalProps) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60" onClick={onClose}>
      <div className="w-[640px] max-w-[92vw] rounded-xl border border-border-strong bg-popover p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-3 text-sm font-semibold text-foreground-strong">{userName} 모니터 클립</h3>
        {status === 'READY' ? (
          // muted=자동재생 정책 통과(클립은 영상 전용), playsInline=iOS 전체화면 방지
          <video src={`/api/v1/monitor-clips/${requestId}/video`} controls autoPlay muted playsInline className="w-full rounded-md bg-black" />
        ) : (
          <p className="py-8 text-center text-sm text-subtle-foreground">
            {status === 'CAMERA_OFF' ? '대상 사용자의 카메라가 꺼져 있어 캡쳐하지 못했습니다.' : '클립 생성에 실패했습니다. 다시 시도해 주세요.'}
          </p>
        )}
        <div className="mt-3 text-right">
          <button onClick={onClose} className="rounded-md bg-hover px-3 py-1.5 text-sm text-hover-foreground hover:bg-control">닫기</button>
        </div>
      </div>
    </div>
  );
}
