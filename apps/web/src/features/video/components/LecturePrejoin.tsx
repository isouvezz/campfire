'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Video } from 'lucide-react';
import { getMediaSettings, saveMediaSettings } from '@/lib/media-settings';
import { MicLevelMeter } from '@/features/camera/components/MicLevelMeter';
import { getMediaPermissionMessageFromError } from './_lib';

interface Props {
  isConnecting: boolean;
  error: string | null;
  onJoin: () => void;
}

export function LecturePrejoin({ isConnecting, error, onJoin }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [permErr, setPermErr] = useState<string | null>(null);
  const [videoInputId, setVideoInputId] = useState<string | undefined>(() => getMediaSettings().videoInputId);
  const [audioInputId, setAudioInputId] = useState<string | undefined>(() => getMediaSettings().audioInputId);
  const acquireGenRef = useRef(0);

  const stopStream = useCallback(() => {
    acquireGenRef.current++;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setStream(null);
  }, []);

  const acquire = useCallback(async (vId?: string, aId?: string) => {
    const gen = ++acquireGenRef.current;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setPermErr(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: vId ? { deviceId: { exact: vId } } : { facingMode: 'user' },
        audio: aId ? { deviceId: { exact: aId } } : true,
      });
      // 이 acquire가 취소됨(언마운트/조인/다른 기기선택) → 늦게 온 스트림 즉시 정리하고 종료
      if (gen !== acquireGenRef.current) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = s;
      setStream(s);
      const vId2 = s.getVideoTracks()[0]?.getSettings().deviceId;
      const aId2 = s.getAudioTracks()[0]?.getSettings().deviceId;
      if (vId2) setVideoInputId(vId2);
      if (aId2) setAudioInputId(aId2);
      const devs = await navigator.mediaDevices.enumerateDevices();
      if (gen !== acquireGenRef.current) return;
      setCameras(devs.filter((d) => d.kind === 'videoinput'));
      setMics(devs.filter((d) => d.kind === 'audioinput'));
    } catch (err) {
      if (gen !== acquireGenRef.current) return;
      setPermErr(getMediaPermissionMessageFromError(err as Error) ?? '카메라·마이크를 사용할 수 없습니다.');
    }
  }, []);

  const acquireRef = useRef(acquire);
  const stopStreamRef = useRef(stopStream);
  acquireRef.current = acquire;
  stopStreamRef.current = stopStream;

  useEffect(() => {
    const { videoInputId: vId, audioInputId: aId } = getMediaSettings();
    void acquireRef.current(vId, aId);
    return () => stopStreamRef.current();
  }, []);

  useEffect(() => {
    if (videoRef.current && stream) videoRef.current.srcObject = stream;
  }, [stream]);

  function onCameraChange(id: string) {
    setVideoInputId(id);
    saveMediaSettings({ videoInputId: id });
    void acquire(id, audioInputId);
  }
  function onMicChange(id: string) {
    setAudioInputId(id);
    saveMediaSettings({ audioInputId: id });
    void acquire(videoInputId, id);
  }
  function handleJoin() {
    stopStream();
    onJoin();
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-4">
      <p className="text-zinc-300">전체 강의실 강의 세션에 참여하시겠습니까?</p>

      {permErr ? (
        <div className="flex w-full max-w-sm flex-col items-center gap-2 rounded-lg bg-zinc-800 p-4 text-center">
          <Video size={32} className="text-zinc-600" />
          <p className="text-sm text-red-300">{permErr}</p>
          <p className="text-xs text-zinc-500">브라우저 주소창 좌측 자물쇠 아이콘 → 권한에서 카메라·마이크를 허용해 주세요.</p>
          <button
            type="button"
            onClick={() => void acquire(videoInputId, audioInputId)}
            className="mt-1 rounded-md bg-zinc-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-600"
          >
            다시 시도
          </button>
        </div>
      ) : (
        <div className="flex w-full max-w-sm flex-col items-center gap-3">
          <video ref={videoRef} autoPlay muted playsInline className="aspect-video w-full -scale-x-100 rounded-lg bg-black object-cover" />
          <MicLevelMeter stream={stream} />
          <div className="flex w-full flex-col gap-2">
            <select
              aria-label="카메라 선택"
              value={videoInputId ?? ''}
              onChange={(e) => onCameraChange(e.target.value)}
              className="rounded bg-zinc-800 px-2 py-1.5 text-sm text-white"
            >
              {cameras.length === 0 && <option value="">카메라 없음</option>}
              {cameras.map((c) => <option key={c.deviceId} value={c.deviceId}>{c.label || '카메라'}</option>)}
            </select>
            <select
              aria-label="마이크 선택"
              value={audioInputId ?? ''}
              onChange={(e) => onMicChange(e.target.value)}
              className="rounded bg-zinc-800 px-2 py-1.5 text-sm text-white"
            >
              {mics.length === 0 && <option value="">마이크 없음</option>}
              {mics.map((m) => <option key={m.deviceId} value={m.deviceId}>{m.label || '마이크'}</option>)}
            </select>
          </div>
        </div>
      )}

      {error && <p className="text-sm text-red-400">{error}</p>}
      <button
        type="button"
        onClick={handleJoin}
        disabled={isConnecting}
        className="rounded-lg bg-orange-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isConnecting ? '연결 중...' : '강의 참여'}
      </button>
    </div>
  );
}
