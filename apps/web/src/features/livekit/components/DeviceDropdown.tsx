'use client';
import { useState, useEffect, useCallback } from 'react';
import { ChevronDown } from 'lucide-react';
import { useEnsureRoom } from '@livekit/components-react';

/** 장비 선택 드롭다운 (음성 채널과 동일) */
export function DeviceDropdown({ kind }: { kind: MediaDeviceKind }) {
  const room = useEnsureRoom();
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);

  const refreshDevices = useCallback(() => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      setDevices([]);
      return;
    }
    navigator.mediaDevices.enumerateDevices().then((all) => {
      setDevices(all.filter((d) => d.kind === kind && d.deviceId));
    }).catch(() => setDevices([]));
  }, [kind]);

  // 드롭다운 열릴 때 목록 갱신
  useEffect(() => {
    if (!open) return;
    refreshDevices();
  }, [open, refreshDevices]);

  // 기기 연결/해제 시 목록 자동 갱신 (R2-2)
  useEffect(() => {
    navigator.mediaDevices?.addEventListener('devicechange', refreshDevices);
    return () => {
      navigator.mediaDevices?.removeEventListener('devicechange', refreshDevices);
    };
  }, [refreshDevices]);

  async function selectDevice(deviceId: string) {
    // R2-1/R2-3: switchActiveDevice는 뮤트 상태를 변경하지 않고 트랙을 원자적으로 교체함
    const livekitKind: MediaDeviceKind =
      kind === 'audioinput' ? 'audioinput' : 'videoinput';
    await room.switchActiveDevice(livekitKind, deviceId);
    setOpen(false);
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="rounded-r-full p-2 text-zinc-400 hover:text-white transition-colors"
      >
        <ChevronDown size={14} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute bottom-full right-0 mb-2 z-50 w-64 rounded-lg border border-zinc-700 bg-zinc-800 py-1 shadow-xl">
            <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              {kind === 'audioinput' ? '마이크 선택' : '카메라 선택'}
            </div>
            {devices.length === 0 && (
              <div className="px-3 py-2 text-xs text-zinc-500">장비를 찾을 수 없습니다</div>
            )}
            {devices.map((d) => (
              <button
                key={d.deviceId}
                onClick={() => selectDevice(d.deviceId)}
                className="w-full truncate px-3 py-2 text-left text-xs text-zinc-300 hover:bg-zinc-700"
              >
                {d.label || `${kind === 'audioinput' ? '마이크' : '카메라'} ${d.deviceId.slice(0, 8)}`}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
