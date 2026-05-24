# 음성채널 완성도 개선 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 음성채널 UX를 디스코드 수준으로 — 커스텀 타일(아바타/발언링/배지), 연결상태 UI, 1컬럼·강의폭 패널, 하단 플로팅 컨트롤 바, deafen, 참가자별 볼륨, 연결품질, 화면공유 라벨.

**Architecture:** 기존 LiveKit(`@livekit/components-react`) 구조 유지. `LiveKitRoom`은 우측 `VoicePanel` 내부에 유지(채팅 리마운트 방지). 화면공유 스테이지와 컨트롤 바는 메인 영역 슬롯(`#vc-share-slot`, `#vc-controls-slot`)으로 `createPortal`. `VoiceRoom.tsx`(380줄)를 역할별 컴포넌트로 분리.

**Tech Stack:** Next.js App Router, `@livekit/components-react` 3.x, `livekit-client` 2.x, Tailwind, vitest(jsdom).

**참고 스펙:** `docs/superpowers/specs/2026-05-24-voice-channel-polish-design.md`

**공통 검증 명령:**
- 타입: `pnpm --filter @campfire/web typecheck`
- 린트: `cd apps/web && pnpm exec eslint <files>`
- 테스트(단일): `cd apps/web && pnpm exec vitest run src/features/voice/components/_lib.test.ts`

**커밋 규칙:** Conventional Commits, subject는 대문자 라틴자로 시작 금지(한글/소문자 OK). 본문은 한글.

---

## 파일 구조 (사전 결정)

**생성:**
- `apps/web/src/features/voice/components/VoiceTile.tsx` — 참가자 타일(영상/아바타, 발언링, 이름·음소거 배지, 연결품질, 호버 볼륨 메뉴)
- `apps/web/src/features/voice/components/VoiceControlBar.tsx` — 하단 플로팅 컨트롤(마이크/카메라/공유/deafen/설정/퇴장 + 기기 드롭다운), `#vc-controls-slot`로 portal
- `apps/web/src/features/voice/components/ScreenShareStage.tsx` — VoiceRoom에서 분리 + 라벨
- `apps/web/src/features/voice/components/DeviceDropdown.tsx` — VoiceRoom 인라인본 분리
- `apps/web/src/features/voice/components/VoiceMonitors.tsx` — 상태/프레즌스/연결상태 모니터

**수정:**
- `apps/web/src/features/voice/components/_lib.ts` (+`_lib.test.ts`) — 순수 헬퍼 추가
- `apps/web/src/features/voice/components/VoiceRoom.tsx` — `LiveKitRoom` + 조립만
- `apps/web/src/features/voice/components/VoicePanel.tsx` — 헤더 + 1컬럼 타일 리스트, 너비 `md:w-72`, 컨트롤 제거
- `apps/web/src/components/layout/AppShell.tsx` — `#vc-controls-slot` 추가, `joinError` 토스트, 패널 폭

---

## Task 1: 순수 헬퍼 + 테스트

**Files:**
- Modify: `apps/web/src/features/voice/components/_lib.ts`
- Test: `apps/web/src/features/voice/components/_lib.test.ts`

- [ ] **Step 1: 실패 테스트 작성** — `_lib.test.ts` import 블록에 추가 후 describe 추가

```ts
// import에 추가:
import {
  clampVolume,
  connectionStateLabel,
  connectionQualityTone,
} from './_lib';

describe('clampVolume', () => {
  it('0~1 범위로 클램프', () => {
    expect(clampVolume(-0.5)).toBe(0);
    expect(clampVolume(1.5)).toBe(1);
    expect(clampVolume(0.3)).toBe(0.3);
  });
  it('NaN/undefined는 1(기본)로', () => {
    expect(clampVolume(Number.NaN)).toBe(1);
    expect(clampVolume(undefined as unknown as number)).toBe(1);
  });
});

describe('connectionStateLabel', () => {
  it('상태 → 라벨/톤 매핑', () => {
    expect(connectionStateLabel('connecting')).toEqual({ text: '연결 중…', tone: 'pending' });
    expect(connectionStateLabel('connected')).toEqual({ text: '연결됨', tone: 'ok' });
    expect(connectionStateLabel('reconnecting')).toEqual({ text: '재연결 중…', tone: 'warn' });
    expect(connectionStateLabel('disconnected')).toEqual({ text: '연결 끊김', tone: 'bad' });
  });
  it('알 수 없는 상태 → 빈 라벨', () => {
    expect(connectionStateLabel('signalReconnecting')).toEqual({ text: '재연결 중…', tone: 'warn' });
    expect(connectionStateLabel('unknown-x')).toEqual({ text: '', tone: 'idle' });
  });
});

describe('connectionQualityTone', () => {
  it('품질 → 톤', () => {
    expect(connectionQualityTone('excellent')).toBe('ok');
    expect(connectionQualityTone('good')).toBe('ok');
    expect(connectionQualityTone('poor')).toBe('warn');
    expect(connectionQualityTone('lost')).toBe('bad');
    expect(connectionQualityTone('unknown')).toBe('idle');
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `cd apps/web && pnpm exec vitest run src/features/voice/components/_lib.test.ts`
Expected: FAIL — `clampVolume is not a function` 등

- [ ] **Step 3: 구현** — `_lib.ts` 끝에 추가

```ts
/** 볼륨을 0~1로 클램프. 비수치(NaN/undefined)는 기본 1. */
export function clampVolume(v: number): number {
  if (typeof v !== 'number' || Number.isNaN(v)) return 1;
  return Math.max(0, Math.min(1, v));
}

export type StateTone = 'idle' | 'pending' | 'ok' | 'warn' | 'bad';

/** LiveKit ConnectionState 문자열 → 표시 라벨/톤. */
export function connectionStateLabel(state: string): { text: string; tone: StateTone } {
  switch (state) {
    case 'connecting': return { text: '연결 중…', tone: 'pending' };
    case 'connected': return { text: '연결됨', tone: 'ok' };
    case 'reconnecting':
    case 'signalReconnecting': return { text: '재연결 중…', tone: 'warn' };
    case 'disconnected': return { text: '연결 끊김', tone: 'bad' };
    default: return { text: '', tone: 'idle' };
  }
}

/** LiveKit ConnectionQuality 문자열 → 톤. */
export function connectionQualityTone(q: string): StateTone {
  switch (q) {
    case 'excellent':
    case 'good': return 'ok';
    case 'poor': return 'warn';
    case 'lost': return 'bad';
    default: return 'idle';
  }
}
```

- [ ] **Step 4: 통과 확인**

Run: `cd apps/web && pnpm exec vitest run src/features/voice/components/_lib.test.ts`
Expected: PASS (전체)

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/voice/components/_lib.ts apps/web/src/features/voice/components/_lib.test.ts
git commit -m "feat(voice): 볼륨·연결상태·품질 순수 헬퍼 추가"
```

---

## Task 2: DeviceDropdown 분리

**Files:**
- Create: `apps/web/src/features/voice/components/DeviceDropdown.tsx`
- Modify: `apps/web/src/features/voice/components/VoiceRoom.tsx` (인라인 DeviceDropdown 제거 → import)

- [ ] **Step 1: 신규 파일 생성** — `VoiceRoom.tsx`의 기존 `DeviceDropdown`(라인 ~92-153 인라인본)을 그대로 옮긴다. 의존 import 포함:

```tsx
'use client';
import { useEffect, useState } from 'react';
import { Track } from 'livekit-client';
import { ChevronDown } from 'lucide-react';
import { useLocalParticipant } from '@livekit/components-react';
import { getDeviceFallbackLabel, filterEnumeratedDevices } from './_lib';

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
      await participant.setCameraEnabled(true);
      const pub = participant.getTrackPublication(Track.Source.Camera);
      if (pub?.track) await pub.track.setDeviceId(deviceId);
    }
    setOpen(false);
  }

  return (
    <div className="relative">
      <button onClick={() => setOpen((v) => !v)} className="rounded-r-full p-2 text-zinc-400 hover:text-white transition-colors">
        <ChevronDown size={14} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute bottom-full right-0 mb-2 z-50 w-64 rounded-lg border border-zinc-700 bg-zinc-800 py-1 shadow-xl">
            <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              {kind === 'audioinput' ? '마이크 선택' : '카메라 선택'}
            </div>
            {devices.length === 0 && <div className="px-3 py-2 text-xs text-zinc-500">장비를 찾을 수 없습니다</div>}
            {devices.map((d) => (
              <button key={d.deviceId} onClick={() => selectDevice(d.deviceId)}
                className="w-full truncate px-3 py-2 text-left text-xs text-zinc-300 hover:bg-zinc-700">
                {d.label || getDeviceFallbackLabel(kind, d.deviceId)}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 2: VoiceRoom.tsx에서 인라인 DeviceDropdown 삭제** 후 상단에 `import { DeviceDropdown } from './DeviceDropdown';` 추가. (CustomControlBar는 Task 6에서 이동하므로 일단 import만 맞춰 컴파일 통과)

- [ ] **Step 3: 타입 체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/voice/components/DeviceDropdown.tsx apps/web/src/features/voice/components/VoiceRoom.tsx
git commit -m "refactor(voice): DeviceDropdown 컴포넌트 분리"
```

---

## Task 3: VoiceMonitors 분리 + 연결상태 모니터 추가

**Files:**
- Create: `apps/web/src/features/voice/components/VoiceMonitors.tsx`
- Modify: `apps/web/src/features/voice/components/VoiceRoom.tsx`

- [ ] **Step 1: 신규 파일** — 기존 `ParticipantStateMonitor`, `ParticipantPresenceMonitor`를 옮기고, 연결상태 모니터 추가:

```tsx
'use client';
import { useEffect } from 'react';
import { useParticipants, useConnectionState } from '@livekit/components-react';
import { buildParticipantStatesKey, mapVoiceParticipantStates } from './_lib';

export function ParticipantStateMonitor() {
  const participants = useParticipants();
  const stateKey = buildParticipantStatesKey(participants);
  useEffect(() => {
    const states = mapVoiceParticipantStates(participants);
    window.dispatchEvent(new CustomEvent('voice-participant-states', { detail: states }));
  }, [stateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export function ParticipantPresenceMonitor() {
  const participants = useParticipants();
  const presenceKey = participants.map((p) => p.identity).sort().join(',');
  useEffect(() => {
    window.dispatchEvent(new Event('voice-room-presence-changed'));
  }, [presenceKey]);
  return null;
}

/** 연결 상태(connecting/connected/reconnecting/disconnected)를 window 이벤트로 통지. */
export function ConnectionStateMonitor() {
  const state = useConnectionState();
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('voice-connection-state', { detail: { state } }));
  }, [state]);
  return null;
}
```

- [ ] **Step 2: VoiceRoom.tsx에서 기존 두 모니터 정의 삭제**, `import { ParticipantStateMonitor, ParticipantPresenceMonitor, ConnectionStateMonitor } from './VoiceMonitors';` 추가. LiveKitRoom children에 `<ConnectionStateMonitor />` 추가.

- [ ] **Step 3: 타입 체크** — `pnpm --filter @campfire/web typecheck` → PASS

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/voice/components/VoiceMonitors.tsx apps/web/src/features/voice/components/VoiceRoom.tsx
git commit -m "refactor(voice): 모니터 분리 + 연결상태 모니터 추가"
```

---

## Task 4: VoiceTile (커스텀 참가자 타일)

**Files:**
- Create: `apps/web/src/features/voice/components/VoiceTile.tsx`

타일은 한 참가자를 받아 영상 또는 아바타를 그린다. 발언링·이름·음소거 배지·연결품질 아이콘 포함. (볼륨 메뉴는 Task 10에서 추가)

- [ ] **Step 1: 생성**

```tsx
'use client';
import { Track } from 'livekit-client';
import type { Participant } from 'livekit-client';
import { VideoTrack, useTracks } from '@livekit/components-react';
import { MicOff, SignalLow } from 'lucide-react';
import { AvatarWithStatus } from '@/components/ui/AvatarWithStatus';
import { connectionQualityTone } from './_lib';

export function VoiceTile({ participant }: { participant: Participant }) {
  // 이 참가자의 카메라 트랙
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: false }], { onlySubscribed: false });
  const cam = tracks.find((t) => t.participant.identity === participant.identity);
  const hasVideo = !!cam?.publication && !cam.publication.isMuted;

  const isSpeaking = participant.isSpeaking;
  const isMuted = !participant.isMicrophoneEnabled;
  const qualityTone = connectionQualityTone(participant.connectionQuality);
  const name = participant.name || participant.identity;

  return (
    <div className={`group/vtile relative aspect-video w-full overflow-hidden rounded-lg bg-[#1a1b1e] ring-2 transition-colors ${isSpeaking ? 'ring-green-400' : 'ring-transparent'}`}>
      {hasVideo && cam ? (
        <VideoTrack trackRef={cam} className="!h-full !w-full object-cover" />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <AvatarWithStatus userId={participant.identity} name={name} size="lg" showStatus={false} />
        </div>
      )}
      {/* 이름 + 음소거 배지 (좌하단) */}
      <div className="absolute bottom-1 left-1 flex max-w-[calc(100%-0.5rem)] items-center gap-1 rounded bg-black/55 px-1.5 py-0.5">
        {isMuted && <MicOff size={12} className="shrink-0 text-red-400" />}
        <span className="truncate text-[11px] text-white">{name}</span>
      </div>
      {/* 연결 품질 (우상단, poor/bad일 때만) */}
      {(qualityTone === 'warn' || qualityTone === 'bad') && (
        <div className="absolute right-1 top-1 rounded bg-black/55 p-0.5" title="연결 상태 불안정">
          <SignalLow size={14} className={qualityTone === 'bad' ? 'text-red-400' : 'text-yellow-400'} />
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: 타입 체크** — `pnpm --filter @campfire/web typecheck` → PASS (아직 미사용 경고는 Task 5에서 해소)

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/voice/components/VoiceTile.tsx
git commit -m "feat(voice): 커스텀 참가자 타일(아바타/발언링/배지/품질)"
```

---

## Task 5: ScreenShareStage 분리 + VoiceRoom 슬림화 + 1컬럼 타일 리스트

**Files:**
- Create: `apps/web/src/features/voice/components/ScreenShareStage.tsx`
- Modify: `apps/web/src/features/voice/components/VoiceRoom.tsx`

- [ ] **Step 1: ScreenShareStage.tsx 생성** — 기존 `VoiceRoom.tsx`의 `ScreenShareStage` + `toggleScreenShareFullscreen`를 그대로 이동(import: `createPortal`, `useTracks`, `ParticipantTile`, `Track`, `Maximize2`, `pickFocusedScreenShare`). 내용은 현재 구현 유지. (라벨은 Task 11에서 추가)

- [ ] **Step 2: VoiceParticipants를 1컬럼 + VoiceTile로 교체** — `VoiceRoom.tsx`의 `VoiceParticipants`:

```tsx
import { useParticipants } from '@livekit/components-react';
import { VoiceTile } from './VoiceTile';

function VoiceParticipants() {
  const participants = useParticipants();
  return (
    <div className="flex-1 overflow-y-auto p-2">
      <div className="grid grid-cols-1 gap-2">
        {participants.map((p) => (
          <VoiceTile key={p.identity} participant={p} />
        ))}
      </div>
      {participants.length <= 1 && (
        <p className="mt-3 text-center text-xs text-zinc-500">아직 아무도 없어요</p>
      )}
    </div>
  );
}
```

- [ ] **Step 3: VoiceRoom 본체를 조립만 남김** — `ScreenShareStage` import로 교체, 기존 인라인 정의 삭제. children:

```tsx
<RoomCameraSync />
<VoiceParticipants />
<ScreenShareStage />
<VoiceControlBar />   {/* Task 6에서 생성. 이 줄은 Task 6에서 추가 */}
<RoomAudioRenderer />
<ParticipantPresenceMonitor />
<ParticipantStateMonitor />
<ConnectionStateMonitor />
```
(주의: 이 Task에서는 `CustomControlBar`를 일단 그대로 두되, Task 6에서 `VoiceControlBar`로 대체. 이 Task 종료 시점엔 기존 `CustomControlBar` 유지해 컴파일 가능 상태로 둔다.)

- [ ] **Step 4: 타입·린트 체크**

Run: `pnpm --filter @campfire/web typecheck && cd apps/web && pnpm exec eslint src/features/voice/components/VoiceRoom.tsx src/features/voice/components/ScreenShareStage.tsx`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/voice/components/ScreenShareStage.tsx apps/web/src/features/voice/components/VoiceRoom.tsx
git commit -m "refactor(voice): 스테이지 분리 + 참가자 리스트 1컬럼 VoiceTile + 빈 상태"
```

---

## Task 6: VoiceControlBar (하단 플로팅, portal) + AppShell 슬롯

**Files:**
- Create: `apps/web/src/features/voice/components/VoiceControlBar.tsx`
- Modify: `apps/web/src/features/voice/components/VoiceRoom.tsx` (CustomControlBar 제거 → VoiceControlBar), `apps/web/src/components/layout/AppShell.tsx` (`#vc-controls-slot`)

- [ ] **Step 1: VoiceControlBar 생성** — 기존 `CustomControlBar`의 버튼 로직(마이크/카메라/화면공유/설정 + 노이즈서프레션 effect + mic-off 힌트)을 옮기고, `#vc-controls-slot`로 portal. 퇴장(`onLeave`)·deafen은 props/후속 Task로. 본체:

```tsx
'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Track, ParticipantEvent } from 'livekit-client';
import type { LocalAudioTrack } from 'livekit-client';
import { Mic, MicOff, Video, VideoOff, MonitorUp, MonitorOff, Settings, PhoneOff } from 'lucide-react';
import { useLocalParticipant } from '@livekit/components-react';
import { MediaSettingsModal } from '@/components/ui/MediaSettingsModal';
import { useToast } from '@/components/ui/Toast';
import { applyNoiseSuppression, getMediaSettings, saveMediaSettings } from '@/lib/media-settings';
import { DeviceDropdown } from './DeviceDropdown';

export function VoiceControlBar({ onLeave }: { onLeave: () => void }) {
  const { localParticipant } = useLocalParticipant();
  const { toast } = useToast();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  const isMicOn = localParticipant.isMicrophoneEnabled;
  const isCamOn = localParticipant.isCameraEnabled;
  const isScreenOn = localParticipant.isScreenShareEnabled;

  useEffect(() => { setSlot(document.getElementById('vc-controls-slot')); }, []);

  // mic-off 힌트(세션 1회) — 기존 CustomControlBar에서 이동
  const toastRef = useRef(toast); toastRef.current = toast;
  useEffect(() => {
    try {
      if (sessionStorage.getItem('campfire:mic-off-hint')) return;
      toastRef.current('마이크가 꺼진 채로 입장했습니다. 발언하려면 마이크 버튼을 켜주세요.', 'info');
      sessionStorage.setItem('campfire:mic-off-hint', '1');
    } catch { /* private mode */ }
  }, []);

  // 노이즈 캔슬레이션 자동 적용 — 기존에서 이동
  useEffect(() => {
    const apply = async () => {
      const pub = localParticipant.getTrackPublication(Track.Source.Microphone);
      const track = pub?.track as LocalAudioTrack | undefined;
      if (!track) return;
      const cur = getMediaSettings();
      if (!cur.noiseSuppression) return;
      const ok = await applyNoiseSuppression(track, true);
      if (!ok) saveMediaSettings({ noiseSuppression: false });
    };
    void apply();
    localParticipant.on(ParticipantEvent.LocalTrackPublished, apply);
    return () => { localParticipant.off(ParticipantEvent.LocalTrackPublished, apply); };
  }, [localParticipant]);

  if (!slot) return null;

  return createPortal(
    <div className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-[#202225] bg-[#2c2e35]/95 px-2 py-1.5 shadow-xl backdrop-blur">
      {/* 마이크 */}
      <div className={`flex items-center rounded-full ${isMicOn ? 'bg-zinc-700' : 'bg-red-600/80'}`}>
        <button onClick={() => localParticipant.setMicrophoneEnabled(!isMicOn)} className="flex items-center gap-1.5 py-2 pl-3.5 pr-1 text-[13px] font-medium text-white" aria-label={isMicOn ? '마이크 끄기' : '마이크 켜기'}>
          {isMicOn ? <Mic size={15} /> : <MicOff size={15} />}<span className="hidden sm:inline">{isMicOn ? '마이크' : '음소거'}</span>
        </button>
        <div className="h-4 w-px bg-zinc-600/40" />
        <DeviceDropdown kind="audioinput" participant={localParticipant} />
      </div>
      {/* 카메라 */}
      <div className={`flex items-center rounded-full ${isCamOn ? 'bg-zinc-700' : 'bg-zinc-700/50'}`}>
        <button onClick={() => localParticipant.setCameraEnabled(!isCamOn)} className={`flex items-center gap-1.5 py-2 pl-3.5 pr-1 text-[13px] font-medium ${isCamOn ? 'text-white' : 'text-zinc-400'}`} aria-label={isCamOn ? '카메라 끄기' : '카메라 켜기'}>
          {isCamOn ? <Video size={15} /> : <VideoOff size={15} />}<span className="hidden sm:inline">{isCamOn ? '카메라' : '카메라 끔'}</span>
        </button>
        <div className="h-4 w-px bg-zinc-600/40" />
        <DeviceDropdown kind="videoinput" participant={localParticipant} />
      </div>
      {/* 화면 공유 */}
      <button onClick={() => localParticipant.setScreenShareEnabled(!isScreenOn)} aria-label={isScreenOn ? '화면 공유 중지' : '화면 공유 시작'}
        className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-medium ${isScreenOn ? 'bg-blue-600 text-white hover:bg-blue-500' : 'bg-zinc-700/50 text-zinc-400 hover:bg-zinc-600 hover:text-white'}`}>
        {isScreenOn ? <MonitorOff size={15} /> : <MonitorUp size={15} />}<span className="hidden sm:inline">{isScreenOn ? '공유 중지' : '화면 공유'}</span>
      </button>
      {/* (Deafen은 Task 9에서 이 자리에 추가) */}
      {/* 설정 */}
      <button onClick={() => setSettingsOpen(true)} aria-label="설정" className="flex items-center gap-1.5 rounded-full bg-zinc-700/50 px-3.5 py-2 text-[13px] font-medium text-zinc-400 hover:bg-zinc-600 hover:text-white">
        <Settings size={15} /><span className="hidden sm:inline">설정</span>
      </button>
      {/* 퇴장 */}
      <button onClick={onLeave} aria-label="퇴장" className="flex items-center gap-1.5 rounded-full bg-red-600 px-3.5 py-2 text-[13px] font-medium text-white hover:bg-red-500">
        <PhoneOff size={15} /><span className="hidden sm:inline">퇴장</span>
      </button>
      <MediaSettingsModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} cameraOptional />
    </div>,
    slot,
  );
}
```

- [ ] **Step 2: VoiceRoom에서 CustomControlBar 제거** → `import { VoiceControlBar } from './VoiceControlBar';` 추가, children의 `<CustomControlBar />`를 `<VoiceControlBar onLeave={onLeave} />`로 교체. `VoiceRoom`이 `onLeave`를 props로 받으므로 그대로 전달. 기존 `CustomControlBar` 정의·관련 import(Mic 등 컨트롤 전용) 삭제.

- [ ] **Step 3: AppShell에 슬롯 추가** — 메인 하단(채팅 입력창 위)에 컨트롤 슬롯. `apps/web/src/components/layout/AppShell.tsx`의 `<main>` 내부, 채팅/탭 컨테이너 다음, 음성 연결 시 노출. `#vc-share-slot` 옆에 추가:

```tsx
{/* 음성 컨트롤 플로팅 슬롯 — VoiceControlBar가 portal로 채움. 채팅 입력창 위 중앙. */}
{voice.connection && !isVoiceFullscreen && (
  <div id="vc-controls-slot" className="pointer-events-none absolute inset-x-0 bottom-2 z-30 flex justify-center px-2" />
)}
```
주의: `<main>`은 이미 `flex flex-col` + `relative`가 필요. main className에 `relative`가 없으면 추가(`flex flex-1 flex-col overflow-hidden min-w-0 relative`). 슬롯은 `pointer-events-none`(컨테이너) + 바 자체 `pointer-events-auto`로 클릭 통과 제어.

- [ ] **Step 4: 타입·린트**

Run: `pnpm --filter @campfire/web typecheck && cd apps/web && pnpm exec eslint src/features/voice/components/VoiceControlBar.tsx src/features/voice/components/VoiceRoom.tsx src/components/layout/AppShell.tsx`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/voice/components/VoiceControlBar.tsx apps/web/src/features/voice/components/VoiceRoom.tsx apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(voice): 통화 컨트롤을 하단 플로팅 바로 분리(portal)"
```

---

## Task 7: VoicePanel 레이아웃(헤더+연결상태, 너비 md:w-72, 컨트롤 제거)

**Files:**
- Modify: `apps/web/src/features/voice/components/VoicePanel.tsx`

- [ ] **Step 1: 비전체화면 패널 폭/헤더 수정** — 컨테이너 폭 `md:w-72`로 변경(강의와 동일), 헤더에 연결상태 표시 추가. `voice-connection-state` 이벤트 구독으로 상태 표시:

```tsx
// VoicePanel 비전체화면 return 상단에 상태 구독 추가
import { useEffect, useState } from 'react';
import { connectionStateLabel } from './_lib';
// ...
const [connState, setConnState] = useState<string>('connecting');
useEffect(() => {
  function on(e: Event) { setConnState((e as CustomEvent<{ state: string }>).detail?.state ?? ''); }
  window.addEventListener('voice-connection-state', on);
  return () => window.removeEventListener('voice-connection-state', on);
}, []);
const conn = connectionStateLabel(connState);
const toneColor = conn.tone === 'ok' ? 'bg-green-500' : conn.tone === 'warn' ? 'bg-yellow-500' : conn.tone === 'bad' ? 'bg-red-500' : 'bg-zinc-500';
```

비전체화면 컨테이너 className의 `md:w-[360px]` → `md:w-72`. 헤더의 채널명 옆 점을 `conn.tone` 색으로, 그리고 상태 텍스트(`conn.text`)를 작은 글씨로 표시. 헤더 버튼은 전체화면 토글만 유지(퇴장은 플로팅 바로 이동했으므로 헤더 퇴장 버튼 제거).

```tsx
<div className="flex items-center gap-2">
  <div className={`h-2 w-2 rounded-full ${toneColor} ${conn.tone === 'pending' || conn.tone === 'warn' ? 'animate-pulse' : ''}`} />
  <span className="text-xs font-medium text-green-400">🔊 {channelName}</span>
  {conn.text && conn.tone !== 'ok' && <span className="text-[10px] text-zinc-400">{conn.text}</span>}
</div>
```

- [ ] **Step 2: 컨트롤 영역 잔재 제거 확인** — VoicePanel은 VoiceRoom만 렌더(컨트롤은 VoiceRoom 내부 VoiceControlBar가 portal). 펼치기/접기 토글(`md:hidden`)은 유지.

- [ ] **Step 3: 타입·린트** → PASS

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/voice/components/VoicePanel.tsx
git commit -m "feat(voice): 패널 폭 강의와 동일(md:w-72) + 헤더 연결상태 표시"
```

---

## Task 8: 입장 실패 토스트 (AppShell)

**Files:**
- Modify: `apps/web/src/components/layout/AppShell.tsx`

- [ ] **Step 1: joinError 구독** — `useVoiceChannel`은 이미 `joinError`를 반환. AppShell의 voice 구조분해에 추가하고, 변경 시 토스트:

```tsx
const voice = useVoiceChannel(socket);
// ...
const { toast } = useToast(); // 이미 있으면 재사용
useEffect(() => {
  if (voice.joinError) toast(voice.joinError, 'error');
}, [voice.joinError, toast]);
```
(주의: `useVoiceChannel` 반환 타입에 `joinError` 포함됨 — hooks/useVoiceChannel.ts:267. AppShell에서 `voice.joinError` 접근 가능.)

- [ ] **Step 2: 타입·린트** → PASS

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(voice): 입장 실패 시 토스트 표시"
```

---

## Task 9: Deafen 버튼

**Files:**
- Modify: `apps/web/src/features/voice/components/VoiceControlBar.tsx`

- [ ] **Step 1: deafen 상태 + 동작 추가** — ON 시 모든 원격 오디오 음소거 + 본인 마이크 음소거, OFF 시 복원. `useRoomContext`로 room 접근:

```tsx
import { useRoomContext } from '@livekit/components-react';
import { Headphones, HeadphoneOff } from 'lucide-react';
import { clampVolume } from './_lib';
// ...
const room = useRoomContext();
const [deafened, setDeafened] = useState(false);
const micBeforeDeafenRef = useRef(false);

function applyRemoteVolume(vol: number) {
  room.remoteParticipants.forEach((rp) => rp.setVolume(clampVolume(vol)));
}
function toggleDeafen() {
  setDeafened((prev) => {
    const next = !prev;
    if (next) {
      micBeforeDeafenRef.current = localParticipant.isMicrophoneEnabled;
      void localParticipant.setMicrophoneEnabled(false);
      applyRemoteVolume(0);
    } else {
      applyRemoteVolume(1);
      if (micBeforeDeafenRef.current) void localParticipant.setMicrophoneEnabled(true);
    }
    return next;
  });
}
// deafen 중 새로 들어온 참가자도 음소거
useEffect(() => {
  if (!deafened) return;
  const onConnected = () => applyRemoteVolume(0);
  room.on('participantConnected' as never, onConnected);
  return () => { room.off('participantConnected' as never, onConnected); };
}, [deafened, room]); // eslint-disable-line react-hooks/exhaustive-deps
```

화면공유 버튼과 설정 사이에 deafen 버튼 추가:

```tsx
<button onClick={toggleDeafen} aria-label={deafened ? '소리 켜기' : '소리 끄기'} title={deafened ? '소리 켜기' : '소리 끄기(Deafen)'}
  className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-medium ${deafened ? 'bg-red-600/80 text-white' : 'bg-zinc-700/50 text-zinc-400 hover:bg-zinc-600 hover:text-white'}`}>
  {deafened ? <HeadphoneOff size={15} /> : <Headphones size={15} />}<span className="hidden sm:inline">{deafened ? '소리 꺼짐' : '소리'}</span>
</button>
```

- [ ] **Step 2: 타입·린트** → PASS (lucide `HeadphoneOff` 존재 확인; 없으면 `Headphones` + 사선 대신 `VolumeX` 사용)

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/voice/components/VoiceControlBar.tsx
git commit -m "feat(voice): deafen(상대 소리 끄기) 버튼"
```

---

## Task 10: 참가자별 볼륨 / 로컬 음소거 (VoiceTile)

**Files:**
- Modify: `apps/web/src/features/voice/components/VoiceTile.tsx`

- [ ] **Step 1: 호버 메뉴 + 볼륨 슬라이더 추가** — 로컬 참가자가 아닌 원격 타일에만. `RemoteParticipant.setVolume` 사용:

```tsx
import { useState } from 'react';
import { RemoteParticipant } from 'livekit-client';
import { MoreVertical } from 'lucide-react';
import { clampVolume } from './_lib';
// ...
const isRemote = participant instanceof RemoteParticipant;
const [menuOpen, setMenuOpen] = useState(false);
const [volume, setVolume] = useState(1);

function changeVolume(v: number) {
  const vol = clampVolume(v);
  setVolume(vol);
  if (participant instanceof RemoteParticipant) participant.setVolume(vol);
}
```

타일 우상단(품질 아이콘 옆)에 메뉴 버튼(호버 시 노출) + 팝오버:

```tsx
{isRemote && (
  <div className="absolute right-1 top-1 opacity-0 transition-opacity group-hover/vtile:opacity-100">
    <button onClick={() => setMenuOpen((v) => !v)} className="rounded bg-black/55 p-0.5 text-white" aria-label="참가자 옵션">
      <MoreVertical size={14} />
    </button>
    {menuOpen && (
      <>
        <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
        <div className="absolute right-0 top-6 z-50 w-44 rounded-lg border border-zinc-700 bg-zinc-800 p-2 shadow-xl">
          <div className="mb-1 text-[10px] uppercase tracking-wider text-zinc-500">볼륨</div>
          <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => changeVolume(Number(e.target.value))} className="w-full" />
          <button onClick={() => changeVolume(volume === 0 ? 1 : 0)} className="mt-1 w-full rounded px-2 py-1 text-left text-xs text-zinc-300 hover:bg-zinc-700">
            {volume === 0 ? '음소거 해제' : '음소거'}
          </button>
        </div>
      </>
    )}
  </div>
)}
```
(주의: 연결품질 아이콘과 위치 겹침 방지 — 품질 아이콘은 `right-1 top-1`이므로 메뉴 버튼은 품질 아이콘이 있으면 `right-7`로 오프셋. 품질 아이콘 컨테이너에 조건부 `right` 클래스 적용.)

- [ ] **Step 2: 타입·린트** → PASS

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/voice/components/VoiceTile.tsx
git commit -m "feat(voice): 타일 호버 메뉴 — 참가자별 볼륨/로컬 음소거"
```

---

## Task 11: 화면공유 라벨

**Files:**
- Modify: `apps/web/src/features/voice/components/ScreenShareStage.tsx`

- [ ] **Step 1: 큰 화면·썸네일에 "OOO님의 화면" 라벨 추가** — focusedTrack의 참가자 이름. 큰 화면 컨테이너 내 좌상단:

```tsx
{/* 큰 화면 좌상단 라벨 */}
<div className="absolute left-2 top-2 rounded-md bg-black/55 px-2 py-1 text-xs text-white">
  {(focusedTrack.participant.name || focusedTrack.participant.identity)}님의 화면
</div>
```

썸네일 버튼 하단에도 라벨:

```tsx
{/* 썸네일 내부 하단 */}
<span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-1 py-0.5 text-[10px] text-white">
  {tr.participant.name || tr.participant.identity}
</span>
```
(썸네일 버튼을 `relative`로, ParticipantTile 위에 absolute 라벨.)

- [ ] **Step 2: 타입·린트** → PASS

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/voice/components/ScreenShareStage.tsx
git commit -m "feat(voice): 화면공유 스테이지/썸네일에 공유자 라벨"
```

---

## Task 12: 전체 검증 + 운영 QA 체크리스트

- [ ] **Step 1: 전체 검증**

Run: `pnpm --filter @campfire/web typecheck && cd apps/web && pnpm exec vitest run src/features/voice/components/_lib.test.ts && pnpm exec eslint src/features/voice`
Expected: 전부 PASS

- [ ] **Step 2: 운영 QA 체크리스트** (자동화 불가, 강의실+다계정에서 육안)
  - [ ] 카메라 OFF 타일에 아바타/이니셜, 발언 시 초록 링, 이름·음소거 배지
  - [ ] 우측 목록 1컬럼 + 폭이 강의 패널과 동일
  - [ ] 하단 플로팅 컨트롤 바(마이크/카메라/공유/deafen/설정/퇴장), 채팅 입력창 위 중앙
  - [ ] 연결 중/재연결/끊김 헤더 표시, 입장 실패 토스트
  - [ ] deafen 시 상대 소리·본인 마이크 음소거, 해제 시 복원
  - [ ] 타일 호버 볼륨 슬라이더/음소거 동작, 연결 품질 아이콘(불안정 시)
  - [ ] 화면공유 "OOO님의 화면" 라벨(큰 화면·썸네일)
  - [ ] 채널 전환/퇴장 시 잔재 없음(이미 수정된 remount와 함께)

---

## 구현 순서

Task 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 (여기까지 P0 + 레이아웃) → 9 → 10 → 11 (P1) → 12(검증). 각 Task 독립 커밋. P0/레이아웃까지 끝나면 한 번 배포해 중간 QA 가능.
