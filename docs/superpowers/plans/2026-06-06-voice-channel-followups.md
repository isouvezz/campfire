# 화상 채널 후속 수정 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 화상 채널 운영 피드백 4건 수정 — 컨트롤바 복귀 깨짐 버그픽스, 모바일 트리거 재배치, 좁은 채팅 헤더 케밥, 적응형 화상 PiP.

**Architecture:** 기존 portal-slot 패턴(`#vc-grid-slot`/`#vc-controls-slot[-main]`) 위에서 작업. 신규 적응형 PiP는 셸(AppShell, 드래그·위치·복귀·퇴장 + `#vc-pip-slot`)과 콘텐츠(VoiceRoom hidden 호스트 내 LiveKit 컨텍스트, 마이크·화면공유 영상 portal)로 분리. 드래그/위치 인프라는 강의/카메라 PiP(`@/features/video/components/_lib`)를 재사용.

**Tech Stack:** Next.js 15 App Router, TypeScript strict, Tailwind, `@livekit/components-react`, lucide-react, vitest.

---

## 사전 정보 (구현자 필독)

- 워크트리: `/Users/simu/Documents/GitHub/campfire/.claude/worktrees/voice-followups`, 브랜치 `feat/voice-channel-followups`. 커밋 전 `git branch --show-current` 확인.
- 검증: `pnpm --filter @campfire/web typecheck` / `lint` / `test`. (Prisma client 미생성이면 `pnpm prisma generate` 1회 — typecheck용.)
- 금지: `any`, `@ts-ignore`, `localStorage`/`sessionStorage` 직접 접근(`@/lib/storage`의 `safeLocalStorage`/`safeSessionStorage` 경유). commitlint: subject 한글로 시작(대문자 라틴 금지). 커밋 끝에:
  ```
  Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>
  ```
- 모두 프론트엔드 전용. 마이그레이션/백엔드 변경 없음.

### 핵심 좌표
- `VoiceControlBar.tsx` 슬롯 effect: 라인 87-92. 버튼 컨테이너: 라인 122 (`flex flex-nowrap`).
- `VoiceChannelView.tsx`: main(슬롯 포함)이 `isDesktop || showMainMobile`일 때 렌더, `connected` prop 보유.
- `AppShell.tsx`: `#vc-controls-slot-main` 마운트 라인 ~1227, FloatingVoiceBar 라인 1288-1294, VoiceMobileSheet 라인 1287, import 라인 33-34.
- `ChatPanel.tsx`: 데스크톱 아이콘 행 `<div className="hidden md:flex ...">` 라인 626, 모바일 케밥 `<div className="md:hidden">` 라인 710, `#vc-controls-slot` 라인 ~809(showVoiceControlSlot 가드).
- `ScreenShareStage.tsx`: `voice-screenshare-changed` 이벤트 발신 라인 105 (`detail:{active:boolean}`). `pickFocusedScreenShare` in `voice/components/_lib.ts`.
- PiP 인프라: `@/features/video/components/_lib`의 `clampPipPosition`, `getPipDefaultPosition`. 카메라 PiP 드래그 패턴: `CameraPiP.tsx:136-169`. 위치 저장 패턴: `camera/lib/pip-position.ts`. `PipPosition` 타입: `@/lib/media-settings`.

---

## Task 1: #4 — 컨트롤바 슬롯 재바인딩 버그픽스

**증상**: PIP에서 화상채널 복귀 시 컨트롤바가 좁은 채팅 슬롯(360px)에 portal돼 버튼이 세로로 깨짐. **원인**: `VoiceControlBar` 슬롯 effect에 `setTimeout(find,0)` 재시도 없음 + 데스크톱 복귀 시 재탐색 이벤트 미발신.

**Files:**
- Modify: `apps/web/src/features/voice/components/VoiceControlBar.tsx:87-92, 122`
- Modify: `apps/web/src/features/voice/components/VoiceChannelView.tsx`

- [ ] **Step 1: VoiceControlBar 슬롯 effect에 setTimeout 재시도 추가**

`VoiceControlBar.tsx`의 슬롯 effect(라인 87-92)를 교체:
```tsx
  useEffect(() => {
    const find = () => setSlot(document.getElementById('vc-controls-slot-main') ?? document.getElementById('vc-controls-slot'));
    find();
    // 방어적 재시도 — #vc-controls-slot-main이 같은 커밋에 마운트 안 되는 복귀 케이스 대비(그리드와 동일).
    const t = setTimeout(find, 0);
    window.addEventListener('vc-grid-slot-changed', find);
    return () => { clearTimeout(t); window.removeEventListener('vc-grid-slot-changed', find); };
  }, [pathname]);
```

- [ ] **Step 2: 컨트롤바 컨테이너에 가로 넘침 가드 추가**

`VoiceControlBar.tsx` 라인 122의 컨테이너 className에서 `flex flex-nowrap`을 좁은 슬롯에서도 안 깨지게 보강. `max-w-[calc(100vw-1rem)] overflow-x-auto` 추가:
```tsx
    <div className="pointer-events-auto flex flex-nowrap items-center gap-1.5 max-w-[calc(100vw-1rem)] overflow-x-auto rounded-full border border-[#202225] bg-[#2c2e35]/95 px-2 py-1.5 shadow-xl backdrop-blur">
```
(폴백 슬롯에 들어가도 버튼이 가로 스크롤될 뿐 세로로 깨지지 않음.)

- [ ] **Step 3: VoiceChannelView가 main 슬롯 마운트 시 재탐색 이벤트 발송**

`VoiceChannelView.tsx`에서, main(=`#vc-controls-slot-main` 포함)이 마운트되는 조건이 바뀔 때 `vc-grid-slot-changed`를 발송해 컨트롤바/그리드가 재탐색하도록 한다. 컴포넌트 상단(기존 `useState`들 아래)에 effect 추가. `connected`와 `isDesktop`이 main 렌더를 좌우하므로 그 둘을 deps로:
```tsx
  // main(#vc-controls-slot-main/#vc-grid-slot 포함) 마운트 조건이 바뀌면 portal 소비자(컨트롤바·그리드)가
  // 슬롯을 재취득하도록 알림. (PIP 복귀 시 데스크톱은 pathname만으론 타이밍이 어긋남)
  useEffect(() => {
    const t = setTimeout(() => window.dispatchEvent(new Event('vc-grid-slot-changed')), 0);
    return () => clearTimeout(t);
  }, [connected, isDesktop]);
```
(파일 상단 import에 `useEffect`가 없으면 추가: `import { useEffect, useState, type ReactNode } from 'react';`)

- [ ] **Step 4: 타입체크 + 린트**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 0 errors.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/voice/components/VoiceControlBar.tsx apps/web/src/features/voice/components/VoiceChannelView.tsx
git commit -m "fix(voice): PIP 복귀 시 컨트롤바 슬롯 재바인딩(메인 슬롯) + 가로 넘침 가드

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 2: #1 — 모바일 '카메라 보기' 트리거 재배치

**Files:**
- Modify: `apps/web/src/features/voice/components/VoiceMobileSheet.tsx:62-69`

- [ ] **Step 1: 트리거 버튼 위치를 컨트롤바 위로 올림**

`VoiceMobileSheet.tsx`의 트리거 버튼(라인 62-69) className에서 `bottom-20`을 컨트롤바(채팅 입력창 위 ~`bottom-full`)와 겹치지 않게 더 위로. 입력창(~56px)+컨트롤바(~48px) 위가 되도록 `bottom-[8.5rem]`로 변경하고 safe-area 반영:
```tsx
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-[calc(8.5rem+env(safe-area-inset-bottom))] right-4 z-40 flex items-center gap-1.5 rounded-full border border-[#202225] bg-[#232428] px-3 py-2 text-xs text-zinc-200 shadow-xl md:hidden"
      >
        <ChevronUp size={14} /> 카메라 보기
      </button>
```

- [ ] **Step 2: 타입체크 + 린트 + 커밋**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
```bash
git add apps/web/src/features/voice/components/VoiceMobileSheet.tsx
git commit -m "fix(voice): 모바일 '카메라 보기' 트리거를 컨트롤바 위로 재배치(겹침 제거)

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 3: #2 — 좁은 채팅 헤더 케밥 통합

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx` (props, 라인 626·710)
- Modify: `apps/web/src/components/layout/AppShell.tsx` (renderChatPanel)

- [ ] **Step 1: ChatPanel에 compactActions prop 추가**

`ChatPanel.tsx`의 props 인터페이스(컴포넌트 props 타입)에 추가:
```tsx
  /** true면 모든 폭에서 헤더 액션을 케밥 하나로 통합(화상채널 360px 채팅용). */
  compactActions?: boolean;
```
그리고 시그니처 구조분해에 `compactActions = false` 추가.

- [ ] **Step 2: 데스크톱 아이콘 행 / 케밥 분기를 compactActions로 보강**

라인 626의 데스크톱 아이콘 행 컨테이너:
```tsx
              <div className={`${compactActions ? 'hidden' : 'hidden md:flex'} items-center gap-1`}>
```
라인 710의 케밥 컨테이너:
```tsx
              <div className={compactActions ? '' : 'md:hidden'}>
```
(compactActions=true → 아이콘 행 항상 숨김 + 케밥 항상 표시. false → 현행 뷰포트 분기 유지.)

- [ ] **Step 3: AppShell renderChatPanel이 VOICE 채널에 compactActions 전달**

`AppShell.tsx`의 `renderChatPanel(channel)` 내 `<ChatPanel ... />`에 prop 추가:
```tsx
      compactActions={channel?.type === 'VOICE'}
```
(VOICE 채널 채팅 헤더만 케밥. 일반 텍스트/DM 불변.)

- [ ] **Step 4: 타입체크 + 린트 + 커밋**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
```bash
git add apps/web/src/features/chat/components/ChatPanel.tsx apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(voice): 화상채널 360px 채팅 헤더 액션을 케밥으로 통합(compactActions)

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 4: #3 — 적응형 화상 PiP (VoicePiP)

`FloatingVoiceBar`를 드래그 가능한 적응형 PiP로 대체. 셸(AppShell)=위치/드래그/복귀/퇴장 + `#vc-pip-slot`. 콘텐츠(VoiceRoom)=마이크 토글 + 화면공유 영상.

**Files:**
- Create: `apps/web/src/features/voice/lib/pip-position.ts`
- Create: `apps/web/src/features/voice/components/VoicePiP.tsx`
- Create: `apps/web/src/features/voice/components/VoicePiPContent.tsx`
- Modify: `apps/web/src/features/voice/components/VoiceRoom.tsx` (VoicePiPContent 마운트)
- Modify: `apps/web/src/components/layout/AppShell.tsx` (FloatingVoiceBar→VoicePiP)
- Delete: `apps/web/src/features/voice/components/FloatingVoiceBar.tsx`

- [ ] **Step 1: voice PiP 위치 localStorage 헬퍼 생성**

`apps/web/src/features/voice/lib/pip-position.ts`:
```tsx
'use client';

import type { PipPosition } from '@/lib/media-settings';
import { safeLocalStorage } from '@/lib/storage';

// 카메라 PiP와 별도 키 — 독립 드래그.
const KEY = 'campfire:voice-pip-position:v1';

export function getVoicePipPosition(): PipPosition | null {
  try {
    const raw = safeLocalStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object'
      && typeof (parsed as PipPosition).x === 'number'
      && typeof (parsed as PipPosition).y === 'number') {
      return parsed as PipPosition;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveVoicePipPosition(pos: PipPosition): void {
  safeLocalStorage.setItem(KEY, JSON.stringify(pos));
}
```

- [ ] **Step 2: VoicePiP 셸 생성 (드래그·위치·복귀·퇴장·슬롯)**

`apps/web/src/features/voice/components/VoicePiP.tsx`:
```tsx
'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PhoneOff } from 'lucide-react';
import { clampPipPosition, getPipDefaultPosition } from '@/features/video/components/_lib';
import type { PipPosition } from '@/lib/media-settings';
import { getVoicePipPosition, saveVoicePipPosition } from '../lib/pip-position';

const DRAG_THRESHOLD = 4;
const MARGIN = 12;

interface VoicePiPProps {
  channelName: string;
  onLeave: () => void;
  /** 화상 채널 뷰로 복귀. */
  onReturn: () => void;
}

/**
 * 적응형 화상 PiP — 접속 중 다른 채널 볼 때. 평소 컴팩트 바, 화면공유 시 영상 확장.
 * 셸은 위치/드래그/복귀/퇴장만 담당하고, 마이크·영상은 LiveKit 컨텍스트(VoicePiPContent)가
 * #vc-pip-slot에 portal한다.
 */
export function VoicePiP({ channelName, onLeave, onReturn }: VoicePiPProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null);
  const [pos, setPos] = useState<PipPosition | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [expanded, setExpanded] = useState(false);

  // 화면공유 활성 → 확장(영상). 기존 voice-screenshare-changed 이벤트(detail.active) 재사용.
  useEffect(() => {
    function onShare(e: Event) { setExpanded(!!(e as CustomEvent<{ active: boolean }>).detail?.active); }
    window.addEventListener('voice-screenshare-changed', onShare);
    return () => window.removeEventListener('voice-screenshare-changed', onShare);
  }, []);

  // 위치 산출 — 크기(expanded) 변할 때 재계산.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const saved = getVoicePipPosition();
    const w = el.offsetWidth, h = el.offsetHeight;
    setPos(saved ? clampPipPosition(saved, w, h, viewport, MARGIN) : getPipDefaultPosition(w, h, viewport, MARGIN));
  }, [expanded]);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!pos) return;
    if ((e.target as HTMLElement).closest('button')) return; // 버튼 클릭 살림
    dragRef.current = { startX: e.clientX, startY: e.clientY, originX: pos.x, originY: pos.y, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const ds = dragRef.current;
    if (!ds) return;
    const dx = e.clientX - ds.startX, dy = e.clientY - ds.startY;
    if (!ds.moved && Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) return;
    if (!ds.moved) { ds.moved = true; setIsDragging(true); }
    const el = containerRef.current;
    if (!el) return;
    setPos(clampPipPosition({ x: ds.originX + dx, y: ds.originY + dy }, el.offsetWidth, el.offsetHeight, { width: window.innerWidth, height: window.innerHeight }, MARGIN));
  }
  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const ds = dragRef.current;
    dragRef.current = null;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* noop */ }
    if (ds?.moved) { setIsDragging(false); if (pos) saveVoicePipPosition(pos); }
  }
  function handleReturn() { if (!isDragging) onReturn(); }

  return (
    <div
      ref={containerRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      style={{ position: 'fixed', left: pos?.x ?? 0, top: pos?.y ?? 0, opacity: pos === null ? 0 : 1, pointerEvents: pos === null ? 'none' : undefined }}
      className={`z-40 select-none overflow-hidden rounded-xl border border-[#202225] bg-[#232428] shadow-2xl ${expanded ? 'w-64' : ''} ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
    >
      {/* 확장 시: 화면공유 영상 슬롯(클릭=복귀) */}
      {expanded && (
        <div id="vc-pip-slot" onClick={handleReturn} className="relative aspect-video w-full bg-black" />
      )}
      {/* 바: 채널명(클릭=복귀) + (컴팩트 시 슬롯=마이크) + 퇴장 */}
      <div className="flex items-center gap-2 px-3 py-2">
        <button type="button" onClick={handleReturn} className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-medium text-green-400 hover:text-green-300" title="화상 채널로 이동">
          <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-green-500" />
          <span className="truncate">🔊 {channelName}</span>
        </button>
        {!expanded && <div id="vc-pip-slot" className="flex items-center" />}
        <button type="button" onClick={onLeave} aria-label="퇴장" title="퇴장" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-600 text-white hover:bg-red-500">
          <PhoneOff size={14} />
        </button>
      </div>
    </div>
  );
}
```
> 주: `#vc-pip-slot`은 compact/expanded 중 한 곳에만 렌더되므로(둘 중 하나) DOM에 항상 1개 — id 유일.

- [ ] **Step 3: VoicePiPContent 생성 (LiveKit 컨텍스트 → 슬롯 portal)**

`apps/web/src/features/voice/components/VoicePiPContent.tsx` — 마이크 토글 + 화면공유 영상을 `#vc-pip-slot`에 portal. `VoiceControlBar`/`ScreenShareStage`의 LiveKit 사용 패턴을 따른다:
```tsx
'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { Track } from 'livekit-client';
import { Mic, MicOff } from 'lucide-react';
import { VideoTrack, useTracks, useLocalParticipant } from '@livekit/components-react';
import { pickFocusedScreenShare } from './_lib';

/**
 * VoicePiP 셸의 #vc-pip-slot에 portal되는 LiveKit 콘텐츠.
 * - 컴팩트: 마이크 토글 버튼.
 * - 화면공유 활성: 포커스된 공유 영상(VideoTrack).
 * 슬롯은 셸이 제공하며, 셸이 마운트될 때만(접속 중+다른 채널) 존재한다.
 */
export function VoicePiPContent() {
  const pathname = usePathname();
  const { localParticipant } = useLocalParticipant();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const shareTracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }], { onlySubscribed: true });
  const sids = shareTracks.map((t) => t.publication.trackSid);
  const focusedSid = pickFocusedScreenShare(sids, null);
  const focused = shareTracks.find((t) => t.publication.trackSid === focusedSid) ?? null;

  // 슬롯 재취득 — 셸이 compact↔expanded로 #vc-pip-slot을 옮기므로 화면공유 변화/경로 변화에 재탐색.
  useEffect(() => {
    const find = () => setSlot(document.getElementById('vc-pip-slot'));
    find();
    const t = setTimeout(find, 0);
    window.addEventListener('voice-screenshare-changed', find);
    window.addEventListener('vc-grid-slot-changed', find);
    return () => { clearTimeout(t); window.removeEventListener('voice-screenshare-changed', find); window.removeEventListener('vc-grid-slot-changed', find); };
  }, [pathname, focusedSid]);

  if (!slot) return null;
  const isMicOn = localParticipant.isMicrophoneEnabled;

  return createPortal(
    focused ? (
      <VideoTrack trackRef={focused} className="h-full w-full object-contain" />
    ) : (
      <button
        type="button"
        onClick={() => { void localParticipant.setMicrophoneEnabled(!isMicOn); }}
        aria-label={isMicOn ? '마이크 끄기' : '마이크 켜기'}
        title={isMicOn ? '마이크 끄기' : '마이크 켜기'}
        className={`flex h-9 w-9 items-center justify-center rounded-full ${isMicOn ? 'bg-zinc-700 text-white' : 'bg-red-600/80 text-white'}`}
      >
        {isMicOn ? <Mic size={14} /> : <MicOff size={14} />}
      </button>
    ),
    slot,
  );
}
```
> `pickFocusedScreenShare(sids, null)` 시그니처는 `voice/components/_lib.ts`의 실제 정의에 맞춰 인자 조정(현재 viewingSid 인자를 받음 — null 전달로 첫 공유 선택). 실제 시그니처 확인 후 사용.

- [ ] **Step 4: VoiceRoom에 VoicePiPContent 마운트**

`VoiceRoom.tsx`의 `<LiveKitRoom>` 자식으로 `<VoicePiPContent />` 추가(다른 모니터/스테이지 옆). import 추가:
```tsx
import { VoicePiPContent } from './VoicePiPContent';
```
`<RoomAudioRenderer />` 부근에 `<VoicePiPContent />` 한 줄 추가. (슬롯 없으면 null 반환하므로 항상 마운트 무해.)

- [ ] **Step 5: AppShell에서 FloatingVoiceBar → VoicePiP 교체**

`AppShell.tsx`:
- import 라인 33 교체: `import { VoicePiP } from '@/features/voice/components/VoicePiP';` (FloatingVoiceBar import 제거)
- 라인 1288-1294의 `<FloatingVoiceBar .../>`를 교체:
```tsx
        {voice.connection && voice.activeChannelId && selectedChannel?.id !== voice.activeChannelId && (
          <VoicePiP
            channelName={voice.connection.channelName}
            onLeave={voice.leave}
            onReturn={() => router.push(`/c/${voice.activeChannelClassId}/chat/${voice.activeChannelId}`)}
          />
        )}
```

- [ ] **Step 6: FloatingVoiceBar 삭제 + 참조 확인**

```bash
grep -rn "FloatingVoiceBar" apps/web/src   # AppShell 외 참조 없어야
git rm apps/web/src/features/voice/components/FloatingVoiceBar.tsx
```
(테스트/스토리 참조가 있으면 STOP하고 보고.)

- [ ] **Step 7: 타입체크 + 린트**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 0 errors. `pickFocusedScreenShare` 시그니처 불일치 시 Step 3 주석대로 인자 맞춤.

- [ ] **Step 8: 커밋**

```bash
git add apps/web/src/features/voice/lib/pip-position.ts apps/web/src/features/voice/components/VoicePiP.tsx apps/web/src/features/voice/components/VoicePiPContent.tsx apps/web/src/features/voice/components/VoiceRoom.tsx apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(voice): 적응형 화상 PiP — 컴팩트 컨트롤+화면공유 영상, 드래그·복귀(FloatingVoiceBar 대체)

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 5: 통합 검증

- [ ] **Step 1: 전체 정적 검증**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint && pnpm --filter @campfire/web test`
Expected: typecheck/lint 0, 단위테스트 통과(DB 의존 API 테스트는 DATABASE_URL 없으면 환경 실패 — 무시).

- [ ] **Step 2: 런타임 QA 체크리스트 (필수 — 이전 교훈)**

로컬 dev(워크트리 web을 빈 포트로, Playwright+가짜카메라; [[project_voice_channel_ux_redesign]] 메모 참조) 또는 수동:
- [ ] 데스크톱: 접속→다른 채널 → VoicePiP 컴팩트(채널명+마이크+퇴장) 표시, 드래그·위치저장, 클릭 복귀
- [ ] **PIP에서 화상채널 복귀 → 컨트롤바 정상(가로, 안 깨짐)** ← #4 핵심
- [ ] 화면공유 활성 시 PiP가 영상으로 확장, 종료 시 컴팩트로 축소
- [ ] 좁은 화상채널 채팅 헤더가 케밥(⋮)으로, 일반 텍스트 채널 헤더는 아이콘 유지(회귀 없음)
- [ ] 모바일: '카메라 보기' 트리거가 컨트롤바·입력창과 안 겹침
- [ ] 회귀: 강의/카메라 PiP, DM/텍스트 채널 정상

- [ ] **Step 3: (선택) 단위 테스트 커밋** — compactActions 분기나 pip-position 헬퍼에 테스트 추가 시.

---

## 리스크 / 주의
- **`#vc-pip-slot` 유일성**: VoicePiP의 compact/expanded 슬롯은 삼항으로 한쪽만 렌더 → DOM에 1개. 셸은 접속+다른채널일 때만 마운트되므로 화상채널 뷰(메인 슬롯)와 동시 출현 안 함.
- **`pickFocusedScreenShare` 시그니처**: 실제 정의(`voice/components/_lib.ts:26`) 확인 후 인자 맞출 것.
- **마이크 토글 위치**: 셸(컨텍스트 밖)이 아니라 콘텐츠(LiveKit 컨텍스트)에서 처리 — 셸은 슬롯만 제공.
- **#4 이벤트 재사용**: `vc-grid-slot-changed`를 컨트롤바·그리드·PiP콘텐츠가 공유 구독. VoiceChannelView가 main 마운트 시 발송하므로 데스크톱 복귀 타이밍 해소.
