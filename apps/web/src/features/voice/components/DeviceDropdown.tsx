'use client';
import { useEffect, useState } from 'react';
import { Track } from 'livekit-client';
import { ChevronDown } from 'lucide-react';
import { useLocalParticipant } from '@livekit/components-react';
import { getDeviceFallbackLabel, filterEnumeratedDevices } from './_lib';
import { useCameraStore } from '@/features/camera/store';

export function DeviceDropdown({ kind, participant }: {
  kind: MediaDeviceKind;
  participant: ReturnType<typeof useLocalParticipant>['localParticipant'];
}) {
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    if (!open) return;
    if (!navigator.mediaDevices?.enumerateDevices) { setDevices([]); return; }
    navigator.mediaDevices.enumerateDevices()
      .then((all) => setDevices(filterEnumeratedDevices(all, kind)))
      .catch(() => setDevices([]));
  }, [open, kind]);

  async function selectDevice(deviceId: string) {
    if (kind === 'audioinput') {
      await participant.setMicrophoneEnabled(true);
      const pub = participant.getTrackPublication(Track.Source.Microphone);
      if (pub?.track) await pub.track.setDeviceId(deviceId);
    } else if (kind === 'videoinput') {
      // 장치 선택 = 카메라 사용 의도 → 룸 카메라 ON 상태로 표시·복원되게.
      useCameraStore.getState().setRoomCameraOn(true);
      await participant.setCameraEnabled(true);
      const pub = participant.getTrackPublication(Track.Source.Camera);
      if (pub?.track) await pub.track.setDeviceId(deviceId);
    }
    setOpen(false);
  }

  return (
    <div className="relative">
      <button onClick={() => setOpen((v) => !v)} className="rounded-r-full p-2 text-muted-foreground hover:text-foreground-strong transition-colors">
        <ChevronDown size={14} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute bottom-full right-0 mb-2 z-50 w-64 rounded-lg border border-border-strong bg-surface-raised dark:border-control dark:bg-hover py-1 shadow-xl">
            <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-subtle-foreground">
              {kind === 'audioinput' ? '마이크 선택' : '카메라 선택'}
            </div>
            {devices.length === 0 && <div className="px-3 py-2 text-xs text-subtle-foreground">장비를 찾을 수 없습니다</div>}
            {devices.map((d) => (
              <button key={d.deviceId} onClick={() => selectDevice(d.deviceId)}
                className="w-full truncate px-3 py-2 text-left text-xs text-hover-foreground hover:bg-control">
                {d.label || getDeviceFallbackLabel(kind, d.deviceId)}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
