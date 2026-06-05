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
      const settings = getMediaSettings();
      try {
        // 지정된 카메라로 전환하려면 exact가 필요하다. ideal은 비강제 선호라 Chrome이
        // 기존/기본 카메라를 그대로 두는 경우가 있어 실제로 전환되지 않는다.
        // (deviceId가 있을 때는 facingMode를 제거 — 동시 전달 시 mobile에서 OverconstrainedError)
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: settings.videoInputId
              ? { deviceId: { exact: settings.videoInputId } }
              : { facingMode: 'user' },
          });
        } catch (err) {
          // 저장된 카메라가 사라진 경우(OverconstrainedError) 기본 카메라로 폴백.
          if (settings.videoInputId && (err as Error).name === 'OverconstrainedError') {
            stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
          } else {
            throw err;
          }
        }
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
      const stopped = activeStream;
      if (activeStream) {
        activeStream.getTracks().forEach((t) => t.stop());
        activeStream = null;
      }
      // 끝낸 채팅 stream이 captureStream으로도 참조 중이면 함께 null.
      // 음성 프리조인(isInRoom=true·RoomCameraSync 미마운트)에서 죽은 stream이 captureStream에
      // 남아 출석 캡쳐가 CAPTURE_FAILED(검은 프레임)로 오기록되는 것을 방지.
      // RoomCameraSync는 별도 room MediaStream을 set하므로 참조가 달라 실제 룸은 영향 없음.
      const store = useCameraStore.getState();
      if (stopped && store.captureStream === stopped) {
        store.setCaptureStream(null);
      }
      store.setLocalStream(null);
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

    // 최초 1회 — 즉시 시작. monitoringEnabled=false면 자동 시작 안 함(수동 토글로만 켜짐).
    if (shouldRun(useCameraStore.getState()) && useCameraStore.getState().monitoringEnabled) {
      start();
    }

    const unsubscribe = useCameraStore.subscribe((s, prev) => {
      const changed =
        s.isInRoom !== prev.isInRoom ||
        s.userEnabled !== prev.userEnabled ||
        s.monitoringEnabled !== prev.monitoringEnabled;
      if (!changed) return;

      // 사용자가 방금 명시적으로 켠 경우(false→true)는 monitoring과 무관하게 시작 허용.
      const userJustEnabled = !prev.userEnabled && s.userEnabled;
      const allowAuto = s.monitoringEnabled || userJustEnabled;

      if (shouldRun(s) && allowAuto) {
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
