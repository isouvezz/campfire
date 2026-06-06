'use client';

import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';

interface Props {
  onClose: () => void;
}

/**
 * 카메라 권한이 OS 레벨에서 차단됐을 때 노출되는 안내 모달.
 * Spec §3 S4의 카피 그대로.
 */
export function CameraOsBlockedModal({ onClose }: Props) {
  useEscClose(onClose);
  const focusTrapRef = useFocusTrap<HTMLDivElement>();
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onClick={onClose}
    >
      <div
        ref={focusTrapRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="camera-os-blocked-title"
        className="max-w-md rounded-lg bg-modal p-6 text-foreground shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="camera-os-blocked-title" className="text-lg font-semibold">
          카메라 권한이 차단되었습니다
        </h2>
        <p className="mt-3 text-sm text-hover-foreground">
          브라우저는 허용했지만 운영체제 설정에서 카메라 접근이 차단되어 있습니다.
        </p>
        <ul className="mt-3 list-inside list-disc space-y-1 text-sm text-muted-foreground">
          <li>macOS: 시스템 설정 → 개인정보 보호 및 보안 → 카메라 → 브라우저 허용</li>
          <li>Windows: 설정 → 개인정보 → 카메라 → 데스크톱 앱이 카메라에 액세스 허용 ON</li>
        </ul>
        <p className="mt-3 text-sm text-hover-foreground">
          설정을 변경한 후 페이지를 새로고침해 주세요.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded px-3 py-1.5 text-sm text-hover-foreground hover:bg-hover"
          >
            나중에
          </button>
          <button
            onClick={() => window.location.reload()}
            className="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500"
          >
            새로고침
          </button>
        </div>
      </div>
    </div>
  );
}
