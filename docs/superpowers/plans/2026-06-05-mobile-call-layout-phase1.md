# 모바일 통화 레이아웃 Phase 1 — 상단 통화 바 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 모바일에서 통화(음성·화상) 중 채팅을 볼 때, 채팅 하단에 흩어지던 컨트롤바·PiP 대신 헤더 아래 고정 `MobileCallBar`(내카메라 썸네일·채널·경과시간·마이크/카메라/확장/나가기)를 띄운다.

**Architecture:** 음성=`VoiceRoom`/화상=`VideoRoom` 양쪽이 LiveKit room context 안에서 공용 `MobileCallBar`를 ChatPanel 헤더 아래 새 슬롯(`#mobile-callbar-slot`)으로 portal. 모바일에선 기존 하단 `VoiceControlBar`·`PiPView`를 숨기고 통화 바로 일원화. 데스크톱은 브레이크포인트로 기존 유지.

**Tech Stack:** Next.js 14, React, TypeScript strict, @livekit/components-react(useLocalParticipant/useRoomContext/useTracks/VideoTrack), Tailwind, Vitest+Testing Library.

작업 위치: worktree `mobile-call`, 브랜치 `feat/mobile-call-layout` (이미 spec 커밋됨).

---

## File Structure

- `apps/web/src/features/call/format-call-duration.ts` — 경과시간 포맷 순수함수(신규, 공용).
- `apps/web/src/features/call/format-call-duration.test.ts` — 단위테스트.
- `apps/web/src/features/call/MobileCallBar.tsx` — 공용 모바일 통화 바(신규). LiveKit room context 안에서 동작, `#mobile-callbar-slot`로 portal.
- `apps/web/src/features/call/MobileCallBar.test.tsx` — 컴포넌트 테스트(livekit 훅 mock).
- `apps/web/src/features/chat/components/ChatPanel.tsx` — 헤더 아래 `#mobile-callbar-slot`(md:hidden) 추가, 기존 `#vc-controls-slot`을 데스크톱 전용으로.
- `apps/web/src/features/voice/components/VoiceRoom.tsx` — 모바일 `MobileCallBar` 렌더(데스크톱 `VoiceControlBar` 유지).
- `apps/web/src/features/video/components/VideoRoom.tsx` — `mode='pip'`에서 모바일은 `PiPView` 대신 `MobileCallBar`.

---

## Task 1: 경과시간 포맷 순수함수

**Files:**
- Create: `apps/web/src/features/call/format-call-duration.ts`
- Test: `apps/web/src/features/call/format-call-duration.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

`apps/web/src/features/call/format-call-duration.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { formatCallDuration } from './format-call-duration';

describe('formatCallDuration', () => {
  it('1시간 미만은 m:ss', () => {
    expect(formatCallDuration(0)).toBe('0:00');
    expect(formatCallDuration(5)).toBe('0:05');
    expect(formatCallDuration(75)).toBe('1:15');
    expect(formatCallDuration(600)).toBe('10:00');
  });
  it('1시간 이상은 h:mm:ss', () => {
    expect(formatCallDuration(3600)).toBe('1:00:00');
    expect(formatCallDuration(3661)).toBe('1:01:01');
  });
  it('음수/비정상은 0:00', () => {
    expect(formatCallDuration(-5)).toBe('0:00');
    expect(formatCallDuration(Number.NaN)).toBe('0:00');
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `cd apps/web && pnpm exec vitest run src/features/call/format-call-duration.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: 구현**

`apps/web/src/features/call/format-call-duration.ts`:
```ts
/** 통화 경과시간(초) → "m:ss" 또는 1시간 이상이면 "h:mm:ss". 음수/NaN은 0:00. */
export function formatCallDuration(totalSeconds: number): string {
  const s = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0;
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${ss}`;
  return `${minutes}:${ss}`;
}
```

- [ ] **Step 4: 통과 확인**

Run: `cd apps/web && pnpm exec vitest run src/features/call/format-call-duration.test.ts`
Expected: PASS (3 passed).

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/call/format-call-duration.ts apps/web/src/features/call/format-call-duration.test.ts
git commit -m "feat(web): 통화 경과시간 포맷 헬퍼"
```

---

## Task 2: MobileCallBar 컴포넌트

LiveKit room context 안에서 마이크/카메라 상태·토글, 경과시간(localParticipant.joinedAt 기준 1초 틱), self-cam 썸네일을 렌더하고 `#mobile-callbar-slot`로 portal. 모바일 전용(슬롯이 md:hidden).

**Files:**
- Create: `apps/web/src/features/call/MobileCallBar.tsx`
- Test: `apps/web/src/features/call/MobileCallBar.test.tsx`

- [ ] **Step 1: 컴포넌트 구현**

`apps/web/src/features/call/MobileCallBar.tsx`:
```tsx
'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocalParticipant, useTracks, VideoTrack } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { Mic, MicOff, Video as VideoIcon, VideoOff, Maximize2, PhoneOff, Volume2, Headphones } from 'lucide-react';
import { formatCallDuration } from './format-call-duration';

interface MobileCallBarProps {
  /** 표시용 채널명 */
  channelName: string;
  /** 음성/화상 — 좌측 아이콘 */
  variant: 'voice' | 'video';
  /** 나가기(퇴장) */
  onLeave: () => void;
  /** 확장 → 풀 통화뷰(해당 채널 video 탭) */
  onExpand: () => void;
}

/**
 * 모바일 통화 중 채팅 화면의 상단 고정 통화 바. ChatPanel 헤더 아래 `#mobile-callbar-slot`로 portal.
 * 반드시 <LiveKitRoom> 하위에서 렌더(포털은 DOM만 이동, room context 유지).
 */
export function MobileCallBar({ channelName, variant, onLeave, onExpand }: MobileCallBarProps) {
  const { localParticipant } = useLocalParticipant();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [elapsed, setElapsed] = useState(0);

  // 슬롯 취득 (채널 이동으로 ChatPanel remount 시 새 노드 — 재취득 위해 mount마다)
  useEffect(() => {
    setSlot(document.getElementById('mobile-callbar-slot'));
  });

  // 경과시간 1초 틱 — joinedAt 기준(없으면 mount 시점)
  useEffect(() => {
    const startMs = localParticipant.joinedAt?.getTime() ?? Date.now();
    const tick = () => setElapsed(Math.floor((Date.now() - startMs) / 1000));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [localParticipant]);

  const isMicOn = localParticipant.isMicrophoneEnabled;
  const isCamOn = localParticipant.isCameraEnabled;

  // self-cam track (로컬 카메라)
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: false }], { onlySubscribed: false });
  const selfCam = tracks.find((t) => t.participant.isLocal);

  if (!slot) return null;

  return createPortal(
    <div className="flex items-center gap-2 border-b border-[#202225] bg-[#1f2023] px-3 py-2">
      {/* self-cam 썸네일 (확장 트리거) */}
      <button
        type="button"
        onClick={onExpand}
        aria-label="통화 확장"
        className="relative h-9 w-14 shrink-0 overflow-hidden rounded-md border border-zinc-700 bg-black"
      >
        {isCamOn && selfCam ? (
          <VideoTrack trackRef={selfCam} className="h-full w-full object-cover -scale-x-100" />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-[10px] text-zinc-500">카메라 끔</span>
        )}
      </button>
      {/* 채널명 + 경과시간 (확장 트리거) */}
      <button type="button" onClick={onExpand} className="flex min-w-0 flex-1 flex-col items-start text-left">
        <span className="flex items-center gap-1 truncate text-[13px] font-medium text-white">
          {variant === 'voice' ? <Volume2 size={13} className="shrink-0 text-orange-400" /> : <VideoIcon size={13} className="shrink-0 text-orange-400" />}
          <span className="truncate">{channelName}</span>
        </span>
        <span className="text-[11px] tabular-nums text-zinc-400">{formatCallDuration(elapsed)}</span>
      </button>
      {/* 컨트롤 */}
      <button
        type="button"
        onClick={() => { void localParticipant.setMicrophoneEnabled(!isMicOn); }}
        aria-label={isMicOn ? '마이크 끄기' : '마이크 켜기'}
        className={`flex h-9 w-9 items-center justify-center rounded-full ${isMicOn ? 'bg-zinc-700 text-white' : 'bg-red-600/80 text-white'}`}
      >
        {isMicOn ? <Mic size={16} /> : <MicOff size={16} />}
      </button>
      <button
        type="button"
        onClick={() => { void localParticipant.setCameraEnabled(!isCamOn); }}
        aria-label={isCamOn ? '카메라 끄기' : '카메라 켜기'}
        className={`flex h-9 w-9 items-center justify-center rounded-full ${isCamOn ? 'bg-zinc-700 text-white' : 'bg-zinc-700/50 text-zinc-400'}`}
      >
        {isCamOn ? <VideoIcon size={16} /> : <VideoOff size={16} />}
      </button>
      <button
        type="button"
        onClick={onExpand}
        aria-label="통화 확장"
        className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-700/50 text-zinc-300"
      >
        <Maximize2 size={15} />
      </button>
      <button
        type="button"
        onClick={onLeave}
        aria-label="통화 나가기"
        className="flex h-9 w-9 items-center justify-center rounded-full bg-red-600 text-white"
      >
        <PhoneOff size={16} />
      </button>
    </div>,
    slot,
  );
}
```
(주: `Headphones` import는 사용 안 하면 제거 — Step 3 typecheck/lint에서 정리.)

- [ ] **Step 2: 컴포넌트 테스트 작성**

`apps/web/src/features/call/MobileCallBar.test.tsx`:
```tsx
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

const setMicrophoneEnabled = vi.fn();
const setCameraEnabled = vi.fn();
let local = { isMicrophoneEnabled: true, isCameraEnabled: false, isLocal: true, joinedAt: new Date(), setMicrophoneEnabled, setCameraEnabled };

vi.mock('@livekit/components-react', () => ({
  useLocalParticipant: () => ({ localParticipant: local }),
  useTracks: () => [],
  VideoTrack: () => null,
}));

import { MobileCallBar } from './MobileCallBar';

beforeEach(() => {
  const slot = document.createElement('div');
  slot.id = 'mobile-callbar-slot';
  document.body.appendChild(slot);
});
afterEach(() => { cleanup(); document.getElementById('mobile-callbar-slot')?.remove(); vi.clearAllMocks(); });

describe('MobileCallBar', () => {
  it('채널명과 컨트롤을 슬롯에 렌더', () => {
    render(<MobileCallBar channelName="스터디룸" variant="voice" onLeave={() => {}} onExpand={() => {}} />);
    expect(screen.getByText('스터디룸')).toBeTruthy();
    expect(screen.getByLabelText('마이크 끄기')).toBeTruthy(); // mic on → 끄기 라벨
    expect(screen.getByLabelText('통화 나가기')).toBeTruthy();
  });
  it('마이크 버튼 클릭 시 setMicrophoneEnabled(false) 호출', () => {
    render(<MobileCallBar channelName="스터디룸" variant="voice" onLeave={() => {}} onExpand={() => {}} />);
    fireEvent.click(screen.getByLabelText('마이크 끄기'));
    expect(setMicrophoneEnabled).toHaveBeenCalledWith(false);
  });
  it('나가기 클릭 시 onLeave 호출', () => {
    const onLeave = vi.fn();
    render(<MobileCallBar channelName="스터디룸" variant="voice" onLeave={onLeave} onExpand={() => {}} />);
    fireEvent.click(screen.getByLabelText('통화 나가기'));
    expect(onLeave).toHaveBeenCalledOnce();
  });
  it('확장 클릭 시 onExpand 호출', () => {
    const onExpand = vi.fn();
    render(<MobileCallBar channelName="스터디룸" variant="video" onLeave={() => {}} onExpand={onExpand} />);
    fireEvent.click(screen.getByLabelText('통화 확장')); // Maximize2 버튼
    expect(onExpand).toHaveBeenCalled();
  });
});
```

- [ ] **Step 3: 테스트·타입체크·lint**

Run:
```
cd apps/web && pnpm exec vitest run src/features/call/MobileCallBar.test.tsx
cd /Users/simu/Documents/GitHub/campfire/.claude/worktrees/mobile-call && pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint 2>&1 | grep -E "MobileCallBar|error" || true
```
Expected: 테스트 통과, typecheck 0, MobileCallBar lint error 없음(미사용 import 있으면 제거).

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/call/MobileCallBar.tsx apps/web/src/features/call/MobileCallBar.test.tsx
git commit -m "feat(web): MobileCallBar — 모바일 통화 상단 바"
```

---

## Task 3: ChatPanel 헤더 아래 통화 바 슬롯

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx`

- [ ] **Step 1: 상단 슬롯 추가**

`ChatPanel.tsx`에서 채널 헤더(`<div className="flex items-center gap-2 border-b ... h-12">...</div>`, 닫는 `</div>`) **바로 다음**에 추가:
```tsx
{/* 모바일 통화 바 슬롯 — MobileCallBar가 portal로 채움. 통화 중에만 채워지고 비면 숨김. 데스크톱은 사용 안 함. */}
<div id="mobile-callbar-slot" className="md:hidden empty:hidden" />
```
(헤더 닫는 태그 위치는 `grep -n 'id="vc-controls-slot"'`로 파일 내 헤더 구조 확인 후, 메시지 영역(`<MessageList`) 시작 직전·헤더 직후에 배치.)

- [ ] **Step 2: 기존 하단 슬롯을 데스크톱 전용으로**

`ChatPanel.tsx`의 `<div ref={vcSlotRef} id="vc-controls-slot" className="pointer-events-none absolute inset-x-0 bottom-full z-30 flex justify-center empty:hidden px-3 pb-2" />`에서 `className`에 `hidden md:flex`를 추가(모바일 숨김). 즉:
```tsx
          <div ref={vcSlotRef} id="vc-controls-slot" className="pointer-events-none absolute inset-x-0 bottom-full z-30 hidden md:flex justify-center empty:hidden px-3 pb-2" />
```
(주: 기존 `flex`를 `hidden md:flex`로 교체. `voiceBarInset` 측정 effect는 그대로 두되, 모바일에선 슬롯이 비어 inset=0이 되어 무해.)

- [ ] **Step 3: 타입체크**

Run: `cd /Users/simu/Documents/GitHub/campfire/.claude/worktrees/mobile-call && pnpm --filter @campfire/web typecheck`
Expected: 0 errors.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/chat/components/ChatPanel.tsx
git commit -m "feat(web): ChatPanel 헤더 아래 모바일 통화 바 슬롯 + 하단 슬롯 데스크톱 전용화"
```

---

## Task 4: VoiceRoom — 모바일 MobileCallBar 렌더

음성 채널: 데스크톱은 기존 `VoiceControlBar`(하단 슬롯), 모바일은 `MobileCallBar`(상단 슬롯). 둘 다 LiveKit room context 안. 채널명·classId는 VoiceRoom props에서 가져온다(없으면 확인 후 전달).

**Files:**
- Modify: `apps/web/src/features/voice/components/VoiceRoom.tsx`

- [ ] **Step 1: VoiceRoom이 channelName/classId/onExpand를 알 수 있는지 확인**

Run: `grep -n "function VoiceRoom\|channelName\|classId\|roomName\|onLeave" apps/web/src/features/voice/components/VoiceRoom.tsx`
- VoiceRoom props에 channelName·classId가 없으면, 호출처(VoicePanel)에서 전달하도록 props 추가. 확장 타깃 URL은 `/c/${classId}/video`.

- [ ] **Step 2: MobileCallBar 렌더 추가**

`VoiceRoom.tsx`의 `<VoiceControlBar onLeave={onLeave} />` 다음 줄에 추가:
```tsx
      <MobileCallBar
        channelName={channelName}
        variant="voice"
        onLeave={onLeave}
        onExpand={() => { if (classId) router.push(`/c/${classId}/video`); }}
      />
```
import 추가: `import { MobileCallBar } from '@/features/call/MobileCallBar';` + `useRouter`(next/navigation) 사용. channelName/classId는 props(Step 1).
(VoiceControlBar는 `hidden md:*` 슬롯, MobileCallBar는 `md:hidden` 슬롯으로 portal되므로 둘 다 렌더해도 브레이크포인트로 한쪽만 보인다.)

- [ ] **Step 3: VoicePanel에서 channelName/classId 전달(필요 시)**

Run: `grep -n "VoiceRoom" apps/web/src/features/voice/components/VoicePanel.tsx`
- `<VoiceRoom ... />`에 `channelName`·`classId` prop 추가(VoicePanel이 이미 보유한 값). 없으면 VoicePanel 호출처(AppShell)에서 받아 전달.

- [ ] **Step 4: 타입체크 + 음성 테스트**

Run: `cd /Users/simu/Documents/GitHub/campfire/.claude/worktrees/mobile-call && pnpm --filter @campfire/web typecheck`
Expected: 0 errors.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/voice
git commit -m "feat(web): 음성 통화 모바일 상단 바 연결"
```

---

## Task 5: VideoRoom — pip 모드 모바일 MobileCallBar

화상 채널: `mode='pip'`(채팅 보는 중)일 때 데스크톱은 기존 `PiPView`, 모바일은 `MobileCallBar`.

**Files:**
- Modify: `apps/web/src/features/video/components/VideoRoom.tsx`

- [ ] **Step 1: pip 분기 확인**

Run: `grep -n "mode === 'pip'\|<PiPView\|channelName\|classId\|onDisconnect\|onClose" apps/web/src/features/video/components/VideoRoom.tsx | head`
- `{mode === 'pip' && (<PiPView .../>)}` 위치 확인. PiPView를 데스크톱 전용으로 감싸고, 모바일은 MobileCallBar.

- [ ] **Step 2: pip 모드 분기 교체**

`{mode === 'pip' && (<PiPView onMaximize={...} onClose={...} />)}` 부분을:
```tsx
      {mode === 'pip' && (
        <>
          <div className="hidden md:block">
            <PiPView onMaximize={onMaximize} onClose={onClose} />
          </div>
          <div className="md:hidden">
            <MobileCallBar
              channelName={channelName}
              variant="video"
              onLeave={onClose}
              onExpand={onMaximize}
            />
          </div>
        </>
      )}
```
(실제 PiPView의 onMaximize/onClose prop명·소스는 Step 1에서 확인해 매핑. `onMaximize`가 video 탭 전환이면 그대로 onExpand로. channelName은 VideoRoom props에서.)
import: `import { MobileCallBar } from '@/features/call/MobileCallBar';`
주: PiPView는 `fixed` 플로팅이라 `md:block` wrapper로 감싸도 위치 영향 없음(자체 fixed). MobileCallBar는 slot portal이라 wrapper와 무관하게 `md:hidden` slot에만 뜸 — wrapper의 `md:hidden`은 MobileCallBar의 렌더 자체를 데스크톱에서 막는 2차 가드.

- [ ] **Step 3: 타입체크**

Run: `cd /Users/simu/Documents/GitHub/campfire/.claude/worktrees/mobile-call && pnpm --filter @campfire/web typecheck`
Expected: 0 errors.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/video/components/VideoRoom.tsx
git commit -m "feat(web): 화상 통화 pip 모바일 상단 바 연결"
```

---

## Task 6: 전체 검증

**Files:** 없음

- [ ] **Step 1: verify**

Run: `cd /Users/simu/Documents/GitHub/campfire/.claude/worktrees/mobile-call && pnpm verify`
Expected: lint 0 errors, typecheck 0, test 통과(DB 통합테스트 7파일 실패는 worktree DATABASE_URL 부재로 무관).

- [ ] **Step 2: 런타임(에뮬/배포 후)**

모바일 폭에서:
1. 음성 채널 입장 → 채팅 탭 → 헤더 아래 통화 바 표시(채널·경과시간·self-cam·마이크/카메라/확장/나가기), 하단 음성 컨트롤바 없음.
2. 화상 채널 입장 → 채팅 탭 → 통화 바 표시, PiPView 플로팅 없음.
3. 마이크/카메라 토글, 확장(→video 탭), 나가기 동작.
4. 데스크톱 폭: 기존 하단 VoiceControlBar·PiPView 정상(회귀 없음).

---

## Self-Review

- **Spec 커버리지**: MobileCallBar(Task2)·상단슬롯(Task3)·하단슬롯 데스크톱화(Task3)·음성 연결(Task4)·화상 pip 연결(Task5)·self-cam 썸네일(Task2 VideoTrack)·경과시간(Task1+2)·모바일 PiP/하단바 억제(Task3/5) 모두 매핑. CameraPiP는 통화 중 isInRoom 자동숨김이라 작업 불필요(spec 명시).
- **Placeholder**: 없음(코드 제공). Task4/5의 prop 매핑은 "확인 후 연결" 단계로 명시(VoiceRoom/PiPView 실제 prop명 확인 필요 — 구현 시 grep).
- **타입 일관성**: `MobileCallBar` props(channelName/variant/onLeave/onExpand)가 Task2 정의·Task4/5 사용 일치. `formatCallDuration` Task1 정의·Task2 사용 일치. 슬롯 id `mobile-callbar-slot` Task2/3 일치.
- **주의(실행자)**: Task4 VoiceRoom·Task5 PiPView의 channelName/classId/onMaximize 실제 prop 유무를 먼저 grep으로 확인하고, 없으면 호출처(VoicePanel/VideoPanel/AppShell)에서 전달하는 추가 step이 필요. LiveKit 훅은 반드시 room context 하위에서.
