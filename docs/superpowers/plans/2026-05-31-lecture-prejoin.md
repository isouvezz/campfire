# 강의 입장 전 카메라·마이크 미리보기(Prejoin) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** "강의 참여" 화면을 입장 전 카메라 미리보기 + 마이크 레벨 + 기기 선택 prejoin으로 바꿔, 기기 문제를 입장 전에 발견·해결하게 한다.

**Architecture:** 새 `LecturePrejoin` 컴포넌트가 `getUserMedia` 미리보기 + `enumerateDevices` 기기선택을 제공하고, 선택 deviceId를 `media-settings`에 저장한다(이미 `VideoRoom`이 `videoCaptureDefaults`로 읽음 → 입장에 자동 인계). 마이크 레벨은 `MicLevelMeter`로 추출해 설정 모달과 공유. 권한 거부는 인라인 안내 + 입장 허용.

**Tech Stack:** Next.js client component, navigator.mediaDevices(getUserMedia/enumerateDevices), Web Audio AnalyserNode, Vitest. 설계: `docs/superpowers/specs/2026-05-31-lecture-prejoin-design.md`.

**워크트리 셋업(시작 전 1회):** 루트 `pnpm install` + `./node_modules/.bin/prisma generate --schema prisma/schema.prisma`. commitlint subject 한글 시작. `npx` 대신 `./node_modules/.bin/`.

---

## File Structure

| 파일 | 책임 |
|---|---|
| `apps/web/src/features/camera/lib/mic-level.ts` (신규) | `micLevelFromTimeDomain(buf)` 순수 RMS→레벨 |
| `apps/web/src/features/camera/lib/mic-level.test.ts` (신규) | 위 단위테스트 |
| `apps/web/src/features/camera/components/MicLevelMeter.tsx` (신규) | stream→레벨 바(analyser+게이지) |
| `apps/web/src/components/ui/MediaSettingsModal.tsx` | MicrophoneTab이 MicLevelMeter 재사용 |
| `apps/web/src/features/video/components/LecturePrejoin.tsx` (신규) | prejoin 패널 |
| `apps/web/src/features/video/components/VideoPanel.tsx` | 미연결 블록 → LecturePrejoin, "조별 활동…" 제거 |

---

## Task 1: 마이크 레벨 순수 헬퍼 (TDD)

**Files:**
- Create: `apps/web/src/features/camera/lib/mic-level.ts`
- Create: `apps/web/src/features/camera/lib/mic-level.test.ts`

- [ ] **Step 1: 실패 테스트**

`apps/web/src/features/camera/lib/mic-level.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { micLevelFromTimeDomain } from './mic-level';

describe('micLevelFromTimeDomain', () => {
  it('무음(전부 128)은 0', () => {
    expect(micLevelFromTimeDomain(new Uint8Array(16).fill(128))).toBe(0);
  });
  it('최대 진폭(전부 255)은 1로 clamp', () => {
    expect(micLevelFromTimeDomain(new Uint8Array(16).fill(255))).toBe(1);
  });
  it('빈 버퍼는 0(NaN 방지)', () => {
    expect(micLevelFromTimeDomain(new Uint8Array(0))).toBe(0);
  });
  it('약한 신호는 0~1 사이', () => {
    const buf = new Uint8Array(16).fill(128);
    buf[0] = 140; buf[1] = 116;
    const v = micLevelFromTimeDomain(buf);
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThanOrEqual(1);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test mic-level`
Expected: FAIL — module not found.

- [ ] **Step 3: 구현**

`apps/web/src/features/camera/lib/mic-level.ts`:
```ts
/**
 * AnalyserNode getByteTimeDomainData 버퍼(0~255, 무음=128) → 0~1 마이크 레벨.
 * RMS를 3배해 가시화 후 clamp. 빈 버퍼는 0.
 */
export function micLevelFromTimeDomain(buf: Uint8Array): number {
  if (buf.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = ((buf[i] ?? 128) - 128) / 128;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / buf.length);
  return Math.min(1, rms * 3);
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test mic-level`
Expected: PASS (4 tests).

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/camera/lib/mic-level.ts apps/web/src/features/camera/lib/mic-level.test.ts
git commit -m "feat(web): 마이크 레벨 순수 헬퍼 micLevelFromTimeDomain"
```

---

## Task 2: MicLevelMeter 컴포넌트 + 설정 모달 재사용

**Files:**
- Create: `apps/web/src/features/camera/components/MicLevelMeter.tsx`
- Modify: `apps/web/src/components/ui/MediaSettingsModal.tsx` (MicrophoneTab, ~482-620)

- [ ] **Step 1: MicLevelMeter 작성**

`apps/web/src/features/camera/components/MicLevelMeter.tsx`:
```tsx
'use client';

import { useEffect, useState } from 'react';
import { micLevelFromTimeDomain } from '../lib/mic-level';

/** 주어진 MediaStream의 오디오를 analyser로 측정해 16칸 레벨 바 렌더. stream 없으면 0. */
export function MicLevelMeter({ stream }: { stream: MediaStream | null }) {
  const [level, setLevel] = useState(0);

  useEffect(() => {
    const audioTrack = stream?.getAudioTracks()[0];
    if (!stream || !audioTrack) { setLevel(0); return; }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const audioCtx = new Ctx();
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const buf = new Uint8Array(analyser.frequencyBinCount);
    let raf = 0;
    const tick = () => {
      analyser.getByteTimeDomainData(buf);
      setLevel(micLevelFromTimeDomain(buf));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      audioCtx.close().catch(() => {});
    };
  }, [stream]);

  const segments = 16;
  const filled = Math.round(level * segments);
  return (
    <div className="flex h-3 w-full gap-0.5 rounded-md bg-zinc-900 p-1">
      {Array.from({ length: segments }).map((_, i) => (
        <div
          key={i}
          className={`flex-1 rounded-sm transition-colors ${
            i < filled
              ? i < segments * 0.7 ? 'bg-emerald-500' : i < segments * 0.9 ? 'bg-amber-400' : 'bg-red-500'
              : 'bg-zinc-800'
          }`}
        />
      ))}
    </div>
  );
}
```

- [ ] **Step 2: MediaSettingsModal MicrophoneTab 리팩터**

`MediaSettingsModal.tsx` 상단 import에 추가:
```ts
import { MicLevelMeter } from '@/features/camera/components/MicLevelMeter';
```
MicrophoneTab에서 기존 레벨 측정 effect(`const [level, setLevel] = useState(0);` ~ `}, [settings.audioInputId]);`, 약 492-544)를 아래로 교체 — analyser를 직접 돌리지 말고 stream만 state로 보유:
```ts
  const [micStream, setMicStream] = useState<MediaStream | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: settings.audioInputId ? { deviceId: { exact: settings.audioInputId } } : true,
          video: false,
        });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        setMicStream(stream);
      } catch {
        // 권한 없음 등 — 레벨 0 유지
      }
    }
    start();
    return () => {
      cancelled = true;
      setMicStream(null);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [settings.audioInputId]);
```
그리고 기존 `const segments = 16; const filled = ...;`와 입력 레벨 게이지 블록(약 568-617의 `<div className="flex h-3 gap-0.5 ...">...</div>` 게이지)을 아래로 교체(레이블·도움말 텍스트는 유지):
```tsx
      <div>
        <div className="mb-2 text-xs font-medium uppercase tracking-wider text-zinc-400">입력 레벨</div>
        <MicLevelMeter stream={micStream} />
        <p className="mt-2 text-[11px] text-zinc-500">평소 말할 때 녹색 영역까지 들어오면 적정합니다.</p>
      </div>
```
주의: `level`/`segments`/`filled` 지역 변수와 analyser 관련 코드를 모두 제거(고아 변수 없게). `selectDevice`·`toggleNoiseSuppression`·드롭다운·토글은 그대로 둔다.

- [ ] **Step 3: 타입체크·린트·회귀 확인**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 에러 없음(미사용 import/변수 없게). 설정 모달 마이크탭 동작 동일(레벨 바 표시).

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/camera/components/MicLevelMeter.tsx apps/web/src/components/ui/MediaSettingsModal.tsx
git commit -m "refactor(web): 마이크 레벨 바 MicLevelMeter로 추출·설정모달 재사용"
```

---

## Task 3: LecturePrejoin 컴포넌트

**Files:**
- Create: `apps/web/src/features/video/components/LecturePrejoin.tsx`

- [ ] **Step 1: 컴포넌트 작성**

`apps/web/src/features/video/components/LecturePrejoin.tsx`:
```tsx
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

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setStream(null);
  }, []);

  const acquire = useCallback(async (vId?: string, aId?: string) => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setPermErr(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: vId ? { deviceId: { exact: vId } } : { facingMode: 'user' },
        audio: aId ? { deviceId: { exact: aId } } : true,
      });
      streamRef.current = s;
      setStream(s);
      // 실제 잡힌 deviceId를 드롭다운에 반영
      const vId2 = s.getVideoTracks()[0]?.getSettings().deviceId;
      const aId2 = s.getAudioTracks()[0]?.getSettings().deviceId;
      if (vId2) setVideoInputId(vId2);
      if (aId2) setAudioInputId(aId2);
      const devs = await navigator.mediaDevices.enumerateDevices();
      setCameras(devs.filter((d) => d.kind === 'videoinput'));
      setMics(devs.filter((d) => d.kind === 'audioinput'));
    } catch (err) {
      setPermErr(getMediaPermissionMessageFromError(err as Error) ?? '카메라·마이크를 사용할 수 없습니다.');
    }
  }, []);

  // 최초 1회 미리보기 취득. 기기 변경은 핸들러에서 직접 acquire.
  useEffect(() => {
    void acquire(getMediaSettings().videoInputId, getMediaSettings().audioInputId);
    return () => stopStream();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // stream/비디오 엘리먼트가 준비되면 srcObject 연결(재시도 후 재렌더 케이스 포함)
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
    stopStream(); // device-in-use 방지: LiveKit이 잡기 전에 release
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
```

- [ ] **Step 2: 타입체크·린트 확인**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 에러 없음. (Props는 `{ isConnecting, error, onJoin }`만 — classId는 안 받는다. 호출부(Task 4)에서 `onJoin={() => onConnect(classId)}` 클로저로 classId를 쓴다.)

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/video/components/LecturePrejoin.tsx
git commit -m "feat(web): 강의 입장 전 카메라·마이크 미리보기 LecturePrejoin"
```

---

## Task 4: VideoPanel 연결 + 안내문 제거

**Files:**
- Modify: `apps/web/src/features/video/components/VideoPanel.tsx` (미연결 블록 122-136)

- [ ] **Step 1: import 추가**

상단에 추가:
```ts
import { LecturePrejoin } from './LecturePrejoin';
```
(`Video` 아이콘 import는 LecturePrejoin 내부로 옮겨졌으니, VideoPanel에서 `Video`가 더는 안 쓰이면 import 제거 — 사용처 확인 후 미사용이면 삭제.)

- [ ] **Step 2: 미연결 블록 교체**

`// 미연결 — 참여 버튼` 아래의 블록을 아래로 교체(`if (!isActiveTab) return null;`는 유지):
```tsx
  // 미연결 — prejoin(미리보기·기기선택) 후 참여
  if (!isActiveTab) return null;

  return (
    <LecturePrejoin isConnecting={isConnecting} error={error} onJoin={() => onConnect(classId)} />
  );
```
기존의 비디오 아이콘 + "참여하시겠습니까?" + **"조별 활동은 사이드바의 화상 채널을 이용하세요"** + 버튼 마크업은 LecturePrejoin이 대체하므로 제거된다(안내문도 함께 제거 — 요구사항).

- [ ] **Step 3: 타입체크·린트 확인**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 에러 없음. `Video` 등 미사용 import 없게 정리.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/video/components/VideoPanel.tsx
git commit -m "feat(web): 강의 참여 화면을 prejoin으로 교체·조별활동 안내문 제거"
```

---

## Task 5: 전체 검증

- [ ] **Step 1: 타입체크 + 변경 테스트 + 린트**

```
pnpm typecheck                                    # 전 패키지(데스크톱 미설치 실패는 무관 — web/api 통과 확인)
pnpm --filter @campfire/web test mic-level        # 통과
pnpm --filter @campfire/web test _lib             # getMediaPermissionMessageFromError 회귀
pnpm --filter @campfire/web lint                  # 0 errors
```
Expected: web typecheck 0, mic-level·_lib 테스트 통과, lint 0 errors.

- [ ] **Step 2: 빌드**

Run: `pnpm --filter @campfire/web build`
Expected: 성공.

---

## 배포 후 운영 스모크 (구현·배포 후)

- 강의 입장 → "강의 참여" 화면에 **카메라 미리보기 + 마이크 레벨 바 + 카메라/마이크 드롭다운** 표시, "조별 활동…" 문구 사라짐.
- 기기 드롭다운 변경 시 미리보기 전환 + (입장 시 그 기기로 연결).
- 권한 거부 상태(브라우저에서 차단)면 인라인 안내 + [다시 시도], **[강의 참여]는 여전히 눌러 입장 가능**.
- [강의 참여] → 정상 입장, 미리보기에서 고른 카메라/마이크로 연결(미리보기 트랙은 release됨).
- 설정 모달 마이크 탭 레벨 바 정상(MicLevelMeter 추출 회귀 없음).
