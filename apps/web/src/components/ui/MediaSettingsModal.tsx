'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Camera, Sparkles, Mic, Volume2, Upload, Trash2, Play } from 'lucide-react';
import { useLocalParticipant, useRoomContext } from '@livekit/components-react';
import { Track, LocalVideoTrack, LocalAudioTrack } from 'livekit-client';
import {
  getMediaSettings,
  saveMediaSettings,
  addCustomBackground,
  removeCustomBackground,
  applyNoiseSuppression,
  PRESET_BACKGROUNDS,
  type BackgroundEffect,
  type MediaSettings,
} from '@/lib/media-settings';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useToast } from './Toast';

type TabKey = 'camera' | 'background' | 'microphone' | 'speaker';

interface MediaSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** 음성 채널처럼 카메라가 비활성화 상태가 기본일 때, '카메라 켜기' 안내를 위해 사용 */
  cameraOptional?: boolean;
}

export function MediaSettingsModal({ isOpen, onClose, cameraOptional }: MediaSettingsModalProps) {
  const [tab, setTab] = useState<TabKey>('camera');
  const [settings, setSettings] = useState<MediaSettings>(() => getMediaSettings());

  useEscClose(onClose);
  const focusTrapRef = useFocusTrap<HTMLDivElement>();

  useEffect(() => {
    if (isOpen) setSettings(getMediaSettings());
  }, [isOpen]);

  function patch(p: Partial<MediaSettings>) {
    setSettings(saveMediaSettings(p));
  }

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-[120] bg-black/60 animate-fade-in" onClick={onClose} />
      <div ref={focusTrapRef} className="fixed left-1/2 top-1/2 z-[120] w-full max-w-3xl max-h-[90vh] -translate-x-1/2 -translate-y-1/2 animate-fade-in overflow-hidden rounded-xl border border-[#202225] bg-[#313338] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#202225] px-6 py-4">
          <h2 className="text-lg font-semibold text-white">설정</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
            aria-label="닫기"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex h-[600px] max-h-[calc(90vh-65px)] flex-col sm:flex-row">
          <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-[#202225] p-2 sm:w-48 sm:flex-col sm:gap-0.5 sm:overflow-visible sm:border-b-0 sm:border-r sm:p-3">
            <TabButton icon={<Camera size={15} />} label="카메라" active={tab === 'camera'} onClick={() => setTab('camera')} />
            <TabButton icon={<Sparkles size={15} />} label="배경 효과" active={tab === 'background'} onClick={() => setTab('background')} />
            <TabButton icon={<Mic size={15} />} label="마이크" active={tab === 'microphone'} onClick={() => setTab('microphone')} />
            <TabButton icon={<Volume2 size={15} />} label="스피커" active={tab === 'speaker'} onClick={() => setTab('speaker')} />
          </nav>

          <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">
            {tab === 'camera' && <CameraTab settings={settings} onChange={patch} cameraOptional={cameraOptional} />}
            {tab === 'background' && <BackgroundTab settings={settings} onChange={patch} />}
            {tab === 'microphone' && <MicrophoneTab settings={settings} onChange={patch} />}
            {tab === 'speaker' && <SpeakerTab settings={settings} onChange={patch} />}
          </div>
        </div>
      </div>
    </>
  );
}

function TabButton({ icon, label, active, onClick }: { icon: React.ReactNode; label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-[13px] font-medium transition-colors ${
        active
          ? 'bg-orange-600/15 text-orange-300'
          : 'text-zinc-400 hover:bg-zinc-800 hover:text-white'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

/** 공통 — 장비 목록 가져오기 + 권한 변화 감지 */
function useDevices(kind: MediaDeviceKind) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;

    let cancelled = false;
    function refresh() {
      navigator.mediaDevices.enumerateDevices().then((all) => {
        if (cancelled) return;
        setDevices(all.filter((d) => d.kind === kind && d.deviceId));
      }).catch(() => { if (!cancelled) setDevices([]); });
    }
    refresh();
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    return () => {
      cancelled = true;
      navigator.mediaDevices.removeEventListener('devicechange', refresh);
    };
  }, [kind]);

  return devices;
}

function CameraTab({
  settings,
  onChange,
  cameraOptional,
}: {
  settings: MediaSettings;
  onChange: (p: Partial<MediaSettings>) => void;
  cameraOptional?: boolean;
}) {
  const { localParticipant } = useLocalParticipant();
  const cameras = useDevices('videoinput');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewStreamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isCamOn = localParticipant.isCameraEnabled;
  const camTrack = localParticipant.getTrackPublication(Track.Source.Camera)?.track as LocalVideoTrack | undefined;

  // 트랙이 켜져 있으면 트랙을 미리보기로, 아니면 직접 미디어스트림을 띄움
  useEffect(() => {
    let stopped = false;
    let localStream: MediaStream | null = null;

    async function attach() {
      const video = videoRef.current;
      if (!video) return;

      if (camTrack && isCamOn) {
        camTrack.attach(video);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: settings.videoInputId ? { deviceId: { exact: settings.videoInputId } } : true,
          audio: false,
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStream = stream;
        previewStreamRef.current = stream;
        video.srcObject = stream;
        video.play().catch(() => {});
      } catch (err) {
        if (!stopped) setError(err instanceof Error ? err.message : '미리보기를 시작할 수 없습니다');
      }
    }

    attach();

    return () => {
      stopped = true;
      const v = videoRef.current;
      if (camTrack && v) camTrack.detach(v);
      if (localStream) {
        localStream.getTracks().forEach((t) => t.stop());
        if (previewStreamRef.current === localStream) previewStreamRef.current = null;
      }
      if (v) v.srcObject = null;
    };
  }, [camTrack, isCamOn, settings.videoInputId]);

  async function selectDevice(deviceId: string) {
    onChange({ videoInputId: deviceId });
    if (camTrack && isCamOn) {
      try { await camTrack.setDeviceId(deviceId); } catch { /* 무시 */ }
    }
  }

  return (
    <div className="space-y-4">
      <div className="aspect-video w-full overflow-hidden rounded-lg border border-zinc-800 bg-black">
        {error ? (
          <div className="flex h-full items-center justify-center px-4 text-center text-xs text-zinc-500">{error}</div>
        ) : (
          <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
        )}
      </div>

      {cameraOptional && !isCamOn && !camTrack && (
        <p className="text-xs text-zinc-500">
          현재 카메라가 꺼져 있습니다. 미리보기는 임시 스트림을 사용 중이며, 실제 사용 시에는 컨트롤바에서 카메라를 켜 주세요.
        </p>
      )}

      <DeviceSelect
        label="카메라"
        devices={cameras}
        value={settings.videoInputId}
        onChange={selectDevice}
        emptyLabel="카메라를 찾을 수 없습니다"
      />

      <ToggleRow
        label="내 화면 얼굴 표시"
        description="PiP 카메라 화면에 실시간 얼굴 감지 박스를 표시합니다"
        checked={settings.faceOverlayEnabled !== false}
        onChange={(enabled) => onChange({ faceOverlayEnabled: enabled })}
      />
    </div>
  );
}

function BackgroundTab({
  settings,
  onChange,
}: {
  settings: MediaSettings;
  onChange: (p: Partial<MediaSettings>) => void;
}) {
  const { localParticipant } = useLocalParticipant();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  const camTrack = localParticipant.getTrackPublication(Track.Source.Camera)?.track as LocalVideoTrack | undefined;
  const isCamOn = localParticipant.isCameraEnabled;
  const supports = typeof window !== 'undefined' && typeof (window as unknown as { MediaStreamTrackProcessor?: unknown }).MediaStreamTrackProcessor !== 'undefined';

  // 효과가 적용된 라이브 미리보기 — 카메라가 켜져 있을 때만 트랙을 attach (프로세서 출력이 그대로 흐른다)
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !camTrack || !isCamOn) return;
    camTrack.attach(v);
    return () => { camTrack.detach(v); };
  }, [camTrack, isCamOn]);

  async function applyEffect(effect: BackgroundEffect) {
    setBusy(true);
    try {
      onChange({ backgroundEffect: effect });
      if (!camTrack) return;

      if (effect.mode === 'none') {
        try { await camTrack.stopProcessor(); } catch { /* 이미 없음 */ }
        return;
      }

      const { BackgroundProcessor } = await import('@livekit/track-processors');
      const existing = camTrack.getProcessor() as { name?: string; switchTo?: (o: unknown) => Promise<void> } | undefined;

      if (existing && typeof existing.switchTo === 'function') {
        if (effect.mode === 'blur') {
          await existing.switchTo({ mode: 'background-blur', blurRadius: effect.blurRadius ?? 12 });
        } else if (effect.mode === 'virtual' && effect.imagePath) {
          await existing.switchTo({ mode: 'virtual-background', imagePath: effect.imagePath });
        }
        return;
      }

      const processor = effect.mode === 'blur'
        ? BackgroundProcessor({ mode: 'background-blur', blurRadius: effect.blurRadius ?? 12 })
        : BackgroundProcessor({ mode: 'virtual-background', imagePath: effect.imagePath ?? '' });

      await camTrack.setProcessor(processor);
    } catch (err) {
      console.error('[settings] background effect failed', err);
      toast('배경 효과를 적용하지 못했습니다', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast('이미지 파일만 업로드할 수 있습니다', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast('이미지는 5MB 이하만 가능합니다', 'error');
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/v1/upload', { method: 'POST', body: formData });
      if (!res.ok) {
        toast('업로드 실패', 'error');
      } else {
        const json = await res.json() as { data: { url: string } };
        const url = json.data.url;
        addCustomBackground(url);
        await applyEffect({ mode: 'virtual', imagePath: url });
      }
    } catch {
      toast('네트워크 오류', 'error');
    }
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function removeImage(url: string) {
    const next = removeCustomBackground(url);
    onChange({ customBackgrounds: next.customBackgrounds, backgroundEffect: next.backgroundEffect });
    if (settings.backgroundEffect.mode === 'virtual' && settings.backgroundEffect.imagePath === url) {
      void applyEffect({ mode: 'none' });
    }
  }

  const current = settings.backgroundEffect;
  const blurRadius = current.mode === 'blur' ? (current.blurRadius ?? 12) : 12;

  return (
    <div className="space-y-4">
      {!supports && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
          이 브라우저는 배경 효과를 지원하지 않습니다. 최신 Chrome/Edge에서 사용해 주세요.
        </div>
      )}

      <div className="aspect-video w-full overflow-hidden rounded-lg border border-zinc-800 bg-black">
        {isCamOn && camTrack ? (
          <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1 px-4 text-center text-xs text-zinc-500">
            <span>카메라가 꺼져 있어 미리보기를 볼 수 없습니다.</span>
            <span>컨트롤바에서 카메라를 켜면 효과가 즉시 반영됩니다.</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <EffectCard
          active={current.mode === 'none'}
          onClick={() => applyEffect({ mode: 'none' })}
          disabled={busy}
        >
          <div className="flex h-full items-center justify-center text-xs text-zinc-400">없음</div>
        </EffectCard>

        <EffectCard
          active={current.mode === 'blur' && (current.blurRadius ?? 12) <= 10}
          onClick={() => applyEffect({ mode: 'blur', blurRadius: 8 })}
          disabled={busy || !supports}
        >
          <div className="relative h-full w-full overflow-hidden rounded-md bg-gradient-to-br from-zinc-700 to-zinc-900">
            <div className="absolute inset-0 backdrop-blur-sm" />
            <div className="absolute inset-x-0 bottom-0 bg-black/40 px-2 py-1 text-center text-[11px] text-white">약한 블러</div>
          </div>
        </EffectCard>

        <EffectCard
          active={current.mode === 'blur' && (current.blurRadius ?? 12) > 10}
          onClick={() => applyEffect({ mode: 'blur', blurRadius: 18 })}
          disabled={busy || !supports}
        >
          <div className="relative h-full w-full overflow-hidden rounded-md bg-gradient-to-br from-zinc-700 to-zinc-900">
            <div className="absolute inset-0 backdrop-blur-md" />
            <div className="absolute inset-x-0 bottom-0 bg-black/40 px-2 py-1 text-center text-[11px] text-white">강한 블러</div>
          </div>
        </EffectCard>

        {PRESET_BACKGROUNDS.map((preset) => (
          <EffectCard
            key={preset.url}
            active={current.mode === 'virtual' && current.imagePath === preset.url}
            onClick={() => applyEffect({ mode: 'virtual', imagePath: preset.url })}
            disabled={busy || !supports}
          >
            <img src={preset.url} alt={preset.label} className="h-full w-full object-cover" />
            <div className="absolute inset-x-0 bottom-0 bg-black/45 px-2 py-1 text-center text-[11px] text-white">
              {preset.label}
            </div>
          </EffectCard>
        ))}

        {settings.customBackgrounds.map((url) => (
          <EffectCard
            key={url}
            active={current.mode === 'virtual' && current.imagePath === url}
            onClick={() => applyEffect({ mode: 'virtual', imagePath: url })}
            disabled={busy || !supports}
          >
            <img src={url} alt="배경" className="h-full w-full object-cover" />
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); removeImage(url); }}
              className="absolute right-1 top-1 rounded-full bg-black/70 p-1 text-zinc-300 opacity-0 transition-opacity hover:text-red-400 group-hover:opacity-100"
              aria-label="배경 삭제"
            >
              <Trash2 size={12} />
            </button>
          </EffectCard>
        ))}

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading || !supports}
          className="group flex aspect-video flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-zinc-700 bg-zinc-900/40 text-xs text-zinc-400 transition-colors hover:border-orange-500/60 hover:text-orange-300 disabled:opacity-50"
        >
          <Upload size={16} />
          {uploading ? '업로드 중…' : '이미지 추가'}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          onChange={handleUpload}
        />
      </div>

      {current.mode === 'blur' && (
        <div>
          <div className="mb-2 flex items-center justify-between">
            <label htmlFor="blur-slider" className="text-xs font-medium uppercase tracking-wider text-zinc-400">블러 강도</label>
            <span className="text-xs text-zinc-500">{blurRadius}px</span>
          </div>
          <input
            id="blur-slider"
            type="range"
            min={4}
            max={30}
            step={2}
            value={blurRadius}
            onChange={(e) => applyEffect({ mode: 'blur', blurRadius: Number(e.target.value) })}
            disabled={busy}
            className="w-full accent-orange-500"
          />
        </div>
      )}
    </div>
  );
}

function EffectCard({
  active,
  onClick,
  disabled,
  children,
}: {
  active: boolean;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`group relative aspect-video overflow-hidden rounded-lg border-2 transition-colors disabled:opacity-50 ${
        active ? 'border-orange-500' : 'border-zinc-700/60 hover:border-zinc-500'
      }`}
    >
      {children}
    </button>
  );
}

function MicrophoneTab({
  settings,
  onChange,
}: {
  settings: MediaSettings;
  onChange: (p: Partial<MediaSettings>) => void;
}) {
  const { localParticipant } = useLocalParticipant();
  const { toast } = useToast();
  const microphones = useDevices('audioinput');
  const [level, setLevel] = useState(0);

  // 선택된 장비의 입력 레벨 측정
  useEffect(() => {
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let raf = 0;
    let cancelled = false;

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: settings.audioInputId ? { deviceId: { exact: settings.audioInputId } } : true,
          video: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        audioCtx = new Ctx();
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = ((buf[i] ?? 128) - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / buf.length);
          setLevel(Math.min(1, rms * 3));
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        // 권한 없음 등 — 레벨 0 유지
      }
    }

    start();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      if (audioCtx) audioCtx.close().catch(() => {});
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [settings.audioInputId]);

  async function selectDevice(deviceId: string) {
    onChange({ audioInputId: deviceId });
    if (localParticipant.isMicrophoneEnabled) {
      const pub = localParticipant.getTrackPublication(Track.Source.Microphone);
      if (pub?.track) {
        try { await pub.track.setDeviceId(deviceId); } catch { /* 무시 */ }
      }
    }
  }

  async function toggleNoiseSuppression(enabled: boolean) {
    onChange({ noiseSuppression: enabled });
    const pub = localParticipant.getTrackPublication(Track.Source.Microphone);
    const track = pub?.track as LocalAudioTrack | undefined;
    const ok = await applyNoiseSuppression(track, enabled);
    if (enabled && !ok) {
      // Krisp 모듈 로드 실패(자체 호스팅 라이센스 등) — 토글을 다시 OFF로 되돌리고 안내
      onChange({ noiseSuppression: false });
      toast('이 환경에서는 고급 노이즈 캔슬레이션이 지원되지 않습니다 (브라우저 기본 억제는 항상 적용)', 'info');
    }
  }

  const segments = 16;
  const filled = Math.round(level * segments);

  return (
    <div className="space-y-5">
      <DeviceSelect
        label="입력 장치"
        devices={microphones}
        value={settings.audioInputId}
        onChange={selectDevice}
        emptyLabel="마이크를 찾을 수 없습니다"
      />

      <ToggleRow
        label="고급 노이즈 캔슬레이션"
        description="Krisp SDK로 키보드·주변 소음을 강력히 억제 (브라우저 기본 억제는 항상 적용됨)"
        checked={settings.noiseSuppression}
        onChange={toggleNoiseSuppression}
      />

      <ToggleRow
        label="자동 마이크 게인"
        description="신호가 약한 마이크를 자동 증폭. 노트북 내장 마이크에서는 화이트 노이즈도 같이 증폭되어 default OFF — 음량이 너무 작을 때만 켜기"
        checked={settings.autoGainControl}
        onChange={(enabled) => {
          onChange({ autoGainControl: enabled });
          toast('변경된 자동 게인 설정은 다음 회의실 입장부터 적용됩니다', 'info');
        }}
      />

      <div>
        <div className="mb-2 text-xs font-medium uppercase tracking-wider text-zinc-400">입력 레벨</div>
        <div className="flex h-3 gap-0.5 rounded-md bg-zinc-900 p-1">
          {Array.from({ length: segments }).map((_, i) => (
            <div
              key={i}
              className={`flex-1 rounded-sm transition-colors ${
                i < filled
                  ? i < segments * 0.7
                    ? 'bg-emerald-500'
                    : i < segments * 0.9
                      ? 'bg-amber-400'
                      : 'bg-red-500'
                  : 'bg-zinc-800'
              }`}
            />
          ))}
        </div>
        <p className="mt-2 text-[11px] text-zinc-500">평소 말할 때 녹색 영역까지 들어오면 적정합니다.</p>
      </div>
    </div>
  );
}

function SpeakerTab({
  settings,
  onChange,
}: {
  settings: MediaSettings;
  onChange: (p: Partial<MediaSettings>) => void;
}) {
  const room = useRoomContext();
  const speakers = useDevices('audiooutput');
  const [testing, setTesting] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const supportsSinkId = useMemo(
    () => typeof window !== 'undefined' && typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype,
    [],
  );

  async function selectDevice(deviceId: string) {
    onChange({ audioOutputId: deviceId });
    try {
      await room.switchActiveDevice('audiooutput', deviceId);
    } catch (err) {
      console.error('[settings] switch speaker failed', err);
    }
    if (audioRef.current && supportsSinkId) {
      try { await (audioRef.current as HTMLMediaElement & { setSinkId: (id: string) => Promise<void> }).setSinkId(deviceId); } catch { /* 무시 */ }
    }
  }

  async function playTest() {
    const el = audioRef.current;
    if (!el) return;
    setTesting(true);
    try {
      el.currentTime = 0;
      await el.play();
    } catch {
      // 자동재생 차단 등 — 사용자 클릭 직후이므로 사실상 실패 없음
    }
    setTimeout(() => setTesting(false), 1500);
  }

  return (
    <div className="space-y-5">
      {!supportsSinkId && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
          이 브라우저는 출력 장치 선택을 지원하지 않습니다 (Safari 등). 시스템 기본 출력이 사용됩니다.
        </div>
      )}

      <DeviceSelect
        label="출력 장치"
        devices={speakers}
        value={settings.audioOutputId}
        onChange={selectDevice}
        emptyLabel="스피커를 찾을 수 없습니다"
        disabled={!supportsSinkId}
      />

      <div>
        <div className="mb-2 text-xs font-medium uppercase tracking-wider text-zinc-400">출력 테스트</div>
        <button
          type="button"
          onClick={playTest}
          disabled={testing}
          className="flex items-center gap-2 rounded-md bg-zinc-800 px-3.5 py-2 text-sm text-zinc-200 transition-colors hover:bg-zinc-700 disabled:opacity-50"
        >
          <Play size={14} />
          {testing ? '재생 중…' : '테스트 사운드 재생'}
        </button>
        <audio
          ref={audioRef}
          src="data:audio/wav;base64,UklGRiQEAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAEAAB/f39/f39/f39/f39/f39/f4SHi46QkpSVlpaWlZSSkI6Lh4R/e3dyb2tnZF9bWVZUUlBPTk5OT1BTVlhcYGRobnN3fH+EiI6SlpqdoKKjo6Ojo6KhoJ+empiVk5GPjYqIhYN/fHl1cm5qZmJfXFlWVFJQT05OTk5PUVRWWVxgZGhsb3R4fIGFiYyQk5aZnJ+ho6SlpaWlpaSjop+enJqYlpSRj42KiIWCf3x4dXFuaWVhXltYVVNRUE9OTk5OT1FTVllcX2Nnam5yd3t/g4eLjpKVmJueoaOlpqemp6ampaSioJ+dm5iWk5GOjImGg4B9eXVybm5oZGBcWVZUU1FQT05OTk9QUlVXWl5hZWlta3J3e3+Dh4uPkpWYm56goqSmp6inp6ampaOhn52bmJaTkI6Lh4SBfnt3dG9raWZiX1tYVlNSUE9OTk5OT1BSVFZZXF9iZmlsb3R5fX+Eh4qMjpCRkpKTk5OSkpGPjoyKiIaDgX98eHRwbWlmY2BdW1hWVFJRT05OTk5OUFFTVVdaXV9hZGdpbG90d3p9gIKEhomLjY+QkZGSkpKSkZCPjo2LiYaEgX58eXVxbmtnY2BeW1hWVFJQT05OTk1OT1BRU1VXWVxeYGNlZ2lscG90eHt+gYSGiYqMjY+Pj5CQkJCPj46Mi4qIhoSCgH56eHVxbmtoZGFeW1hWVFJQT05NTU1OT1BRU1RWWVtdYGJlZ2lsbnJ1eHt+gYOFh4mKjI2Ojo6OjY2NjIuKiYeFhIKAfXt5dnNwbWtoZWFeW1lXVVNRT05OTU1NTk9QUVNUVllbXV9hY2VoamxvcnR3eXt+gIKEhYeIiYqLjIyMjIyMi4qJiIeFhIJ/fHp4dXNwbmpoZWNgXFtZV1VTUU9OTk1NTU5OT1FSU1VWWVtdX2FjZWdpa21wcnR3eXt9f4GDhIWHiImJioqKi4uKiYmIh4aFhIKAfn17eHZ0cnBtbGlmZGFfXVtZV1VUUlBPT05OTk5OT1BSU1VWWFpcXmBhY2VnaWttbnFydXd5e3x+gIGCg4SFhoaHh4eHh4eHhoaFhISCgYB+fHt5d3VzcW9tbGloZmRiYV9dXFpYV1ZUU1JRUFBPT09PUFBQUVJTVFVXWFpcXV5gYmRlZ2hqbG1vcXJ0dXd4ent8fX5+f4CAgYGBgYGBgYGBgYCAgIB/f399fHt6eXh3dnV0c3JxcHBvbm1tbGxraGhnZmVlZGRkY2NkZGRlZWZmZ2hoaWpqa2xsbW5vcHFxcnNzdHV1dnd4eHl5enp7e3x9fX5+f3+AgIGBgYKCgoKCgoKCgYGBgYCAgH9/f359fX18fHt7enp5eXh4d3d3dnZ2dXV1dXV1dXV1dXV1dXV1dXV1dXV1dnZ2dnd3eHh5eXp6e3t8fHx9fn5+f3+AgICAgYGBgYGBgYGBgYGBgYGAgICAgIB/f39/fn5+fX19fHx8e3t7enp6enl5eXl5eXl5eXl5eXl5eXl5eXl5enp6ent7e3x8fHx9fX5+fn9/f4CAgIGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGB"
          preload="auto"
          aria-hidden="true"
        />
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-zinc-800 bg-zinc-900/40 px-3.5 py-2.5">
      <span className="flex flex-col">
        <span className="text-sm font-medium text-zinc-200">{label}</span>
        {description && <span className="text-[11px] text-zinc-500">{description}</span>}
      </span>
      <span className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${checked ? 'bg-orange-500' : 'bg-zinc-700'}`}>
        <input
          type="checkbox"
          className="absolute inset-0 cursor-pointer opacity-0"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${checked ? 'translate-x-[18px]' : 'translate-x-1'}`} />
      </span>
    </label>
  );
}

function DeviceSelect({
  label,
  devices,
  value,
  onChange,
  emptyLabel,
  disabled,
}: {
  label: string;
  devices: MediaDeviceInfo[];
  value?: string;
  onChange: (id: string) => void;
  emptyLabel: string;
  disabled?: boolean;
}) {
  if (devices.length === 0) {
    return (
      <div>
        <div className="mb-1.5 text-xs font-medium uppercase tracking-wider text-zinc-400">{label}</div>
        <div className="rounded-md border border-zinc-800 bg-zinc-900/50 px-3 py-2 text-xs text-zinc-500">{emptyLabel}</div>
      </div>
    );
  }

  return (
    <div>
      <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">{label}</label>
      <select
        value={value ?? devices[0]?.deviceId}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 focus:border-orange-500/60 focus:outline-none focus:ring-1 focus:ring-orange-500/40 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {devices.map((d) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label || `${label} ${d.deviceId.slice(0, 6)}`}
          </option>
        ))}
      </select>
    </div>
  );
}
