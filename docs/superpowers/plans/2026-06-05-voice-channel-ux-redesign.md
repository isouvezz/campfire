# 화상 채널(VOICE) UX 재구성 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 화상 채널을 카메라 그리드가 메인·채팅이 우측 서브인 독립 뷰로 재구성하고, 명시적 입장(프리조인)/퇴장과 디스코드형 영구 플로팅 컨트롤·모바일 플로팅·사이드바 프로필 아바타를 도입한다.

**Architecture:** LiveKit 연결(VoiceRoom)은 채널 전환과 무관하게 AppShell 레벨에 **항상 마운트 유지**한다(디스코드형 지속). 카메라 그리드/컨트롤바는 기존 코드가 이미 쓰는 **React portal 슬롯 패턴**(`#vc-controls-slot`, `#vc-share-slot`)으로 메인 영역에 배치한다. 화상 채널을 선택해 보고 있을 때만 메인에 그리드 슬롯이 존재하고, 다른 채널을 볼 땐 슬롯이 사라지며 `FloatingVoiceBar`가 연결 상태를 표시한다.

**Tech Stack:** Next.js 14 App Router, TypeScript strict, React, Tailwind, LiveKit (`@livekit/components-react`), Zustand, vitest, Playwright.

---

## 사전 정보 (구현자 필독)

- 패키지 매니저: `pnpm`. 워크스페이스 루트에서 실행.
- 검증 명령:
  - 타입체크: `pnpm --filter @campfire/web typecheck`
  - 린트: `pnpm --filter @campfire/web lint`
  - 단위테스트: `pnpm --filter @campfire/web test`
- **금지(CONSTITUTION)**: `any`, `@ts-ignore`, `localStorage`/`sessionStorage` 직접 접근(래퍼 사용), 환경변수 직접 참조. Prisma migration/Socket 이벤트/LiveKit 토큰 영역 미수정.
- 이 작업은 **백엔드/마이그레이션 변경 없음**. 프론트엔드 전용.
- 커밋 메시지 컨벤션: Conventional Commits, subject 한글로 시작(영문 대문자 시작 금지 — commitlint 거부). 끝에:
  ```
  Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>
  ```

### 현재 구조 핵심 좌표

- `apps/web/src/components/layout/AppShell.tsx`
  - `onVoiceJoin` 정의: `:1077-1081` (현재 클릭 시 즉시 `voice.join` 호출 + chat URL로 push)
  - 메인 영역 컨테이너: `:1123` (`md:flex-row`), `<main>`: `:1124`
  - ChatPanel 렌더 분기: `:1167-1216`
  - VideoPanel(강의, 항상 마운트): `:1218-1236`
  - VoicePanel(현재 우측/하단 패널, `voice.connection`일 때만): `:1246-1259`
- `apps/web/src/features/voice/components/VoicePanel.tsx` — 우측 세로/하단 패널. 내부에 `VoiceRoom`.
- `apps/web/src/features/voice/components/VoiceRoom.tsx` — `LiveKitRoom`(연결 본체) + `VoiceParticipants`(그리드, `:27-41`) + `VoiceControlBar`(`:83`) + 화면공유/모니터.
- `apps/web/src/features/voice/components/VoiceControlBar.tsx` — `#vc-controls-slot`에 portal(`:85`). 이미 확립된 portal 패턴의 레퍼런스.
- `apps/web/src/features/voice/hooks/useVoiceChannel.ts` — `join`(`:207`), `leave`(`:251`), 반환값(`:269-279`).
- `apps/web/src/features/voice/hooks/_lib.ts` — `Participant` 인터페이스(`:11`), `buildParticipantsMap`(`:45`).
- `apps/web/src/components/layout/sidebars/ChatSidebar.tsx` — VOICE 섹션(`:291-379`), 참여자 목록(`:352-378`), 클릭 핸들러(`:314-318`).
- `apps/web/src/features/video/components/LecturePrejoin.tsx` — 재사용 대상 프리조인.
- `apps/web/src/components/ui/AvatarWithStatus.tsx` — 아바타+상태점. ChatSidebar에 이미 import됨.
- `apps/web/src/features/chat/components/ChatPanel.tsx` — `#vc-controls-slot` 슬롯 정의(`:797`).

---

## Phase 0 — 사이드바 참여자 프로필 아바타 (req 4, 격리·저위험)

### Task 1: 참여자 데이터에 avatarUrl 추가 + 사이드바 아바타 교체

**Files:**
- Modify: `apps/web/src/features/voice/hooks/_lib.ts:11`
- Modify: `apps/web/src/features/voice/hooks/useVoiceChannel.ts:22-25`
- Modify: `apps/web/src/components/layout/sidebars/ChatSidebar.tsx:352-378`
- Test: `apps/web/src/features/voice/hooks/_lib.test.ts` (신규 또는 기존에 추가)

- [ ] **Step 1: `buildParticipantsMap`가 avatarUrl을 보존하는 실패 테스트 작성**

기존 `_lib.test.ts`가 있으면 거기에, 없으면 생성:

```ts
import { describe, it, expect } from 'vitest';
import { buildParticipantsMap } from './_lib';

describe('buildParticipantsMap avatarUrl', () => {
  it('participant의 avatarUrl을 보존한다', () => {
    const map = buildParticipantsMap([
      { id: 'ch1', data: [{ userId: 'u1', userName: '홍길동', avatarUrl: 'https://x/a.png' }] },
    ]);
    expect(map.get('ch1')?.[0]?.avatarUrl).toBe('https://x/a.png');
  });

  it('avatarUrl이 없으면 undefined로 둔다', () => {
    const map = buildParticipantsMap([
      { id: 'ch1', data: [{ userId: 'u1', userName: '홍길동' }] },
    ]);
    expect(map.get('ch1')?.[0]?.avatarUrl).toBeUndefined();
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test _lib.test`
Expected: FAIL — `Participant` 타입에 `avatarUrl`이 없어 타입 에러 또는 값 누락.

- [ ] **Step 3: `_lib.ts`의 Participant 인터페이스에 avatarUrl 추가**

`apps/web/src/features/voice/hooks/_lib.ts:11` 부근:

```ts
interface Participant {
  userId: string;
  userName: string;
  avatarUrl?: string | null;
}
```

`buildParticipantsMap`이 `data`를 그대로 매핑한다면 추가 변경 불필요(필드가 통과됨). dedup 로직에서 객체를 재구성한다면 `avatarUrl`도 복사하도록 보강한다.

- [ ] **Step 4: `useVoiceChannel.ts`의 Participant 인터페이스에 avatarUrl 추가**

`apps/web/src/features/voice/hooks/useVoiceChannel.ts:22-25`:

```ts
interface Participant {
  userId: string;
  userName: string;
  avatarUrl?: string | null;
}
```

(API는 이미 `avatarUrl`을 반환하므로 fetch 매핑 변경 불필요 — `route.ts:47-52`에서 반환 확인됨.)

- [ ] **Step 5: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test _lib.test`
Expected: PASS

- [ ] **Step 6: 사이드바 참여자 목록의 이니셜 div를 AvatarWithStatus로 교체**

`apps/web/src/components/layout/sidebars/ChatSidebar.tsx:352-378`의 참여자 렌더 블록에서, 현재 이니셜 div(`:360-364`)를 교체. `AvatarWithStatus`는 이미 import되어 있음(`:416`에서 사용 중). 말하는 중(green ring)·뮤트 표시는 유지:

```tsx
{pList.length > 0 && (
  <div className="ml-6 mt-0.5 space-y-1 pb-1.5">
    {pList.map((p) => {
      const audioState = voiceParticipantStates?.get(p.userId);
      const isSpeaking = audioState?.isSpeaking ?? false;
      const isMuted = audioState?.isMuted ?? false;
      return (
        <div key={p.userId} className="flex items-center gap-2 py-0.5 text-[11px] text-zinc-500">
          <div className={`shrink-0 rounded-full ${isSpeaking ? 'ring-2 ring-green-400/60' : ''}`}>
            <AvatarWithStatus userId={p.userId} name={p.userName} avatarUrl={p.avatarUrl} size="xs" showStatus={false} />
          </div>
          <span className={`flex-1 truncate ${isSpeaking ? 'text-zinc-300' : ''}`}>{p.userName}</span>
          {isMuted && (
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0 text-red-400" aria-label="뮤트">
              <line x1="1" y1="1" x2="23" y2="23" />
              <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
              <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2c0 .76-.13 1.49-.35 2.17" />
              <line x1="12" x2="12" y1="19" y2="22" />
            </svg>
          )}
        </div>
      );
    })}
  </div>
)}
```

- [ ] **Step 7: 타입체크 + 린트**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 통과(에러 0).

- [ ] **Step 8: 커밋**

```bash
git add apps/web/src/features/voice/hooks/_lib.ts apps/web/src/features/voice/hooks/_lib.test.ts apps/web/src/features/voice/hooks/useVoiceChannel.ts apps/web/src/components/layout/sidebars/ChatSidebar.tsx
git commit -m "feat(voice): 사이드바 화상 채널 참여자에 프로필 아바타 표시

Participant 타입에 avatarUrl 추가, 이니셜 div를 AvatarWithStatus로 교체.

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Phase 1 — 프리조인 컴포넌트 일반화 (재사용 준비)

### Task 2: LecturePrejoin에 옵셔널 카피 prop 추가 (additive, 강의 회귀 0)

**Files:**
- Modify: `apps/web/src/features/video/components/LecturePrejoin.tsx:10-20, 146-215`

목표: 강의 전용 문구("강의 참여" 등)를 옵셔널 prop으로 분리해 화상 채널에서도 재사용. **기존 호출부(강의)는 prop 미전달 시 현재와 동일하게 동작**해야 함(additive only).

- [ ] **Step 1: Props 인터페이스에 옵셔널 카피 prop 추가**

`apps/web/src/features/video/components/LecturePrejoin.tsx:10-16`:

```tsx
interface Props {
  isConnecting: boolean;
  error: string | null;
  /** 'open'이면 모더레이터 강의 열기 모드(AI 체크박스 노출, 버튼 라벨 변경). */
  mode?: 'join' | 'open';
  /** 상단 안내 문구 override. 미지정 시 강의 기본 문구. */
  prompt?: string;
  /** 입장 버튼 라벨 override. 미지정 시 강의 기본 라벨. */
  joinLabel?: string;
  onJoin: (opts?: { aiSummaryEnabled: boolean }) => void;
}
```

- [ ] **Step 2: 시그니처 구조분해에 prompt/joinLabel 추가**

`:20`:

```tsx
export function LecturePrejoin({ isConnecting, error, mode = 'join', prompt, joinLabel, onJoin }: Props) {
```

- [ ] **Step 3: 상단 문구를 prop 우선으로 변경**

`:148`:

```tsx
<p className="text-zinc-300">{prompt ?? (mode === 'open' ? '강의를 열고 참여합니다.' : '전체 강의실 강의 세션에 참여하시겠습니까?')}</p>
```

- [ ] **Step 4: 버튼 라벨을 prop 우선으로 변경**

`:212-214`:

```tsx
<button type="button" onClick={handleJoin} disabled={isConnecting} className="rounded-lg bg-orange-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50">
  {isConnecting ? '연결 중...' : joinLabel ?? (mode === 'open' ? '강의 열기 및 참여' : '강의 참여')}
</button>
```

- [ ] **Step 5: 강의 회귀 확인 — 기존 호출부 점검**

Run: `grep -rn "LecturePrejoin" apps/web/src`
기존 호출부(강의 VideoPanel 경유)가 `prompt`/`joinLabel`을 전달하지 않는지 확인. 전달 안 하면 기본 문구 유지 → 회귀 없음.

- [ ] **Step 6: 타입체크 + 린트 + 커밋**

```bash
pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint
git add apps/web/src/features/video/components/LecturePrejoin.tsx
git commit -m "refactor(video): LecturePrejoin에 prompt·joinLabel 옵셔널 prop (화상채널 재사용 준비)

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Phase 2 — 명시적 입장 (클릭 ↔ 접속 분리)

### Task 3: 화상 채널 클릭이 자동 접속하지 않고 뷰만 연다

**Files:**
- Modify: `apps/web/src/components/layout/AppShell.tsx:1077-1081`
- Modify: `apps/web/src/components/layout/sidebars/ChatSidebar.tsx:314-326`

핵심: 채널 클릭 = 라우팅(선택)만. 접속은 Phase 3의 프리조인 `입장` 버튼에서. 사이드바는 "보는 중(viewing)"과 "접속됨(joined=isActive)"을 모두 자연스럽게 표시.

- [ ] **Step 1: AppShell의 onVoiceJoin을 '선택(라우팅)'으로 변경**

`apps/web/src/components/layout/AppShell.tsx:1077-1081`. `voice.join` 호출 제거, 라우팅만:

```tsx
onVoiceJoin: (channelId: string) => {
  router.push(`/c/${selectedClassId}/chat/${channelId}`);
  setIsSidebarOpen(false);
},
```

> 주: prop 이름 `onVoiceJoin`은 ChatSidebar 인터페이스와의 호환을 위해 유지(시그니처 변경 최소화). 동작만 '선택'으로 바뀐다. 실제 접속은 Task 6의 프리조인이 `voice.join`을 호출.

- [ ] **Step 2: 사이드바 클릭 핸들러를 항상 '선택'으로 변경**

`apps/web/src/components/layout/sidebars/ChatSidebar.tsx:314-318`:

```tsx
<button
  onClick={() => onChannelSelect(ch)}
  disabled={voiceIsConnecting}
```

> `onChannelSelect(ch)`는 VOICE 채널 선택 시 `/c/{classId}/chat/{channelId}`로 라우팅한다(기존 onVoiceJoin과 동일 URL). AppShell이 이 URL+`selectedChannel.type==='VOICE'`를 보고 Phase 3에서 VoiceChannelView를 렌더.

- [ ] **Step 3: viewing/joined 시각 구분 추가**

`apps/web/src/components/layout/sidebars/ChatSidebar.tsx:320-326`. `isActive`(joined=녹색) 유지하되, `isViewing && !isActive`일 때 살짝 하이라이트:

```tsx
className={`flex flex-1 items-center gap-1.5 rounded px-2 py-1.5 text-[13px] transition-colors disabled:opacity-50 ${
  isActive
    ? 'bg-green-900/30 text-green-400'
    : isViewing
      ? 'bg-[#35373c] text-white'
      : vHasUnread
        ? 'font-semibold text-white hover:bg-[#35373c]'
        : 'text-zinc-500 hover:bg-[#35373c] hover:text-zinc-300'
} ${isActive ? 'pr-7' : ''}`}
```

(`isViewing`은 `:304`에 이미 정의됨.)

- [ ] **Step 4: 타입체크 + 린트**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 통과.

- [ ] **Step 5: 수동 검증 (dev)**

`pnpm --filter @campfire/web dev` 실행 → 화상 채널 클릭 시 **자동 접속되지 않고**(우측 카메라 패널 안 뜸) 그 채널 채팅만 열리는지 확인. (이 시점엔 아직 프리조인 미구현이라 입장 수단이 없음 — Phase 3에서 추가. 중간 상태 정상.)

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/components/layout/AppShell.tsx apps/web/src/components/layout/sidebars/ChatSidebar.tsx
git commit -m "feat(voice): 화상 채널 클릭은 뷰 선택만, 자동 접속 제거

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Phase 3 — 레이아웃 재구성 (카메라 메인 + 채팅 우측 + 프리조인)

> **이 페이즈가 핵심·고위험.** LiveKit 연결은 AppShell 레벨에 항상 마운트 유지하고, 카메라 그리드는 portal로 메인 슬롯에 배치한다. 작업 단위를 작게 쪼개고 각 단계마다 dev에서 시각 확인할 것.

### Task 4: 카메라 그리드를 portal로 분리 (`#vc-grid-slot`)

**Files:**
- Modify: `apps/web/src/features/voice/components/VoiceRoom.tsx:27-41, 58-91`
- 참조: `apps/web/src/features/voice/components/VoiceControlBar.tsx:83-90` (portal 패턴 레퍼런스)

목표: `VoiceParticipants`(그리드)를 `#vc-grid-slot`이 있으면 거기에 portal, 없으면 렌더 안 함. 그리드 자체는 다열 반응형으로 개선.

- [ ] **Step 1: VoiceParticipants를 portal 기반 + 반응형 그리드로 변경**

`apps/web/src/features/voice/components/VoiceRoom.tsx`. 상단 import에 추가:

```tsx
import { useEffect, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
```

`VoiceParticipants`를 교체(`:27-41`):

```tsx
function VoiceParticipants() {
  const participants = useParticipants();
  const pathname = usePathname();
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  // 화상 채널 뷰가 마운트/리마운트되면 슬롯 노드가 새로 생긴다(VoiceControlBar와 동일 패턴).
  useEffect(() => {
    const find = () => setSlot(document.getElementById('vc-grid-slot'));
    find();
    // 슬롯이 다음 틱에 생기는 경우 대비 1회 재시도
    const t = setTimeout(find, 0);
    return () => clearTimeout(t);
  }, [pathname]);

  if (!slot) return null;

  const n = participants.length;
  const cols = n <= 1 ? 'grid-cols-1' : n <= 4 ? 'grid-cols-2' : n <= 9 ? 'grid-cols-3' : 'grid-cols-4';

  return createPortal(
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto p-3">
        <div className={`grid gap-2 ${cols}`}>
          {participants.map((p) => (
            <VoiceTile key={p.identity} participant={p} />
          ))}
        </div>
        {participants.length <= 1 && (
          <p className="mt-3 text-center text-xs text-zinc-500">아직 아무도 없어요</p>
        )}
      </div>
    </div>,
    slot,
  );
}
```

- [ ] **Step 2: 타입체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 통과(이 단계에선 슬롯이 아직 없어 그리드가 화면에 안 보일 수 있음 — Task 5에서 슬롯 제공).

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/voice/components/VoiceRoom.tsx
git commit -m "feat(voice): 카메라 그리드를 vc-grid-slot portal·반응형 다열로 분리

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

### Task 5: VoiceChannelView 신규 — 메인=그리드 슬롯, 우측=채팅 360px

**Files:**
- Create: `apps/web/src/features/voice/components/VoiceChannelView.tsx`
- Modify: `apps/web/src/components/layout/AppShell.tsx:1167-1216` (VOICE 채널이면 VoiceChannelView 렌더)

- [ ] **Step 1: VoiceChannelView 컴포넌트 생성**

`apps/web/src/features/voice/components/VoiceChannelView.tsx`:

```tsx
'use client';

import { useState, type ReactNode } from 'react';
import { PanelRightClose, PanelRightOpen } from 'lucide-react';

interface VoiceChannelViewProps {
  /** 메인(카메라) 영역: 접속 시 그리드 슬롯, 미접속 시 프리조인. */
  main: ReactNode;
  /** 우측 채팅 패널(그 화상 채널의 ChatPanel). */
  chat: ReactNode;
}

/**
 * 화상 채널 뷰: 메인=카메라(가변), 우측=채팅(고정 ~360px, 접기 가능).
 * 모바일(md 미만)에서는 채팅이 메인, 카메라 UI는 플로팅(FloatingVoiceBar/바텀시트)으로
 * 처리하므로 이 컴포넌트의 좌우 분할은 md↑에서만 적용한다.
 */
export function VoiceChannelView({ main, chat }: VoiceChannelViewProps) {
  const [chatOpen, setChatOpen] = useState(true);
  return (
    <div className="flex h-full flex-col md:flex-row">
      {/* 메인 카메라 영역 — 모바일에선 숨기고(플로팅으로 대체) md↑에서만 표시 */}
      <div className="relative hidden min-w-0 flex-1 md:flex md:flex-col">
        {main}
        <button
          type="button"
          onClick={() => setChatOpen((v) => !v)}
          className="absolute right-2 top-2 z-10 rounded-lg bg-black/40 p-1.5 text-zinc-300 hover:bg-black/60"
          aria-label={chatOpen ? '채팅 접기' : '채팅 펼치기'}
          title={chatOpen ? '채팅 접기' : '채팅 펼치기'}
        >
          {chatOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
        </button>
      </div>
      {/* 채팅: md↑에선 우측 360px 고정(접기), 모바일에선 전체폭 메인 */}
      <div className={`flex min-h-0 flex-col md:border-l md:border-[#202225] ${chatOpen ? 'flex-1 md:w-[360px] md:flex-none' : 'flex-1 md:hidden'}`}>
        {chat}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: AppShell에서 VOICE 채널일 때 VoiceChannelView 렌더**

`apps/web/src/components/layout/AppShell.tsx`. 상단 import 추가:

```tsx
import { VoiceChannelView } from '@/features/voice/components/VoiceChannelView';
```

`:1167-1216`의 ChatPanel 렌더 분기를 수정. `selectedChannel?.type === 'VOICE'`이면 VoiceChannelView로 감싸고, main에는 그리드 슬롯(`#vc-grid-slot`) + 하단 컨트롤 슬롯, chat에는 기존 ChatPanel을 그대로 넣는다. 접속 여부에 따라 슬롯/프리조인을 전환(Task 6):

```tsx
) : selectedChannel?.type === 'VOICE' ? (
  <VoiceChannelView
    main={
      voice.connection && voice.activeChannelId === selectedChannel.id ? (
        <div className="flex h-full flex-col bg-[#1e1f22]">
          <div id="vc-grid-slot" className="min-h-0 flex-1" />
          <div id="vc-controls-slot-main" className="flex shrink-0 justify-center border-t border-[#202225] p-2 empty:hidden" />
        </div>
      ) : (
        <VoicePrejoinPanel
          channelId={selectedChannel.id}
          channelName={selectedChannelName}
          isConnecting={voice.isConnecting}
          error={voice.joinError}
          onJoin={() => voice.join(selectedChannel.id)}
        />
      )
    }
    chat={
      <ChatPanel
        channelId={selectedChannel.id}
        channelName={selectedChannelName}
        channelDescription={selectedChannel.description}
        channelType={selectedChannel.type}
        classId={selectedClassId}
        classRole={currentClassRole}
        onOpenSidebar={() => setIsSidebarOpen(true)}
        isPrivateChannel={selectedChannel.isPrivate ?? false}
        canAccessContent={selectedChannel.canAccessContent ?? true}
        socket={socket}
        getUserStatus={getUserStatus}
        isFavorited={selectedChannel.isFavorited ?? false}
        onToggleFavorite={() => { if (selectedChannel) favoriteMutation.mutate(selectedChannel.id); }}
        onOpenChannelDetail={() => { if (selectedChannel) setDetailChannel(selectedChannel); }}
        onMarkAsRead={markAsRead}
        onSearchOpen={() => setIsSearchOpen(true)}
        onMentionNavigate={() => { /* 화상채널 채팅에서도 동일 동작 필요 시 기존 핸들러 추출해 공유 */ }}
        targetMessageId={targetMessageId}
        threadNotifications={threadNotifications}
        onMarkThreadRead={markThreadRead}
        onMarkAllThreadRead={markAllThreadRead}
        onNavigateDm={handleNavigateDm}
      />
    }
  />
) : (
  <ChatPanel
    /* ...기존 텍스트 채널 ChatPanel 그대로... */
  />
)}
```

> **구현 주의:** 위 VOICE 분기의 ChatPanel은 기존 텍스트 채널 ChatPanel(`:1168-1215`)과 prop이 거의 동일하다. `onMentionNavigate`/`openThreadRequest`/`onThreadRequestConsumed`/`pendingThread` 등 클로저 핸들러는 기존 블록에서 동일하게 복사하라(축약하지 말 것). 중복이 부담되면 ChatPanel 호출을 `renderChatPanel(channel)` 지역 함수로 추출해 텍스트/보이스 양쪽에서 호출한다(권장).

- [ ] **Step 3: VoiceControlBar가 메인 하단 슬롯을 우선 사용하도록 변경**

`apps/web/src/features/voice/components/VoiceControlBar.tsx:85`. 슬롯 탐색을 메인 슬롯 우선으로:

```tsx
useEffect(() => {
  setSlot(document.getElementById('vc-controls-slot-main') ?? document.getElementById('vc-controls-slot'));
}, [pathname]);
```

> 화상 채널 뷰를 보고 있으면 `vc-controls-slot-main`(그리드 하단)에, 다른 채널을 보고 있으면 기존 `vc-controls-slot`(채팅 입력창 위) 또는 FloatingVoiceBar(Task 7)로. 우선순위로 자연 전환.

- [ ] **Step 4: VoicePanel(우측 패널) 렌더 제거 — LiveKit 호스트만 남기기**

`apps/web/src/components/layout/AppShell.tsx:1246-1259`의 `<VoicePanel .../>`를 제거하고, 대신 **보이지 않는 영구 호스트**로 교체(연결 유지 + portal 소스):

```tsx
{/* LiveKit 연결 영구 호스트 — 화면엔 안 보이고 그리드/컨트롤은 portal로 배치. 채널 전환에도 연결 유지(디스코드형). */}
{voice.connection && (
  <div className="hidden">
    <VoiceRoom
      key={voice.connection.roomName}
      token={voice.connection.token}
      serverUrl={voice.connection.livekitUrl}
      onLeave={voice.leave}
      showRecording={isLectureModerator(currentClassRole) || session?.user?.role === 'ADMIN'}
      classId={selectedClassId ?? undefined}
    />
  </div>
)}
```

import 교체: `VoicePanel` → `VoiceRoom`(`@/features/voice/components/VoiceRoom`). `isVoicePanelExpanded`/`onToggleExpand` 관련 상태가 더는 안 쓰이면 제거(orphan 정리).

> **주의:** `VoiceRoom`의 `<LiveKitRoom className="flex h-full flex-col">`은 부모가 `hidden`이라 레이아웃 영향 없음. `RoomAudioRenderer`·모니터·화면공유 portal은 정상 동작(부모 hidden이어도 오디오/portal은 작동). 단 `#vc-share-slot`(화면공유)도 portal이라 영향 없음.

- [ ] **Step 5: dev에서 시각 검증**

`pnpm --filter @campfire/web dev`. 화상 채널 선택 → 프리조인(Task 6 후) 또는 접속 시 **메인에 카메라 그리드, 우측에 채팅 360px**, 하단 컨트롤바가 그리드 아래에 표시되는지. 채팅 접기 토글 동작.

- [ ] **Step 6: 타입체크 + 린트 + 커밋**

```bash
pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint
git add apps/web/src/features/voice/components/VoiceChannelView.tsx apps/web/src/components/layout/AppShell.tsx apps/web/src/features/voice/components/VoiceControlBar.tsx
git commit -m "feat(voice): 화상 채널 뷰 — 카메라 그리드 메인 + 채팅 우측 360px

LiveKit은 영구 호스트로 분리(연결 유지), 그리드/컨트롤은 portal 배치.

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

### Task 6: VoicePrejoinPanel 신규 — 미접속 시 메인에 프리조인

**Files:**
- Create: `apps/web/src/features/voice/components/VoicePrejoinPanel.tsx`

- [ ] **Step 1: VoicePrejoinPanel 생성 (LecturePrejoin 재사용)**

`apps/web/src/features/voice/components/VoicePrejoinPanel.tsx`:

```tsx
'use client';

import { LecturePrejoin } from '@/features/video/components/LecturePrejoin';

interface VoicePrejoinPanelProps {
  channelId: string;
  channelName: string;
  isConnecting: boolean;
  error: string | null;
  onJoin: () => void;
}

/**
 * 화상 채널 입장 전 프리조인. 강의 프리조인(LecturePrejoin)을 카피만 바꿔 재사용.
 * mode는 기본 'join'(AI 체크박스 없음). 입장 시 useVoiceChannel.join 호출.
 */
export function VoicePrejoinPanel({ channelName, isConnecting, error, onJoin }: VoicePrejoinPanelProps) {
  return (
    <div className="h-full bg-[#1e1f22]">
      <LecturePrejoin
        isConnecting={isConnecting}
        error={error}
        mode="join"
        prompt={`🔊 ${channelName} 화상 채널에 입장합니다.`}
        joinLabel="입장"
        onJoin={() => onJoin()}
      />
    </div>
  );
}
```

- [ ] **Step 2: AppShell에서 import + 사용**

Task 5 Step 2의 `<VoicePrejoinPanel .../>`가 이 컴포넌트를 가리키도록 import 추가:

```tsx
import { VoicePrejoinPanel } from '@/features/voice/components/VoicePrejoinPanel';
```

- [ ] **Step 3: dev 검증 — 입장 플로우 end-to-end**

화상 채널 클릭 → 메인에 프리조인(카메라 미리보기·마이크 레벨·기기선택·`입장`) 표시 → `입장` 클릭 → `voice.join` → 그리드로 전환. 채팅은 우측 유지.

- [ ] **Step 4: 타입체크 + 린트 + 커밋**

```bash
pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint
git add apps/web/src/features/voice/components/VoicePrejoinPanel.tsx apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(voice): 화상 채널 입장 프리조인(LecturePrejoin 재사용)

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Phase 4 — 디스코드형 플로팅 컨트롤 + 모바일

### Task 7: FloatingVoiceBar 신규 — 접속 중 다른 채널 볼 때 영구 표시

**Files:**
- Create: `apps/web/src/features/voice/components/FloatingVoiceBar.tsx`
- Modify: `apps/web/src/components/layout/AppShell.tsx` (렌더 분기 추가)
- Modify: `apps/web/src/features/voice/hooks/useVoiceChannel.ts` (마이크 토글 노출 — 필요 시)

- [ ] **Step 1: FloatingVoiceBar 컴포넌트 생성**

`apps/web/src/features/voice/components/FloatingVoiceBar.tsx`:

```tsx
'use client';

import { PhoneOff } from 'lucide-react';

interface FloatingVoiceBarProps {
  channelName: string;
  onLeave: () => void;
  /** 화상 채널 뷰로 복귀(채널 선택). */
  onReturn: () => void;
}

/**
 * 접속 중 다른 채널을 볼 때 화면 하단 모서리에 뜨는 영구 인디케이터.
 * "내가 어디에 라이브인지" 경계를 유지(디스코드형).
 */
export function FloatingVoiceBar({ channelName, onLeave, onReturn }: FloatingVoiceBarProps) {
  return (
    <div className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full border border-[#202225] bg-[#232428] px-3 py-2 shadow-xl pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:pb-2">
      <button
        type="button"
        onClick={onReturn}
        className="flex items-center gap-1.5 text-xs font-medium text-green-400 hover:text-green-300"
        title="화상 채널로 이동"
      >
        <span className="h-2 w-2 animate-pulse rounded-full bg-green-500" />
        🔊 {channelName}
      </button>
      <button
        type="button"
        onClick={onLeave}
        className="rounded-full bg-red-600 p-1.5 text-white hover:bg-red-500"
        aria-label="퇴장"
        title="퇴장"
      >
        <PhoneOff size={14} />
      </button>
    </div>
  );
}
```

- [ ] **Step 2: AppShell에서 조건부 렌더**

`apps/web/src/components/layout/AppShell.tsx`. import 추가 후, 접속 중이면서 **현재 보고 있는 채널이 접속 채널이 아닐 때만** 렌더. 보이스룸 영구 호스트 근처(`:1246` 부근)에 추가:

```tsx
{voice.connection && voice.activeChannelId && selectedChannel?.id !== voice.activeChannelId && (
  <FloatingVoiceBar
    channelName={voice.connection.channelName}
    onLeave={voice.leave}
    onReturn={() => router.push(`/c/${selectedClassId}/chat/${voice.activeChannelId}`)}
  />
)}
```

> 화상 채널 뷰를 보고 있을 땐(`selectedChannel.id === activeChannelId`) 그리드가 메인에 있으므로 플로팅 바 숨김. 자연 전환.

- [ ] **Step 3: dev 검증**

화상 채널 접속 → 다른 텍스트 채널 클릭 → 그 채널 채팅 전체폭 + 하단 우측 플로팅 바(`🔊 채널명 · [퇴장]`). 플로팅 바 클릭 시 화상 채널 뷰 복귀. 퇴장 동작.

- [ ] **Step 4: 타입체크 + 린트 + 커밋**

```bash
pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint
git add apps/web/src/features/voice/components/FloatingVoiceBar.tsx apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(voice): 접속 중 다른 채널 볼 때 디스코드형 플로팅 바

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

### Task 8: 모바일 — 채팅 메인 + 카메라 바텀시트

**Files:**
- Create: `apps/web/src/features/voice/components/VoiceMobileSheet.tsx`
- Modify: `apps/web/src/components/layout/AppShell.tsx`
- 참조: `apps/web/src/features/video/components/ParticipantsPanel.tsx:104-105` (fixed 드로어 패턴)

목표: 모바일(md 미만)에서 화상 채널을 봐도 채팅이 메인. 접속 시 하단 플로팅 바(FloatingVoiceBar는 모바일에서도 동작) + "카메라 보기"로 바텀시트를 열어 그리드를 본다.

- [ ] **Step 1: VoiceMobileSheet 생성 (그리드 슬롯을 바텀시트로 제공)**

`apps/web/src/features/voice/components/VoiceMobileSheet.tsx`:

```tsx
'use client';

import { useState } from 'react';
import { ChevronUp, X } from 'lucide-react';

/**
 * 모바일 전용(md 미만): 접속 중 카메라 그리드를 바텀시트로 연다.
 * 시트가 열리면 #vc-grid-slot-mobile을 제공 → VoiceRoom의 그리드 portal이 여기에 그려진다.
 * (VoiceParticipants의 슬롯 탐색이 vc-grid-slot 우선이므로, 모바일 시트는 동일 id를 쓰되
 *  데스크톱 뷰가 없을 때만 마운트되도록 호출측에서 보장한다 — 아래 Step 2 참조.)
 */
export function VoiceMobileSheet() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-20 right-4 z-40 flex items-center gap-1.5 rounded-full bg-[#232428] border border-[#202225] px-3 py-2 text-xs text-zinc-200 shadow-xl md:hidden"
      >
        <ChevronUp size={14} /> 카메라 보기
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-[80] bg-black/50 md:hidden" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="fixed inset-x-0 bottom-0 z-[81] h-[70vh] rounded-t-2xl border-t border-[#202225] bg-[#1e1f22] pb-[env(safe-area-inset-bottom)] md:hidden">
            <div className="flex h-10 items-center justify-between px-4">
              <span className="text-xs text-zinc-400">카메라</span>
              <button type="button" onClick={() => setOpen(false)} aria-label="닫기"><X size={18} className="text-zinc-400" /></button>
            </div>
            <div id="vc-grid-slot" className="h-[calc(70vh-2.5rem)]" />
          </div>
        </>
      )}
    </>
  );
}
```

- [ ] **Step 2: AppShell에서 모바일/데스크톱 슬롯 충돌 방지**

`#vc-grid-slot` id는 한 화면에 **하나만** 존재해야 한다(portal 타깃 유일성). VoiceChannelView의 메인은 `hidden md:flex`라 모바일에선 그 안의 `#vc-grid-slot`이 DOM에 있지만 보이지 않는다 → 모바일 시트의 슬롯과 id 충돌.

해결: VoiceChannelView 메인의 그리드 슬롯 컨테이너에 데스크톱 전용 id를 쓰지 말고, **슬롯 자체를 `hidden md:block`이 아니라 조건부 마운트**로 바꾼다. 가장 단순한 방법:
- 데스크톱 메인 슬롯 컨테이너(Task 5 Step 2의 `#vc-grid-slot`)를 그대로 두되, `VoiceMobileSheet`는 **시트가 열렸을 때만** 슬롯을 마운트하고, 그 동안 데스크톱 슬롯은 모바일에서 보이지 않으므로 `usePathname` 재탐색이 시트 슬롯을 잡도록 `getElementById`가 **마지막 매칭이 아니라 보이는 것**을 선택하게 한다.

더 견고한 방법(권장): id 충돌을 피하기 위해 **모바일은 별도 id `vc-grid-slot-m`**을 쓰고, `VoiceParticipants`의 슬롯 탐색을 `vc-grid-slot ?? vc-grid-slot-m` 우선순위로 바꾼다. 단 데스크톱 슬롯이 모바일에서 DOM에 존재(hidden)하면 항상 그게 잡히므로, **VoiceChannelView 메인을 모바일에서 아예 마운트하지 않도록** `md:flex`가 아니라 조건부 렌더로 변경:

`VoiceChannelView.tsx`의 메인 컨테이너를 `useMediaQuery`(또는 Tailwind 대신 JS 분기)로 md↑에서만 렌더. 프로젝트에 미디어쿼리 훅이 없으면 `window.matchMedia('(min-width: 768px)')`를 `useState`+`useEffect`로 감싼 작은 훅을 `apps/web/src/lib/use-media-query.ts`로 추가:

```ts
'use client';
import { useEffect, useState } from 'react';

export function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const on = () => setIsDesktop(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return isDesktop;
}
```

VoiceChannelView에서 `const isDesktop = useIsDesktop();` 후 메인(그리드 슬롯 포함)은 `isDesktop && (...)`로만 렌더. 모바일에선 채팅만 전체폭 + `VoiceMobileSheet`가 슬롯 제공. 이렇게 하면 `#vc-grid-slot`이 항상 한 곳에만 존재.

- [ ] **Step 3: AppShell에서 VoiceMobileSheet 렌더(접속 중 + 모바일)**

접속 중이면 `VoiceMobileSheet`를 렌더(컴포넌트 내부가 `md:hidden`이라 데스크톱에선 자동 숨김). FloatingVoiceBar와 함께:

```tsx
{voice.connection && voice.activeChannelId && <VoiceMobileSheet />}
```

> VoiceMobileSheet는 화상 채널을 보고 있든 아니든 접속 중이면 모바일에 떠 있어도 무방(채팅이 항상 메인이므로). 단순화를 위해 접속 중 항상 렌더.

- [ ] **Step 4: dev 모바일 뷰포트 검증**

chrome-devtools 모바일 에뮬레이션 또는 브라우저 반응형 모드(<768px). 화상 채널 접속 → 채팅이 메인 전체폭 → "카메라 보기" 시트로 그리드 표시 → 플로팅 바로 퇴장. 데스크톱(>768px)에서 회귀 없는지 동시 확인.

- [ ] **Step 5: 타입체크 + 린트 + 커밋**

```bash
pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint
git add apps/web/src/features/voice/components/VoiceMobileSheet.tsx apps/web/src/features/voice/components/VoiceChannelView.tsx apps/web/src/lib/use-media-query.ts apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(voice): 모바일 화상 채널 — 채팅 메인 + 카메라 바텀시트

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Phase 5 — 통합 검증

### Task 9: end-to-end 회귀 검증 + Playwright 스모크

**Files:**
- Create: `apps/web/e2e/voice-channel-redesign.spec.ts` (프로젝트 Playwright 구조에 맞춰 경로 조정)

- [ ] **Step 1: 전체 검증 명령 실행**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint && pnpm --filter @campfire/web test`
Expected: 모두 통과.

- [ ] **Step 2: Playwright 스모크(있으면) 또는 수동 체크리스트 수행**

수동 체크리스트(dev, 시드 계정 2개로):
- [ ] 화상 채널 클릭 → 자동 접속 안 됨, 프리조인 표시
- [ ] `입장` → 메인 카메라 그리드 + 우측 채팅 360px + 하단 컨트롤바
- [ ] 채팅 접기 토글 동작
- [ ] 다른 사용자가 입장하면 그리드 다열로 반응형 배치
- [ ] 다른 텍스트 채널 클릭 → 채팅 전체폭 + 플로팅 바, 연결 유지(오디오 지속)
- [ ] 플로팅 바 클릭 → 화상 채널 뷰 복귀
- [ ] 퇴장(컨트롤바/플로팅바/사이드바 PhoneOff) 모두 동작
- [ ] 사이드바 참여자 목록에 프로필 아바타 표시(이미지 있는 계정), 없으면 이니셜
- [ ] 모바일 뷰포트: 채팅 메인 + 카메라 바텀시트 + 플로팅 바
- [ ] **강의(Lecture) 회귀 없음**: 강의 프리조인/입장/그리드 정상

- [ ] **Step 3: 최종 커밋(테스트 추가분)**

```bash
git add apps/web/e2e/voice-channel-redesign.spec.ts
git commit -m "test(voice): 화상 채널 재구성 스모크 테스트

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## 리스크 / 주의

- **Portal 타깃 유일성**: `#vc-grid-slot`은 화면에 동시에 하나만 존재해야 한다(Task 8 Step 2에서 데스크톱/모바일 분기로 보장). 둘 이상이면 `getElementById`가 첫 노드만 잡아 다른 곳이 빈다.
- **LiveKit 영구 호스트가 `hidden`**: 오디오·portal·모니터는 정상 작동하지만, 일부 LiveKit 비디오 자동재생이 `display:none`에서 멈출 수 있으니 그리드 타일은 portal 슬롯(보이는 곳)에서 렌더됨을 확인. 타일이 `hidden` 호스트 안에서 렌더되지 않도록 그리드는 반드시 슬롯 portal로만.
- **ChatPanel 중복**: VOICE 분기와 텍스트 분기의 ChatPanel prop 중복은 `renderChatPanel(channel)` 지역 함수 추출로 DRY 유지 권장.
- **`#vc-controls-slot` 우선순위**: 메인 슬롯(`vc-controls-slot-main`)과 기존 슬롯(`vc-controls-slot`)이 동시에 DOM에 있으면 메인 우선. 화상 채널 뷰가 아닐 땐 메인 슬롯이 없어 기존 슬롯/플로팅으로 폴백.
- **orphan 정리**: `VoicePanel` 미사용 시 import·`isVoicePanelExpanded` 상태 제거. `VoicePanel.tsx` 파일 자체는 다른 참조 없으면 삭제 가능(grep로 확인 후).
