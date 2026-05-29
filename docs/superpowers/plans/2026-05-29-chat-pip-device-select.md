# 채팅 카메라 PiP 장치(카메라·마이크) 선택 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 채팅 카메라 PiP 안에서 카메라·마이크 장치를 고르고, 그 선택이 강의/화상/음성 채널 입장 시 실제 capture 장치로 적용되게 한다.

**Architecture:** 신규 `PipDeviceMenu` 컴포넌트가 `enumerateDevices()`로 카메라/마이크 목록을 보여주고 선택값을 기존 `media-settings`(localStorage)에 저장한다. 카메라 선택은 기존 `useCamera` 재시작 트릭을 재사용하고, 마이크는 라벨 표시용으로 권한을 1회 요청 후 트랙을 즉시 해제한다. `VideoRoom`·`VoiceRoom`의 `LiveKitRoom` options에 저장된 deviceId를 capture defaults로 주입해 입장 시 적용한다.

**Tech Stack:** Next.js 14 / React / TypeScript strict, Zustand(`useCameraStore`), Vitest + Testing Library, LiveKit client.

**Spec:** `docs/superpowers/specs/2026-05-29-chat-pip-device-select-design.md`

---

## File Structure

- **Create** `apps/web/src/features/camera/components/PipDeviceMenu.tsx` — PiP용 카메라·마이크 통합 장치 선택 드롭다운.
- **Create** `apps/web/src/features/camera/__tests__/PipDeviceMenu.test.tsx` — 신규 컴포넌트 테스트(기존 CameraDeviceMenu 케이스 이전 포함).
- **Modify** `apps/web/src/features/camera/components/CameraPiP.tsx` — 컨트롤바에 `<PipDeviceMenu />` 추가.
- **Modify** `apps/web/src/features/camera/components/CameraToggleButton.tsx` — 상단 `CameraDeviceMenu` 제거(일원화).
- **Delete** `apps/web/src/features/camera/components/CameraDeviceMenu.tsx` + `apps/web/src/features/camera/__tests__/CameraDeviceMenu.test.tsx` — 로직을 `PipDeviceMenu`로 흡수.
- **Modify** `apps/web/src/features/video/components/VideoRoom.tsx` — `LiveKitRoom` options에 capture defaults deviceId 주입.
- **Modify** `apps/web/src/features/voice/components/VoiceRoom.tsx` — 동일.

저장소(`media-settings.ts`)는 `videoInputId`/`audioInputId` 필드가 이미 있어 **변경 없음**.

---

## Task 1: `PipDeviceMenu` 컴포넌트 (TDD)

**Files:**
- Create: `apps/web/src/features/camera/components/PipDeviceMenu.tsx`
- Test: `apps/web/src/features/camera/__tests__/PipDeviceMenu.test.tsx`

- [ ] **Step 1: 실패하는 테스트 작성**

`apps/web/src/features/camera/__tests__/PipDeviceMenu.test.tsx`:

```tsx
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { PipDeviceMenu } from '../components/PipDeviceMenu';
import { useCameraStore } from '../store';

function resetStore() {
  useCameraStore.setState({
    localStream: null,
    localEnabled: false,
    permissionState: 'unknown',
    isInRoom: false,
    userEnabled: true,
  });
}

describe('PipDeviceMenu', () => {
  beforeEach(() => {
    resetStore();
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('열면 카메라·마이크 목록을 렌더', async () => {
    const enumerateDevices = vi.fn().mockResolvedValue([
      { deviceId: 'cam1', kind: 'videoinput', label: '내장 카메라', groupId: '' },
      { deviceId: 'mic1', kind: 'audioinput', label: '내장 마이크', groupId: '' },
    ]);
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices } });

    const { getByLabelText, findByText } = render(<PipDeviceMenu />);
    fireEvent.click(getByLabelText('카메라·마이크 변경'));

    expect(enumerateDevices).toHaveBeenCalled();
    expect(await findByText('내장 카메라')).toBeTruthy();
    expect(await findByText('내장 마이크')).toBeTruthy();
  });

  it('카메라 선택 → videoInputId 저장 + stream 없으면 userEnabled 즉시 true', async () => {
    const enumerateDevices = vi.fn().mockResolvedValue([
      { deviceId: 'cam-A', kind: 'videoinput', label: 'A', groupId: '' },
      { deviceId: 'cam-B', kind: 'videoinput', label: 'B', groupId: '' },
    ]);
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices } });

    const { getByLabelText, findByText } = render(<PipDeviceMenu />);
    fireEvent.click(getByLabelText('카메라·마이크 변경'));
    fireEvent.click(await findByText('B'));

    const raw = localStorage.getItem('campfire:media-settings:v1');
    expect(JSON.parse(raw!)).toMatchObject({ videoInputId: 'cam-B' });
    expect(useCameraStore.getState().userEnabled).toBe(true);
  });

  it('카메라 선택 + localStream 있음 → userEnabled false, ended 후 true', async () => {
    const enumerateDevices = vi.fn().mockResolvedValue([
      { deviceId: 'cam-A', kind: 'videoinput', label: 'A', groupId: '' },
    ]);
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices } });

    const captured: { handler: (() => void) | null } = { handler: null };
    const mockTrack = {
      addEventListener: (_e: string, h: () => void) => { captured.handler = h; },
      stop: vi.fn(),
    };
    const mockStream = { getTracks: () => [mockTrack] } as unknown as MediaStream;
    useCameraStore.setState({ localStream: mockStream });

    const { getByLabelText, findByText } = render(<PipDeviceMenu />);
    fireEvent.click(getByLabelText('카메라·마이크 변경'));
    fireEvent.click(await findByText('A'));

    expect(useCameraStore.getState().userEnabled).toBe(false);
    expect(captured.handler).not.toBeNull();
    captured.handler!();
    expect(useCameraStore.getState().userEnabled).toBe(true);
  });

  it('마이크 선택 → audioInputId 저장', async () => {
    const enumerateDevices = vi.fn().mockResolvedValue([
      { deviceId: 'mic-1', kind: 'audioinput', label: '마이크 1', groupId: '' },
      { deviceId: 'mic-2', kind: 'audioinput', label: '마이크 2', groupId: '' },
    ]);
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices } });

    const { getByLabelText, findByText } = render(<PipDeviceMenu />);
    fireEvent.click(getByLabelText('카메라·마이크 변경'));
    fireEvent.click(await findByText('마이크 2'));

    const raw = localStorage.getItem('campfire:media-settings:v1');
    expect(JSON.parse(raw!)).toMatchObject({ audioInputId: 'mic-2' });
  });

  it('마이크 라벨이 비면 권한 1회 요청 후 트랙 정지·재조회', async () => {
    const enumerateDevices = vi.fn()
      .mockResolvedValueOnce([
        { deviceId: 'mic-1', kind: 'audioinput', label: '', groupId: '' },
      ])
      .mockResolvedValueOnce([
        { deviceId: 'mic-1', kind: 'audioinput', label: '실제 마이크', groupId: '' },
      ]);
    const stop = vi.fn();
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] });
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices, getUserMedia } });

    const { getByLabelText, findByText } = render(<PipDeviceMenu />);
    fireEvent.click(getByLabelText('카메라·마이크 변경'));

    expect(await findByText('실제 마이크')).toBeTruthy();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(stop).toHaveBeenCalled();
    expect(enumerateDevices).toHaveBeenCalledTimes(2);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/features/camera/__tests__/PipDeviceMenu.test.tsx`
Expected: FAIL — `Failed to resolve import '../components/PipDeviceMenu'`.

- [ ] **Step 3: 컴포넌트 구현**

`apps/web/src/features/camera/components/PipDeviceMenu.tsx`:

```tsx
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
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/features/camera/__tests__/PipDeviceMenu.test.tsx`
Expected: PASS (5 tests).

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/camera/components/PipDeviceMenu.tsx apps/web/src/features/camera/__tests__/PipDeviceMenu.test.tsx
git commit -m "feat(camera): PiP 카메라·마이크 장치 선택 메뉴 추가"
```

---

## Task 2: PiP에 메뉴 삽입 · 상단 메뉴 제거 · CameraDeviceMenu 삭제

**Files:**
- Modify: `apps/web/src/features/camera/components/CameraPiP.tsx:220-241`
- Modify: `apps/web/src/features/camera/components/CameraToggleButton.tsx:7,54`
- Delete: `apps/web/src/features/camera/components/CameraDeviceMenu.tsx`
- Delete: `apps/web/src/features/camera/__tests__/CameraDeviceMenu.test.tsx`

- [ ] **Step 1: `CameraPiP.tsx`에 import 추가**

기존 import 블록(상단, 12행 `getMediaSettings` import 아래)에 추가:

```tsx
import { PipDeviceMenu } from './PipDeviceMenu';
```

- [ ] **Step 2: 컨트롤바 버튼 그룹에 `<PipDeviceMenu />` 삽입**

현행 `<div className="flex gap-1">`(220행) 블록의 첫 자식으로 추가. 기존:

```tsx
        <div className="flex gap-1">
          <button
            onClick={toggleMinimized}
```

수정 후:

```tsx
        <div className="flex gap-1">
          <PipDeviceMenu />
          <button
            onClick={toggleMinimized}
```

- [ ] **Step 3: `CameraToggleButton.tsx`에서 `CameraDeviceMenu` 제거**

7행 import 삭제:

```tsx
import { CameraDeviceMenu } from './CameraDeviceMenu';
```

54행 사용처 삭제 — 기존:

```tsx
        <button onClick={handleClick} className={buttonClass} aria-label={label} title={label}>
          <Icon size={18} />
        </button>
        {!isBlocked && <CameraDeviceMenu />}
      </div>
```

수정 후:

```tsx
        <button onClick={handleClick} className={buttonClass} aria-label={label} title={label}>
          <Icon size={18} />
        </button>
      </div>
```

- [ ] **Step 4: CameraDeviceMenu 파일·테스트 삭제**

```bash
git rm apps/web/src/features/camera/components/CameraDeviceMenu.tsx apps/web/src/features/camera/__tests__/CameraDeviceMenu.test.tsx
```

- [ ] **Step 5: camera 테스트 전체 + typecheck로 회귀 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/features/camera`
Expected: PASS — `CameraDeviceMenu.test.tsx`는 사라지고 `PipDeviceMenu.test.tsx` 포함 전부 통과. `CameraToggleButton.test.tsx`도 통과(메뉴 제거 후에도 토글 동작 검증).

Run: `pnpm --filter @campfire/web exec tsc --noEmit`
Expected: 에러 없음 (CameraDeviceMenu에 대한 잔여 참조 없음).

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/features/camera/components/CameraPiP.tsx apps/web/src/features/camera/components/CameraToggleButton.tsx
git commit -m "feat(camera): 장치 선택 PiP로 일원화 — 상단 CameraDeviceMenu 제거"
```

---

## Task 3: 입장 시 선택 장치 적용 — VideoRoom · VoiceRoom

**Files:**
- Modify: `apps/web/src/features/video/components/VideoRoom.tsx:1704-1724`
- Modify: `apps/web/src/features/voice/components/VoiceRoom.tsx:55-69`

> `getMediaSettings`는 두 파일 모두 이미 import되어 있다(추가 import 불필요).

- [ ] **Step 1: `VideoRoom.tsx` — `return` 직전 const 추가 + options 수정**

`handleError` 함수와 `return (` 사이(현행 1703~1705행)에 const 추가. 기존:

```tsx
  function handleError(err: Error) {
    const message = getMediaPermissionMessageFromError(err);
    if (message) setPermissionError(message);
  }

  return (
```

수정 후:

```tsx
  function handleError(err: Error) {
    const message = getMediaPermissionMessageFromError(err);
    if (message) setPermissionError(message);
  }

  const ms = getMediaSettings();

  return (
```

이어서 options 블록(현행 1716~1724행) 수정. 기존:

```tsx
      options={{
        // echoCancellation·noiseSuppression은 항상 ON. AGC는 노트북 마이크 화이트 노이즈 증폭 원인이라
        // 사용자 설정 default OFF — 음량 부족 시 MediaSettings에서 켜기.
        audioCaptureDefaults: {
          autoGainControl: getMediaSettings().autoGainControl,
          echoCancellation: true,
          noiseSuppression: true,
        },
      }}
```

수정 후:

```tsx
      options={{
        // echoCancellation·noiseSuppression은 항상 ON. AGC는 노트북 마이크 화이트 노이즈 증폭 원인이라
        // 사용자 설정 default OFF — 음량 부족 시 MediaSettings에서 켜기.
        // videoInputId·audioInputId: 채팅 PiP에서 미리 고른 장치를 입장 시 capture 기본 장치로 적용.
        videoCaptureDefaults: ms.videoInputId ? { deviceId: ms.videoInputId } : undefined,
        audioCaptureDefaults: {
          ...(ms.audioInputId ? { deviceId: ms.audioInputId } : {}),
          autoGainControl: ms.autoGainControl,
          echoCancellation: true,
          noiseSuppression: true,
        },
      }}
```

- [ ] **Step 2: `VoiceRoom.tsx` — `return` 직전 const 추가 + options 수정**

`return (`(현행 56행) 직전에 const 추가. 기존:

```tsx
  const closeShare = useCallback(() => { userClosedRef.current = true; setViewingSid(null); }, []);

  return (
```

수정 후:

```tsx
  const closeShare = useCallback(() => { userClosedRef.current = true; setViewingSid(null); }, []);

  const ms = getMediaSettings();

  return (
```

이어서 options 블록(현행 62~69행) 수정. 기존:

```tsx
      options={{
        // AGC는 노트북 화이트 노이즈 원인이라 사용자 설정 default OFF (MediaSettings에서 켤 수 있음).
        audioCaptureDefaults: {
          autoGainControl: getMediaSettings().autoGainControl,
          echoCancellation: true,
          noiseSuppression: true,
        },
      }}
```

수정 후:

```tsx
      options={{
        // AGC는 노트북 화이트 노이즈 원인이라 사용자 설정 default OFF (MediaSettings에서 켤 수 있음).
        // videoInputId·audioInputId: 채팅 PiP에서 미리 고른 장치를 입장 시 capture 기본 장치로 적용.
        videoCaptureDefaults: ms.videoInputId ? { deviceId: ms.videoInputId } : undefined,
        audioCaptureDefaults: {
          ...(ms.audioInputId ? { deviceId: ms.audioInputId } : {}),
          autoGainControl: ms.autoGainControl,
          echoCancellation: true,
          noiseSuppression: true,
        },
      }}
```

- [ ] **Step 3: typecheck**

Run: `pnpm --filter @campfire/web exec tsc --noEmit`
Expected: 에러 없음. (`videoCaptureDefaults`/`audioCaptureDefaults`는 LiveKit `RoomOptions` 타입과 일치; `ms.videoInputId`는 truthy 분기에서 string.)

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/video/components/VideoRoom.tsx apps/web/src/features/voice/components/VoiceRoom.tsx
git commit -m "feat(video): 입장 시 채팅에서 고른 카메라·마이크 장치를 capture 기본값으로 적용"
```

---

## Task 4: 전체 검증 + 런타임 수동 확인

**Files:** (없음 — 검증 전용)

- [ ] **Step 1: 전체 verify**

Run: `pnpm verify`
Expected: lint + typecheck + test 모두 exit 0.

- [ ] **Step 2: 런타임 수동 검증 (chrome-devtools 또는 로컬 dev)**

체크리스트:
1. 채팅 탭 PiP 컨트롤바의 ⚙ 버튼 클릭 → 카메라/마이크 두 그룹 드롭다운 표시.
2. 마이크 그룹 처음 열 때 마이크 권한 프롬프트 1회 → 허용 시 실제 장치 이름 표시. (스트림은 유지되지 않음 — 탭에 마이크 사용 표시가 남지 않아야 함)
3. 비기본 카메라 선택 → PiP 영상이 해당 카메라로 즉시 전환.
4. 비기본 카메라·마이크를 고른 상태에서 **강의** 입장 → publish되는 카메라·마이크가 선택한 장치인지 확인(LiveKit 방 안 DeviceDropdown/MediaSettings에서 현재 장치 확인).
5. 동일하게 **음성 채널** 입장 → 선택한 마이크로 publish되는지 확인.
6. 상단 토글 버튼 옆 `⌄`(기존 카메라 메뉴)가 더 이상 없는지 확인. 토글 켜기/끄기는 정상.

- [ ] **Step 3: 검증 결과 기록**

`pnpm verify` 출력과 런타임 체크 결과를 요약 보고. 실패 시 해당 Task로 돌아가 수정.

---

## Self-Review (작성자 확인 완료)

- **Spec 커버리지**: 카메라 선택(Task 1·2) / 마이크 선택+권한(Task 1) / PiP 일원화·상단 제거(Task 2) / CameraDeviceMenu 삭제(Task 2) / 입장 시 적용 video+voice(Task 3) / 테스트(Task 1·4) — 모든 spec 항목에 대응 Task 존재.
- **Placeholder**: 없음. 모든 코드 단계에 실제 코드 포함.
- **타입 일관성**: `videoInputId`/`audioInputId`/`autoGainControl`은 `MediaSettings` 필드명과 일치. `selectCamera`/`selectMic`/`reenable` 시그니처 일관. `getByLabelText('카메라·마이크 변경')`는 컴포넌트의 `aria-label`과 일치.
