# 강의 prejoin 권한 거부 감지 + 브라우저별 해제 안내 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 강의 prejoin에서 카메라/마이크 권한이 거부된 사용자에게 브라우저별 정확한 차단 해제 단계를 안내하고, 설정을 바꾸면 자동으로 미리보기를 복구한다.

**Architecture:** 순수 헬퍼 `getPermissionUnblockGuide(userAgent)`가 브라우저별 단계를 반환. `LecturePrejoin`이 getUserMedia 에러를 `denied`/`nodevice`/`other`로 분류해 분기 렌더하고, Permissions API 구독으로 'granted' 전환 시 자동 re-acquire.

**Tech Stack:** Next.js client component, navigator.mediaDevices, navigator.permissions(PermissionStatus), Vitest. 설계: `docs/superpowers/specs/2026-06-01-permission-unblock-guide-design.md`.

**워크트리 셋업(시작 전 1회):** 루트 `pnpm install` + `./node_modules/.bin/prisma generate --schema prisma/schema.prisma`. commitlint subject 한글 시작.

---

## File Structure

| 파일 | 책임 |
|---|---|
| `apps/web/src/features/camera/lib/permission-guide.ts` (신규) | `getPermissionUnblockGuide(ua)` 순수 헬퍼 |
| `apps/web/src/features/camera/lib/permission-guide.test.ts` (신규) | 단위테스트 |
| `apps/web/src/features/video/components/LecturePrejoin.tsx` | permState 분류 + denied 가이드 + 자동복구 |

---

## Task 1: getPermissionUnblockGuide 순수 헬퍼 (TDD)

**Files:**
- Create: `apps/web/src/features/camera/lib/permission-guide.ts`
- Create: `apps/web/src/features/camera/lib/permission-guide.test.ts`

- [ ] **Step 1: 실패 테스트**

`apps/web/src/features/camera/lib/permission-guide.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { getPermissionUnblockGuide } from './permission-guide';

const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0';
const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
const FIREFOX = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:121.0) Gecko/20100101 Firefox/121.0';

describe('getPermissionUnblockGuide', () => {
  it('Chrome → chromium', () => {
    expect(getPermissionUnblockGuide(CHROME).browser).toBe('chromium');
  });
  it('Edge → chromium', () => {
    expect(getPermissionUnblockGuide(EDGE).browser).toBe('chromium');
  });
  it('Safari → safari', () => {
    expect(getPermissionUnblockGuide(SAFARI).browser).toBe('safari');
  });
  it('Firefox → firefox', () => {
    expect(getPermissionUnblockGuide(FIREFOX).browser).toBe('firefox');
  });
  it('알 수 없는 UA → other', () => {
    expect(getPermissionUnblockGuide('').browser).toBe('other');
  });
  it('모든 분기는 비어있지 않은 steps를 가진다', () => {
    for (const ua of [CHROME, EDGE, SAFARI, FIREFOX, '']) {
      expect(getPermissionUnblockGuide(ua).steps.length).toBeGreaterThan(0);
    }
  });
});
```

- [ ] **Step 2: 실패 확인**

Run (worktree 내부에서): `pnpm --filter @campfire/web exec vitest run src/features/camera/lib/permission-guide.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: 구현**

`apps/web/src/features/camera/lib/permission-guide.ts`:
```ts
export type GuideBrowser = 'chromium' | 'safari' | 'firefox' | 'other';

export interface PermissionUnblockGuide {
  browser: GuideBrowser;
  steps: string[];
}

/**
 * userAgent → 카메라·마이크 차단 해제 단계(한국어). 데스크톱 중심, 기타는 generic.
 * 판정 순서 주의: Chrome/Edge UA에도 'Safari' 토큰이 있어 Chromium·Firefox를 먼저 판정.
 */
export function getPermissionUnblockGuide(userAgent: string): PermissionUnblockGuide {
  const ua = userAgent;
  if (/Edg\//.test(ua) || /Chrome\//.test(ua) || /Chromium\//.test(ua)) {
    return {
      browser: 'chromium',
      steps: [
        '주소창 왼쪽의 자물쇠(또는 설정·튜너) 아이콘을 클릭하세요.',
        "카메라·마이크를 '허용'으로 변경하세요.",
        '페이지를 새로고침하세요.',
      ],
    };
  }
  if (/Firefox\//.test(ua)) {
    return {
      browser: 'firefox',
      steps: [
        '주소창 왼쪽의 권한(카메라) 아이콘을 클릭하세요.',
        "차단된 카메라·마이크의 'X'(차단 해제)를 클릭하세요.",
        '페이지를 새로고침하세요.',
      ],
    };
  }
  if (/Safari\//.test(ua)) {
    return {
      browser: 'safari',
      steps: [
        'Safari 메뉴 → 설정 → 웹사이트로 이동하세요.',
        "카메라·마이크에서 이 사이트를 '허용'으로 변경하세요.",
        '페이지를 새로고침하세요.',
      ],
    };
  }
  return {
    browser: 'other',
    steps: [
      '브라우저 주소창의 권한/설정에서 이 사이트의 카메라·마이크 차단을 해제하세요.',
      '페이지를 새로고침하세요.',
    ],
  };
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/features/camera/lib/permission-guide.test.ts`
Expected: PASS (6 tests). `pnpm --filter @campfire/web typecheck` clean.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/camera/lib/permission-guide.ts apps/web/src/features/camera/lib/permission-guide.test.ts
git commit -m "feat(web): 브라우저별 권한 해제 안내 헬퍼 getPermissionUnblockGuide"
```

---

## Task 2: LecturePrejoin — 거부 분류 + 가이드 + 자동복구

**Files:**
- Modify: `apps/web/src/features/video/components/LecturePrejoin.tsx` (전체 교체)

이 파일은 변경 지점이 여러 곳(import·state·catch·렌더·신규 effect)이라 **파일 전체를 아래 내용으로 교체**한다. 기존 `getMediaPermissionMessageFromError` import는 제거(미사용), `getPermissionUnblockGuide` import 추가, `permErr` → `permState`.

- [ ] **Step 1: LecturePrejoin.tsx 전체 교체**

```tsx
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Video } from 'lucide-react';
import { getMediaSettings, saveMediaSettings } from '@/lib/media-settings';
import { MicLevelMeter } from '@/features/camera/components/MicLevelMeter';
import { getPermissionUnblockGuide } from '@/features/camera/lib/permission-guide';

interface Props {
  isConnecting: boolean;
  error: string | null;
  onJoin: () => void;
}

type PermState = 'denied' | 'nodevice' | 'other' | null;

export function LecturePrejoin({ isConnecting, error, onJoin }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [permState, setPermState] = useState<PermState>(null);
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
    setPermState(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: vId ? { deviceId: { exact: vId } } : { facingMode: 'user' },
        audio: aId ? { deviceId: { exact: aId } } : true,
      });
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
      const name = (err as Error).name;
      setPermState(name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'nodevice' : 'other');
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

  const retryButton = (
    <button
      type="button"
      onClick={() => void acquire(videoInputId, audioInputId)}
      className="mt-1 rounded-md bg-zinc-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-600"
    >
      다시 시도
    </button>
  );

  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-4">
      <p className="text-zinc-300">전체 강의실 강의 세션에 참여하시겠습니까?</p>

      {permState === 'denied' ? (
        <div className="flex w-full max-w-sm flex-col gap-2 rounded-lg bg-zinc-800 p-4">
          <div className="flex items-center gap-2 text-sm text-red-300">
            <Video size={18} className="shrink-0 text-zinc-500" />
            카메라·마이크 권한이 차단되어 있습니다.
          </div>
          <ol className="list-decimal space-y-1 pl-5 text-xs text-zinc-300">
            {getPermissionUnblockGuide(navigator.userAgent).steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
          <p className="text-[11px] text-zinc-500">설정을 바꾸면 자동으로 적용됩니다. 적용되지 않으면 새로고침하세요.</p>
          <div className="flex justify-center">{retryButton}</div>
        </div>
      ) : permState === 'nodevice' ? (
        <div className="flex w-full max-w-sm flex-col items-center gap-2 rounded-lg bg-zinc-800 p-4 text-center">
          <Video size={32} className="text-zinc-600" />
          <p className="text-sm text-red-300">카메라·마이크 장치를 찾을 수 없습니다.</p>
          <p className="text-xs text-zinc-500">장치를 연결한 뒤 다시 시도해 주세요.</p>
          {retryButton}
        </div>
      ) : permState === 'other' ? (
        <div className="flex w-full max-w-sm flex-col items-center gap-2 rounded-lg bg-zinc-800 p-4 text-center">
          <Video size={32} className="text-zinc-600" />
          <p className="text-sm text-red-300">카메라·마이크를 사용할 수 없습니다.</p>
          {retryButton}
        </div>
      ) : (
        <div className="flex w-full max-w-sm flex-col items-center gap-3">
          <video ref={videoRef} autoPlay muted playsInline className="aspect-video w-full -scale-x-100 rounded-lg bg-black object-cover" />
          <MicLevelMeter stream={stream} />
          <div className="flex w-full flex-col gap-2">
            <select aria-label="카메라 선택" value={videoInputId ?? ''} onChange={(e) => onCameraChange(e.target.value)} className="rounded bg-zinc-800 px-2 py-1.5 text-sm text-white">
              {cameras.length === 0 && <option value="">카메라 없음</option>}
              {cameras.map((c) => <option key={c.deviceId} value={c.deviceId}>{c.label || '카메라'}</option>)}
            </select>
            <select aria-label="마이크 선택" value={audioInputId ?? ''} onChange={(e) => onMicChange(e.target.value)} className="rounded bg-zinc-800 px-2 py-1.5 text-sm text-white">
              {mics.length === 0 && <option value="">마이크 없음</option>}
              {mics.map((m) => <option key={m.deviceId} value={m.deviceId}>{m.label || '마이크'}</option>)}
            </select>
          </div>
        </div>
      )}

      {error && <p className="text-sm text-red-400">{error}</p>}
      <button type="button" onClick={handleJoin} disabled={isConnecting} className="rounded-lg bg-orange-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50">
        {isConnecting ? '연결 중...' : '강의 참여'}
      </button>
    </div>
  );
}
```

- [ ] **Step 2: 타입체크·린트 확인**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: exit 0 / no new errors. `getMediaPermissionMessageFromError` 미사용 import가 남지 않았는지(전체 교체로 제거됨) 확인. `PermissionName` 캐스트·`navigator.permissions` 옵셔널 타입 처리로 타입 에러 없어야 함.

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/video/components/LecturePrejoin.tsx
git commit -m "feat(web): prejoin 권한 거부 시 브라우저별 해제 안내·설정 변경 자동복구"
```

---

## Task 3: 전체 검증

- [ ] **Step 1: 타입체크 + 테스트 + 린트**

```
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web exec vitest run src/features/camera/lib/permission-guide.test.ts
pnpm --filter @campfire/web lint
```
Expected: typecheck 0, permission-guide 테스트 통과, lint 0 errors.

- [ ] **Step 2: 빌드**

Run: `pnpm --filter @campfire/web build`
Expected: 성공.

---

## 배포 후 운영 스모크

- 브라우저에서 사이트 카메라·마이크를 **차단**한 상태로 강의 입장 → prejoin에 "권한이 차단되어 있습니다" + **브라우저별 단계 목록** 표시.
- 브라우저 설정에서 **허용으로 변경** → (Permissions API 지원 브라우저) 미리보기가 **자동 복구**(다시 시도 없이). 미지원이면 [다시 시도]/새로고침으로 복구.
- 기기 미연결 → "장치를 찾을 수 없습니다" 별도 안내.
- 정상 권한 → 기존 미리보기·기기선택 동일, [강의 참여] 정상.
