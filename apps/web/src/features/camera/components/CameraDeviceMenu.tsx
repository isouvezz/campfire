'use client';

import { useState, useEffect, useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import { getMediaSettings, saveMediaSettings } from '@/lib/media-settings';
import { useCameraStore } from '../store';

/**
 * 채팅 탭 카메라 device 선택 dropdown.
 *
 * 강의 탭의 DeviceDropdown(LiveKit useLocalParticipant 의존)을 LiveKit 없이 구현.
 * - 클릭 시 enumerateDevices()로 비디오 카메라 목록 fetch
 * - 선택 시 mediaSettings.videoInputId 저장
 * - useCamera hook이 mediaSettings를 다음 startCamera에서 읽으므로, userEnabled
 *   false → true 토글로 hook을 재시작시켜 즉시 device 교체
 */
export function CameraDeviceMenu() {
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [currentId, setCurrentId] = useState<string | undefined>(() => getMediaSettings().videoInputId);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    if (!navigator.mediaDevices?.enumerateDevices) {
      setDevices([]);
      return;
    }
    navigator.mediaDevices.enumerateDevices()
      .then((all) => setDevices(all.filter((d) => d.kind === 'videoinput' && d.deviceId)))
      .catch(() => setDevices([]));
  }, [open]);

  // 외부 클릭으로 닫기
  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  function selectDevice(deviceId: string) {
    setCurrentId(deviceId);
    const cur = getMediaSettings();
    saveMediaSettings({ ...cur, videoInputId: deviceId });
    setOpen(false);
    // hook restart 트릭 — userEnabled false → true 토글로 useCamera가 새 deviceId 읽기.
    // 기존 트랙이 'ended' 상태가 된 뒤 re-enable해야 OS 카메라 잠금 해제 후 새 getUserMedia 실행됨.
    // 최대 300ms timeout 보장 (OS가 느린 경우에도 안전).
    const { setUserEnabled, localStream } = useCameraStore.getState();
    const tracks = localStream?.getTracks() ?? [];
    setUserEnabled(false);
    if (tracks.length === 0) {
      // 스트림이 없으면 즉시 재활성화
      setUserEnabled(true);
      return;
    }
    let settled = false;
    function reenable() {
      if (settled) return;
      settled = true;
      setUserEnabled(true);
    }
    const timer = setTimeout(reenable, 300);
    let endedCount = 0;
    for (const track of tracks) {
      track.addEventListener('ended', () => {
        endedCount++;
        if (endedCount === tracks.length) {
          clearTimeout(timer);
          reenable();
        }
      }, { once: true });
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
        aria-label="카메라 변경"
        title="카메라 변경"
      >
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-1 min-w-[220px] rounded-lg border border-zinc-700 bg-zinc-900 p-1 text-sm text-zinc-100 shadow-xl">
          {devices.length === 0 ? (
            <div className="px-3 py-2 text-zinc-500">카메라 없음</div>
          ) : (
            devices.map((d) => (
              <button
                key={d.deviceId}
                type="button"
                onClick={() => selectDevice(d.deviceId)}
                className={`flex w-full items-center gap-2 rounded px-3 py-1.5 text-left hover:bg-zinc-800 ${
                  d.deviceId === currentId ? 'text-orange-400' : ''
                }`}
              >
                <span className="truncate">{d.label || `Camera ${d.deviceId.slice(0, 6)}`}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
