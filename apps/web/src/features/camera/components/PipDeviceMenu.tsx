'use client';

import { useState, useEffect, useRef } from 'react';
import { Settings } from 'lucide-react';
import { getMediaSettings, saveMediaSettings } from '@/lib/media-settings';
import { useCameraStore } from '../store';

/**
 * 채팅 카메라 PiP의 카메라·마이크 장치 선택 메뉴.
 *
 * - 열 때 enumerateDevices()로 videoinput·audioinput 목록 로드.
 * - 마이크 라벨이 비어 있으면(권한 미부여) getUserMedia({audio:true})로 권한을 1회 얻어
 *   라벨을 채운 뒤 트랙을 즉시 해제(채팅엔 마이크 스트림 유지 안 함, 미리보기 없음).
 * - 카메라 선택: videoInputId 저장 + userEnabled false→true 토글로 useCamera 재시작
 *   (기존 CameraDeviceMenu 트릭 이식 — 트랙 ended 대기/최대 300ms 안전장치).
 * - 마이크 선택: audioInputId 저장만(채팅엔 마이크 트랙이 없어 재시작 불필요).
 */
export function PipDeviceMenu() {
  const [open, setOpen] = useState(false);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [camId, setCamId] = useState<string | undefined>(() => getMediaSettings().videoInputId);
  const [micId, setMicId] = useState<string | undefined>(() => getMediaSettings().audioInputId);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    async function load() {
      if (!navigator.mediaDevices?.enumerateDevices) {
        setCams([]);
        setMics([]);
        return;
      }
      let all = await navigator.mediaDevices.enumerateDevices();
      if (cancelled) return;
      const micList = all.filter((d) => d.kind === 'audioinput' && d.deviceId);
      const needLabel = micList.length > 0 && micList.every((d) => !d.label);
      if (needLabel && navigator.mediaDevices.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach((t) => t.stop());
          all = await navigator.mediaDevices.enumerateDevices();
        } catch {
          // 권한 거부 — 익명 라벨 유지, 재요청 안 함
        }
      }
      if (cancelled) return;
      setCams(all.filter((d) => d.kind === 'videoinput' && d.deviceId));
      setMics(all.filter((d) => d.kind === 'audioinput' && d.deviceId));
    }
    void load();
    return () => {
      cancelled = true;
    };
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

  function selectCamera(deviceId: string) {
    setCamId(deviceId);
    saveMediaSettings({ videoInputId: deviceId });
    setOpen(false);
    // useCamera 재시작 트릭 — userEnabled false→true 토글로 새 deviceId 적용.
    // 기존 트랙 ended 후 재활성(최대 300ms timeout 안전장치).
    const { setUserEnabled, localStream } = useCameraStore.getState();
    const tracks = localStream?.getTracks() ?? [];
    setUserEnabled(false);
    if (tracks.length === 0) {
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
      track.addEventListener(
        'ended',
        () => {
          endedCount++;
          if (endedCount === tracks.length) {
            clearTimeout(timer);
            reenable();
          }
        },
        { once: true },
      );
    }
  }

  function selectMic(deviceId: string) {
    setMicId(deviceId);
    saveMediaSettings({ audioInputId: deviceId });
    setOpen(false);
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="rounded p-1.5 bg-zinc-700 text-zinc-300 hover:bg-zinc-600"
        aria-label="카메라·마이크 변경"
        title="카메라·마이크 변경"
      >
        <Settings size={14} />
      </button>
      {open && (
        <div className="absolute bottom-full right-0 z-[95] mb-1 min-w-[220px] rounded-lg border border-zinc-700 bg-zinc-900 p-1 text-sm text-zinc-100 shadow-xl">
          <div className="px-3 py-1 text-xs font-semibold text-zinc-500">카메라</div>
          {cams.length === 0 ? (
            <div className="px-3 py-1.5 text-zinc-500">카메라 없음</div>
          ) : (
            cams.map((d) => (
              <button
                key={d.deviceId}
                type="button"
                onClick={() => selectCamera(d.deviceId)}
                className={`flex w-full items-center gap-2 rounded px-3 py-1.5 text-left hover:bg-zinc-800 ${
                  d.deviceId === camId ? 'text-orange-400' : ''
                }`}
              >
                <span className="truncate">{d.label || `카메라 ${d.deviceId.slice(0, 6)}`}</span>
              </button>
            ))
          )}
          <div className="mt-1 px-3 py-1 text-xs font-semibold text-zinc-500">마이크</div>
          {mics.length === 0 ? (
            <div className="px-3 py-1.5 text-zinc-500">마이크 없음</div>
          ) : (
            mics.map((d) => (
              <button
                key={d.deviceId}
                type="button"
                onClick={() => selectMic(d.deviceId)}
                className={`flex w-full items-center gap-2 rounded px-3 py-1.5 text-left hover:bg-zinc-800 ${
                  d.deviceId === micId ? 'text-orange-400' : ''
                }`}
              >
                <span className="truncate">{d.label || `마이크 ${d.deviceId.slice(0, 6)}`}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
