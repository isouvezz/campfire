'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import { useEnsureRoom } from '@livekit/components-react';
import { PortalPopover } from '@/components/ui/PortalPopover';

/** 장비 선택 드롭다운 (음성 채널과 동일) */
export function DeviceDropdown({ kind }: { kind: MediaDeviceKind }) {
  const room = useEnsureRoom();
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const btnRef = useRef<HTMLButtonElement>(null);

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
    try {
      await room.switchActiveDevice(livekitKind, deviceId);
    } catch (err) {
      // 장치 교체 실패(예: enumerate 직후 분리)해도 드롭다운은 닫아 멈춤 방지.
      console.warn('[DeviceDropdown] switchActiveDevice 실패:', err);
    }
    setOpen(false);
  }

  return (
    <div className="relative">
      <button
        ref={btnRef}
        onClick={() => setOpen((v) => !v)}
        className="rounded-r-full p-2 text-muted-foreground hover:text-foreground-strong transition-colors"
      >
        <ChevronDown size={14} />
      </button>
      <PortalPopover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={btnRef}
        align="right"
        panelClassName="w-64 rounded-lg border border-border-strong bg-surface-raised dark:border-control dark:bg-hover py-1 shadow-xl"
      >
        <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-subtle-foreground">
          {kind === 'audioinput' ? '마이크 선택' : '카메라 선택'}
        </div>
        {devices.length === 0 && (
          <div className="px-3 py-2 text-xs text-subtle-foreground">장비를 찾을 수 없습니다</div>
        )}
        {devices.map((d) => (
          <button
            key={d.deviceId}
            onClick={() => selectDevice(d.deviceId)}
            className="w-full truncate px-3 py-2 text-left text-xs text-hover-foreground hover:bg-control"
          >
            {d.label || `${kind === 'audioinput' ? '마이크' : '카메라'} ${d.deviceId.slice(0, 8)}`}
          </button>
        ))}
      </PortalPopover>
    </div>
  );
}
