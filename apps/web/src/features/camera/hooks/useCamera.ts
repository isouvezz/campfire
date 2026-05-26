'use client';

import { useEffect } from 'react';
import { useCameraStore } from '../store';
import { getMediaSettings } from '@/lib/media-settings';

/**
 * 글로벌 카메라 lifecycle hook.
 *
 * - AppShell mount 시 자동 getUserMedia 시도. 권한 거부 시 store.permissionState='denied'.
 * - store.isInRoom true → raw stream 해제 (강의/라운지/음성채널이 LiveKit으로 카메라 점유).
 * - store.isInRoom false 복귀 → 재시도.
 *
 * 한 페이지에 1회만 호출 (AppShell). 다른 컴포넌트는 useCameraStore로 state 구독.
 */
export function useCamera(): void {
  useEffect(() => {
    let mounted = true;
    let activeStream: MediaStream | null = null;

    async function start() {
      if (!mounted) return;
      try {
        const settings = getMediaSettings();
        // deviceId가 지정된 경우 facingMode와 동시에 전달하면 mobile에서 OverconstrainedError 또는
        // 엉뚱한 카메라 선택 문제가 발생하므로 deviceId가 있을 때는 facingMode를 제거한다.
        const videoConstraint: MediaTrackConstraints = settings.videoInputId
          ? { deviceId: { ideal: settings.videoInputId } }
          : { facingMode: 'user' };
        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
        });
        if (!mounted) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        activeStream = stream;
        useCameraStore.getState().setLocalStream(stream);
        useCameraStore.getState().setPermissionState('granted');
      } catch (e) {
        if (!mounted) return;
        useCameraStore.getState().setLocalStream(null);
        const name = (e as Error).name;
        useCameraStore.getState().setPermissionState(name === 'NotAllowedError' ? 'denied' : 'prompt');
      }
    }

    function stop() {
      if (activeStream) {
        activeStream.getTracks().forEach((t) => t.stop());
        activeStream = null;
      }
      useCameraStore.getState().setLocalStream(null);
    }

    // T3: shouldRun = 룸 밖 + 사용자가 명시적으로 끄지 않은 경우만 카메라 ON
    const shouldRun = (s: ReturnType<typeof useCameraStore.getState>) =>
      !s.isInRoom && s.userEnabled;

    // T6: 룸 leave 직후 LiveKit이 카메라 release하기까지 약간의 여유.
    // 즉시 startCamera 시 Windows + 일부 webcam에서 OS 카메라 단일 점유 충돌.
    const RESTART_DELAY_MS = 200;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    function scheduleStart() {
      if (restartTimer) clearTimeout(restartTimer);
      restartTimer = setTimeout(() => { restartTimer = null; void start(); }, RESTART_DELAY_MS);
    }
    function cancelScheduledStart() {
      if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
    }

    // camera-enable-request: CameraPromptModal의 "카메라 켜기" 버튼 → 채팅(룸 밖) 컨텍스트에서 카메라 ON
    function onEnableRequest() {
      useCameraStore.getState().setUserEnabled(true);
    }
    window.addEventListener('camera-enable-request', onEnableRequest);

    // 최초 1회 — 즉시 시작 (delay 없음)
    if (shouldRun(useCameraStore.getState())) {
      start();
    }

    // isInRoom 또는 userEnabled 변화만 watch
    const unsubscribe = useCameraStore.subscribe((s, prev) => {
      if (s.isInRoom === prev.isInRoom && s.userEnabled === prev.userEnabled) return;
      if (shouldRun(s)) {
        // 룸 leave (isInRoom 변화로 진입) → delay 후 start. 단 userEnabled false → true만 변화한 경우엔 즉시 start.
        const isLeavingRoom = prev.isInRoom && !s.isInRoom;
        if (isLeavingRoom) scheduleStart();
        else start();
      } else {
        cancelScheduledStart();
        stop();
      }
    });

    return () => {
      mounted = false;
      if (restartTimer) clearTimeout(restartTimer);
      window.removeEventListener('camera-enable-request', onEnableRequest);
      unsubscribe();
      stop();
    };
  }, []);
}
