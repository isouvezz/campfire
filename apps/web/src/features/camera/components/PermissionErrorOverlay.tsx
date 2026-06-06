'use client';

import { useEffect } from 'react';
import { MicOff } from 'lucide-react';

interface Props {
  error: string;
  onClose: () => void;
}

/**
 * LiveKit 룸(강의/라운지/음성채널) 진입 시 카메라·마이크 권한 거부로 미디어 트랙을
 * 받지 못할 때 룸 내부에 노출되는 overlay.
 *
 * 전역 OS 차단 모달(CameraOsBlockedModal)과 시각 통일 (zinc-900, 같은 button style)
 * 단 룸 내부 컨텍스트라 `absolute` positioned (CameraOsBlockedModal은 `fixed`).
 */
export function PermissionErrorOverlay({ error, onClose }: Props) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="카메라·마이크 권한 오류"
      className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm"
    >
      <div className="max-w-md rounded-lg bg-modal p-6 text-foreground shadow-xl">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-500/20">
          <MicOff size={24} className="text-red-400" />
        </div>
        <h3 className="mb-1 text-center text-base font-semibold text-foreground-strong">
          카메라·마이크 권한 필요
        </h3>
        <p className="mb-3 text-center text-sm text-hover-foreground">{error}</p>
        <p className="mb-5 text-center text-xs text-muted-foreground">
          브라우저 주소창 좌측의 자물쇠 아이콘 → 권한에서 카메라·마이크를 허용해 주세요.
        </p>
        <div className="flex justify-center">
          <button
            onClick={onClose}
            className="rounded bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-500"
          >
            확인
          </button>
        </div>
      </div>
    </div>
  );
}
