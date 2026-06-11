'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { Video, MessagesSquare } from 'lucide-react';
import { getMediaSettings, saveMediaSettings } from '@/lib/media-settings';
import { MicLevelMeter } from '@/features/camera/components/MicLevelMeter';
import { getPermissionUnblockGuide } from '@/features/camera/lib/permission-guide';
import { clientLog } from '@/lib/client-logger';

interface Props {
  isConnecting: boolean;
  error: string | null;
  /** 'open'이면 모더레이터 강의 열기 모드(AI 체크박스 노출, 버튼 라벨 변경). */
  mode?: 'join' | 'open';
  /** 상단 안내 문구 override. 미지정 시 강의 기본 문구. */
  prompt?: string;
  /** 입장 버튼 라벨 override. 미지정 시 강의 기본 라벨. */
  joinLabel?: string;
  /** false이면 입장 버튼 비활성. 기본 true. */
  canJoin?: boolean;
  /** canJoin=false일 때 버튼 위에 표시할 안내 문구. */
  disabledReason?: string;
  /** 마지막 연결 끊김 사유 — 배너 표시용. */
  lastDisconnectReason?: 'ended' | 'lost' | null;
  onJoin: (opts?: { aiSummaryEnabled: boolean }) => void;
  /** VideoPanel에서 관리하는 채팅 패널 열림 상태. */
  chatOpen?: boolean;
  /** 채팅 패널 토글 — VideoPanel이 주입. */
  onToggleChat?: () => void;
}

type PermState = 'denied' | 'nodevice' | 'other' | null;

export function LecturePrejoin({ isConnecting, error, mode = 'join', prompt, joinLabel, canJoin = true, disabledReason, lastDisconnectReason, onJoin, chatOpen, onToggleChat }: Props) {
  const { data: session } = useSession();
  // 카메라 OFF placeholder에 표시할 프로필 이니셜.
  const initial = (session?.user?.name?.trim()?.[0] ?? '?').toUpperCase();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [permState, setPermState] = useState<PermState>(null);
  const [mediaError, setMediaError] = useState<{ name: string; message: string } | null>(null);
  // 기기 취득 중 — mount 후 첫 getUserMedia가 완료(성공·실패)될 때까지 true
  const [acquiring, setAcquiring] = useState(true);
  const [videoInputId, setVideoInputId] = useState<string | undefined>(() => getMediaSettings().videoInputId);
  const [audioInputId, setAudioInputId] = useState<string | undefined>(() => getMediaSettings().audioInputId);
  const [aiSummaryEnabled, setAiSummaryEnabled] = useState(true);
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
    setPermState(null);
    setMediaError(null);
    setAcquiring(true);

    // 1차: 저장된 기기(있으면 exact)·facingMode. 실패 시 제약을 완전히 풀어 1회 재시도.
    // OverconstrainedError(저장된 deviceId가 이 기기에 없음 — 데스크톱 앱은 브라우저와 저장소 분리)나
    // 일부 환경의 facingMode 미지원 등 "권한 외" 실패를 폴백으로 회복한다.
    const getStream = (relaxed: boolean) => navigator.mediaDevices.getUserMedia({
      video: relaxed ? true : (vId ? { deviceId: { exact: vId } } : { facingMode: 'user' }),
      audio: relaxed ? true : (aId ? { deviceId: { exact: aId } } : true),
    });

    try {
      let s: MediaStream;
      try {
        s = await getStream(false);
      } catch (firstErr) {
        const fe = firstErr as Error;
        // 권한 거부는 재시도해도 동일 — 그대로 throw. 그 외는 제약 완화 후 재시도.
        if (fe.name === 'NotAllowedError') throw firstErr;
        clientLog.warn('media', 'prejoin getUserMedia 1차 실패 — 제약 완화 재시도', { name: fe.name, message: fe.message });
        s = await getStream(true);
      }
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
      setAcquiring(false);
    } catch (err) {
      if (gen !== acquireGenRef.current) return;
      const e = err as Error;
      clientLog.error('media', 'prejoin getUserMedia 실패', { name: e.name, message: e.message });
      setMediaError({ name: e.name, message: e.message });
      setPermState(e.name === 'NotAllowedError' ? 'denied' : e.name === 'NotFoundError' ? 'nodevice' : 'other');
      setAcquiring(false);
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

  // 권한이 설정에서 'granted'로 바뀌면 자동 복구(헛도는 재시도 방지). 미지원 브라우저는 skip.
  useEffect(() => {
    const perms = (navigator as Navigator & { permissions?: Permissions }).permissions;
    if (!perms?.query) return;
    let status: PermissionStatus | null = null;
    const onChange = () => {
      if (status?.state === 'granted') {
        const { videoInputId: vId, audioInputId: aId } = getMediaSettings();
        void acquireRef.current(vId, aId);
      }
    };
    perms.query({ name: 'camera' as PermissionName })
      .then((s) => { status = s; s.addEventListener('change', onChange); })
      .catch(() => { /* 미지원(구형 Safari 등) — 폴백: 다시 시도 버튼 */ });
    return () => { status?.removeEventListener('change', onChange); };
  }, []);

  useEffect(() => {
    if (videoRef.current && stream) videoRef.current.srcObject = stream;
  }, [stream, acquiring]);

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
    onJoin(mode === 'open' ? { aiSummaryEnabled } : undefined);
  }

  const retryButton = (
    <button
      type="button"
      onClick={() => void acquire(videoInputId, audioInputId)}
      className="mt-1 rounded-md bg-control px-3 py-1.5 text-xs font-medium text-foreground-strong hover:bg-control-strong"
    >
      다시 시도
    </button>
  );

  return (
    <div className="h-full overflow-y-auto">
      <div className="flex min-h-full flex-col items-center justify-center gap-4 p-4">
      {lastDisconnectReason === 'lost' && (
        <div className="w-full max-w-sm rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-center text-sm text-amber-600 dark:text-amber-300">
          연결이 끊겼습니다. 다시 참여하려면 아래 버튼을 누르세요.
        </div>
      )}
      <p className="text-hover-foreground">{prompt ?? (mode === 'open' ? '강의를 열고 참여합니다.' : '강의 세션에 참여하시겠습니까?')}</p>

      {permState === 'denied' ? (
        <div className="flex w-full max-w-sm flex-col gap-2 rounded-lg border border-border bg-surface p-4 dark:border-0 dark:bg-hover">
          <div className="flex items-center gap-2 text-sm text-red-600 dark:text-red-300">
            <Video size={18} className="shrink-0 text-subtle-foreground" />
            카메라·마이크 권한이 차단되어 있습니다.
          </div>
          <ol className="list-decimal space-y-1 pl-5 text-xs text-hover-foreground">
            {getPermissionUnblockGuide(navigator.userAgent).steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
          <p className="text-[11px] text-subtle-foreground">설정을 바꾸면 자동으로 적용됩니다. 적용되지 않으면 새로고침하세요.</p>
          <div className="flex justify-center">{retryButton}</div>
        </div>
      ) : permState === 'nodevice' ? (
        <div className="flex w-full max-w-sm flex-col items-center gap-2 rounded-lg border border-border bg-surface p-4 dark:border-0 dark:bg-hover text-center">
          <Video size={32} className="text-faint-foreground" />
          <p className="text-sm text-red-600 dark:text-red-300">카메라·마이크 장치를 찾을 수 없습니다.</p>
          <p className="text-xs text-subtle-foreground">장치를 연결한 뒤 다시 시도해 주세요.</p>
          {retryButton}
        </div>
      ) : permState === 'other' ? (
        <div className="flex w-full max-w-sm flex-col items-center gap-2 rounded-lg border border-border bg-surface p-4 dark:border-0 dark:bg-hover text-center">
          <Video size={32} className="text-faint-foreground" />
          <p className="text-sm text-red-600 dark:text-red-300">카메라·마이크를 사용할 수 없습니다.</p>
          <p className="text-xs text-subtle-foreground">다른 앱이 카메라를 사용 중이거나 기기 접근에 실패했습니다. 카메라를 쓰는 다른 앱·탭을 닫고 다시 시도해 주세요.</p>
          {mediaError && (
            <p className="text-[10px] text-faint-foreground">({mediaError.name}{mediaError.message ? `: ${mediaError.message}` : ''})</p>
          )}
          {retryButton}
        </div>
      ) : acquiring ? (
        <div className="flex w-full max-w-sm flex-col items-center gap-3">
          <div className="flex aspect-video w-full items-center justify-center rounded-lg bg-black">
            <span className="text-sm text-zinc-400">카메라·마이크 확인 중…</span>
          </div>
          <div className="flex w-full flex-col gap-2 opacity-50">
            <div className="h-8 rounded bg-surface dark:bg-hover" />
            <div className="h-8 rounded bg-surface dark:bg-hover" />
          </div>
        </div>
      ) : (
        <div className="flex w-full max-w-sm flex-col items-center gap-3">
          {!videoInputId || cameras.length === 0 ? (
            <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg bg-black">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-control text-xl font-semibold text-foreground-strong">
                {initial}
              </div>
              <span className="text-sm text-zinc-400">🚫 카메라가 꺼져 있습니다</span>
            </div>
          ) : (
            <video ref={videoRef} autoPlay muted playsInline className="aspect-video w-full -scale-x-100 rounded-lg bg-black object-cover" />
          )}
          <MicLevelMeter stream={stream} />
          <div className="flex w-full flex-col gap-2">
            <p className="text-xs text-subtle-foreground">ⓘ 카메라와 마이크가 꺼진 상태로 입장합니다</p>
            <p className="text-[11px] font-medium text-hover-foreground">입장 후 사용할 장치</p>
            <select aria-label="카메라 선택" value={videoInputId ?? ''} onChange={(e) => onCameraChange(e.target.value)} className="rounded bg-surface px-2 py-1.5 dark:bg-hover text-sm text-foreground-strong">
              {cameras.length === 0 && <option value="">카메라 없음</option>}
              {cameras.map((c) => <option key={c.deviceId} value={c.deviceId}>{c.label || '카메라'}</option>)}
            </select>
            <select aria-label="마이크 선택" value={audioInputId ?? ''} onChange={(e) => onMicChange(e.target.value)} className="rounded bg-surface px-2 py-1.5 dark:bg-hover text-sm text-foreground-strong">
              {mics.length === 0 && <option value="">마이크 없음</option>}
              {mics.map((m) => <option key={m.deviceId} value={m.deviceId}>{m.label || '마이크'}</option>)}
            </select>
          </div>
        </div>
      )}

      {mode === 'open' && (
        <label className="flex w-full max-w-sm cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2.5 dark:border-0 dark:bg-hover text-sm text-foreground-bright">
          <input
            type="checkbox"
            checked={aiSummaryEnabled}
            onChange={(e) => setAiSummaryEnabled(e.target.checked)}
            className="h-4 w-4 accent-orange-500"
          />
          <span>AI 요약 활성화</span>
          <span className="ml-auto text-[11px] text-subtle-foreground">끄면 AI 요약·STT 없이 영상만 저장</span>
        </label>
      )}

      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!canJoin && disabledReason && (
        <p className="text-xs text-muted-foreground">{disabledReason}</p>
      )}
      <div className="flex items-center gap-2">
        <button type="button" onClick={handleJoin} disabled={isConnecting || !canJoin} className="rounded-lg bg-orange-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50">
          {isConnecting ? '연결 중...' : joinLabel ?? (mode === 'open' ? '강의 열기 및 참여' : '강의 참여')}
        </button>
        {onToggleChat && (
          <button
            type="button"
            onClick={onToggleChat}
            aria-label={chatOpen ? '채팅 닫기' : '채팅 열기'}
            aria-pressed={chatOpen}
            title={chatOpen ? '채팅 닫기' : '채팅 열기'}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
              chatOpen
                ? 'border-orange-500/60 bg-orange-500/15 text-orange-600 dark:text-orange-300'
                : 'border-border bg-surface text-foreground-strong hover:bg-hover dark:border-0 dark:bg-hover'
            }`}
          >
            <MessagesSquare size={18} />
          </button>
        )}
      </div>
      </div>
    </div>
  );
}
