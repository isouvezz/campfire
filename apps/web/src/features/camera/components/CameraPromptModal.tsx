'use client';
import { useCameraStore } from '../store';

/** 캡쳐 시 카메라 OFF + 다른 기기도 미캡쳐일 때 띄우는 강제 모달. 클릭 전까지 유지. */
export function CameraPromptModal() {
  const pending = useCameraStore((s) => s.pendingCaptureModal);
  const setPending = useCameraStore((s) => s.setPendingCaptureModal);
  const monitoringEnabled = useCameraStore((s) => s.monitoringEnabled);
  if (!pending) return null;
  if (!monitoringEnabled) return null;

  function enableCamera() {
    window.dispatchEvent(new CustomEvent('camera-enable-request'));
    setPending(null);
  }
  function skip() {
    const { jobId, classId } = pending!;
    void fetch('/api/v1/camera-captures/skip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, classId, reason: 'CAMERA_OFF' }),
    }).catch(() => {});
    setPending(null);
  }

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="mx-4 max-w-sm rounded-xl bg-surface-panel p-6 text-center shadow-2xl">
        <div className="mb-2 text-4xl">📷</div>
        <h2 className="text-lg font-bold text-foreground-strong">카메라를 켜 주세요</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          수업 참여 확인을 위해 카메라가 필요합니다.
          <br />
          아래 &lsquo;카메라 켜기&rsquo;를 눌러 주세요.
        </p>
        <div className="mt-5 flex gap-2">
          <button
            onClick={enableCamera}
            className="flex-1 rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-500"
          >
            카메라 켜기
          </button>
          <button
            onClick={skip}
            className="flex-1 rounded-lg bg-control px-4 py-2 text-sm font-semibold text-foreground-bright hover:bg-control-strong"
          >
            넘어가기
          </button>
        </div>
      </div>
    </div>
  );
}
