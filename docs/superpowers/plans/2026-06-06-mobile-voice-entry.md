# 모바일 화상 채널 입장 플로우 개편 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 모바일 화상 채널을 채팅 메인 + 화상 옵트인(상단 바 → 바텀시트) 구조로 바꿔, 입장 없이도 채팅 가능하게 하고 '카메라 보기' 겹침을 제거한다.

**Architecture:** 모바일 전용 `VoiceMobileBar`(채널 헤더 아래 상단 바)가 프리조인 시트·카메라 그리드 시트를 소유. `VoiceChannelView`는 모바일에서 `main`(프리조인/그리드)을 더는 렌더하지 않고 채팅을 항상 메인으로 둔다. 데스크톱은 전부 `isDesktop`/`md:hidden` 가드 뒤라 불변.

**Tech Stack:** Next.js 15 App Router, TypeScript strict, Tailwind, lucide-react, vitest.

---

## 사전 정보 (구현자 필독)

- 워크트리: `/Users/simu/Documents/GitHub/campfire/.claude/worktrees/mobile-voice`, 브랜치 `feat/mobile-voice-entry`. 커밋 전 `git branch --show-current` 확인.
- 검증: `pnpm --filter @campfire/web typecheck` / `lint` / `test`. (Prisma 미생성 시 `pnpm prisma generate` 1회.)
- 금지: `any`, `@ts-ignore`, `localStorage`/`sessionStorage` 직접 접근. commitlint: subject 한글 시작(대문자 라틴 금지). 커밋 끝에:
  ```
  Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>
  ```
- 프론트엔드 전용, 마이그레이션 없음.

### 핵심 좌표
- `VoiceMobileSheet.tsx`: 현재 플로팅 '카메라 보기' 트리거 + 그리드 시트(삭제 대상). a11y/백버튼/스크롤락 패턴의 원본.
- `VoiceChannelView.tsx`: `showMainMobile = !isDesktop && !connected`(라인 28), main 마운트(라인 40), chat hidden 분기(라인 58), 슬롯 재취득 effect(라인 32-35).
- `VoicePrejoinPanel.tsx`: `LecturePrejoin` 래퍼. `h-full bg-[#1e1f22]`.
- `ChatPanel.tsx`: props interface(라인 34~), 시그니처(라인 72~101), 모바일 헤더 div(라인 490~625, 닫힘 라인 625).
- `AppShell.tsx`: `renderChatPanel`(라인 1051), `compactActions` 전달(라인 1100), VoiceChannelView 렌더(라인 1250~1268), 프리조인 햄버거 예외(라인 1168), `VoiceMobileSheet` import(라인 33)·렌더(라인 1321).

---

## Task 1: MobileBottomSheet (재사용 바텀시트)

`VoiceMobileSheet`의 a11y/백버튼/스크롤락 로직을 범용 바텀시트로 추출. 프리조인·그리드 두 시트가 공유.

**Files:**
- Create: `apps/web/src/features/voice/components/MobileBottomSheet.tsx`

- [ ] **Step 1: 컴포넌트 생성**

```tsx
'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { isNativeMobile, pushBackHandler } from '@/lib/mobile-bridge';

interface MobileBottomSheetProps {
  open: boolean;
  onClose: () => void;
  /** aria-label + 헤더 타이틀. */
  title: string;
  /** 시트 높이 Tailwind 클래스. 기본 70vh. */
  heightClass?: string;
  children: ReactNode;
}

/**
 * 모바일 전용 바텀시트(md:hidden). backdrop·role=dialog·Escape·Android 백버튼·바디 스크롤락 포함.
 * 화상 프리조인/카메라 그리드 시트가 공유한다.
 */
export function MobileBottomSheet({ open, onClose, title, heightClass = 'h-[70vh]', children }: MobileBottomSheetProps) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  useEffect(() => {
    if (!open || !isNativeMobile()) return;
    return pushBackHandler(() => { onClose(); return true; });
  }, [open, onClose]);

  if (!open) return null;
  return (
    <>
      <div className="fixed inset-0 z-[80] bg-black/50 md:hidden" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`fixed inset-x-0 bottom-0 z-[81] ${heightClass} rounded-t-2xl border-t border-[#202225] bg-[#1e1f22] pb-[env(safe-area-inset-bottom)] md:hidden`}
      >
        <div className="flex h-10 items-center justify-between px-4">
          <span className="text-xs text-zinc-400">{title}</span>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="닫기" className="-m-2 p-2"><X size={18} className="text-zinc-400" /></button>
        </div>
        <div className="h-[calc(100%-2.5rem)] overflow-y-auto">{children}</div>
      </div>
    </>
  );
}
```

- [ ] **Step 2: 타입체크 + 린트 + 커밋**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
```bash
git add apps/web/src/features/voice/components/MobileBottomSheet.tsx
git commit -m "feat(voice): 재사용 모바일 바텀시트 컴포넌트(MobileBottomSheet)

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 2: VoiceMobileBar (상단 바 + 프리조인/그리드 시트)

**Files:**
- Create: `apps/web/src/features/voice/components/VoiceMobileBar.tsx`

- [ ] **Step 1: 컴포넌트 생성**

```tsx
'use client';

import { useEffect, useState } from 'react';
import { Video, ChevronRight } from 'lucide-react';
import { MobileBottomSheet } from './MobileBottomSheet';
import { VoicePrejoinPanel } from './VoicePrejoinPanel';

interface VoiceMobileBarProps {
  channelName: string;
  /** 이 화상 채널에 접속(joined)했는지. */
  connected: boolean;
  isConnecting: boolean;
  joinError: string | null;
  /** 입장 — useVoiceChannel.join(channelId, classId)를 호출하는 콜백. */
  onJoin: () => void;
}

/**
 * 모바일 전용(md:hidden) 화상 채널 상단 바. 채널 헤더 아래에 위치.
 * - 미접속: '화상 입장' → 프리조인 바텀시트.
 * - 접속(이 채널): '통화 중 · 카메라 보기' → 카메라 그리드 바텀시트(#vc-grid-slot 제공).
 * 데스크톱은 VoiceChannelView 메인이 담당하므로 이 바는 md:hidden.
 */
export function VoiceMobileBar({ channelName, connected, isConnecting, joinError, onJoin }: VoiceMobileBarProps) {
  const [sheet, setSheet] = useState<null | 'prejoin' | 'grid'>(null);

  // 그리드 시트 open/close 시 그리드 portal이 #vc-grid-slot을 재취득하도록 알림.
  useEffect(() => {
    const t = setTimeout(() => window.dispatchEvent(new Event('vc-grid-slot-changed')), 0);
    return () => clearTimeout(t);
  }, [sheet]);

  function handleJoin() { onJoin(); setSheet(null); }

  return (
    <div className="md:hidden">
      <button
        type="button"
        onClick={() => setSheet(connected ? 'grid' : 'prejoin')}
        className={`flex w-full items-center gap-2 border-b border-[#202225] px-4 py-2 text-sm ${connected ? 'bg-green-900/20 text-green-300' : 'bg-[#232428] text-zinc-200'}`}
      >
        {connected ? (
          <><span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-red-500" /> 통화 중 · 카메라 보기</>
        ) : (
          <><Video size={16} className="shrink-0" /> 🔊 {channelName} 화상 입장</>
        )}
        <ChevronRight size={16} className="ml-auto shrink-0 text-zinc-500" />
      </button>

      <MobileBottomSheet open={sheet === 'prejoin'} onClose={() => setSheet(null)} title="화상 입장" heightClass="h-[80vh]">
        <VoicePrejoinPanel channelName={channelName} isConnecting={isConnecting} error={joinError} onJoin={handleJoin} />
      </MobileBottomSheet>

      <MobileBottomSheet open={sheet === 'grid'} onClose={() => setSheet(null)} title="카메라">
        <div id="vc-grid-slot" className="h-full" />
      </MobileBottomSheet>
    </div>
  );
}
```

- [ ] **Step 2: 타입체크 + 린트 + 커밋**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
```bash
git add apps/web/src/features/voice/components/VoiceMobileBar.tsx
git commit -m "feat(voice): 모바일 화상 상단 바(VoiceMobileBar) — 입장/카메라 시트

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 3: ChatPanel headerBanner 슬롯

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx`

- [ ] **Step 1: props 인터페이스에 headerBanner 추가**

`ChatPanelProps` 인터페이스(라인 34~)에 추가:
```tsx
  /** 채널 헤더 바로 아래에 렌더되는 배너(모바일 화상 바 등). 노드 자체가 반응형 가드를 가짐. */
  headerBanner?: React.ReactNode;
```

- [ ] **Step 2: 시그니처 구조분해에 추가**

`export function ChatPanel({ ... }`(라인 72~101)의 구조분해에 `headerBanner,` 추가(예: `compactActions = false,` 다음 줄).

- [ ] **Step 3: 헤더 div 닫힘 직후 렌더**

`ChatPanel.tsx` 라인 625의 채널 헤더 div가 닫히는 `</div>` 바로 다음 줄에 삽입:
```tsx
          {headerBanner}
```
(헤더 div는 라인 490 `<div className="flex items-center gap-2 border-b ... h-12">`에서 열려 라인 625에서 닫힌다. 그 직후, 같은 flex-col 컨테이너 안에 배너를 렌더. `headerBanner`로 들어오는 `VoiceMobileBar`가 `md:hidden`이라 데스크톱 무영향.)

- [ ] **Step 4: 타입체크 + 린트 + 커밋**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
```bash
git add apps/web/src/features/chat/components/ChatPanel.tsx
git commit -m "feat(chat): ChatPanel 헤더 아래 headerBanner 슬롯(화상 모바일 바용)

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 4: VoiceChannelView — 모바일 main 미렌더, 채팅 항상 메인

**Files:**
- Modify: `apps/web/src/features/voice/components/VoiceChannelView.tsx`

- [ ] **Step 1: showMainMobile 제거, main을 데스크톱 전용으로, 채팅 모바일 전체폭**

`VoiceChannelView` 함수 본문을 교체. 현재(라인 24-67)를 아래로:
```tsx
export function VoiceChannelView({ main, chat, connected }: VoiceChannelViewProps) {
  const isDesktop = useIsDesktop();
  const [chatOpen, setChatOpen] = useState(true);

  // 접속/뷰포트 변화 시 그리드·컨트롤 portal이 슬롯을 재취득하도록 알림.
  useEffect(() => {
    const t = setTimeout(() => window.dispatchEvent(new Event('vc-grid-slot-changed')), 0);
    return () => clearTimeout(t);
  }, [connected, isDesktop]);

  return (
    <div className="flex h-full flex-col md:flex-row">
      {/* 카메라 main(프리조인/그리드 슬롯) — 데스크톱 전용. 모바일은 채팅이 메인이고
          화상은 VoiceMobileBar의 바텀시트가 담당하므로 main을 렌더하지 않는다. */}
      {isDesktop && (
        <div className="relative flex min-w-0 flex-1 flex-col">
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
      )}
      {/* 채팅: 데스크톱=우측 360px 고정(접기). 모바일=전체폭 메인(항상 표시). */}
      <div
        className={`flex min-h-0 flex-col ${
          isDesktop
            ? `md:border-l md:border-[#202225] ${chatOpen ? 'md:w-[360px] md:flex-none' : 'md:hidden'} flex-1`
            : 'flex-1'
        }`}
      >
        {chat}
      </div>
    </div>
  );
}
```
(파일 상단 import의 `PanelRightClose, PanelRightOpen`, `useIsDesktop`, `useState`, `useEffect`는 기존에 있음 — 확인. `showMainMobile` 변수와 그 사용처가 모두 사라졌는지 확인.)

- [ ] **Step 2: 타입체크 + 린트**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 0. (이 시점엔 모바일에서 화상 입장 수단이 아직 안 붙음 — Task 5에서 wiring. 중간 상태 정상.)

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/voice/components/VoiceChannelView.tsx
git commit -m "feat(voice): 모바일 화상 채널은 채팅을 항상 메인으로(main은 데스크톱 전용)

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 5: AppShell 배선 + 정리 (기능 완성)

**Files:**
- Modify: `apps/web/src/components/layout/AppShell.tsx`
- Delete: `apps/web/src/features/voice/components/VoiceMobileSheet.tsx`

- [ ] **Step 1: import 교체**

`AppShell.tsx` 라인 33의 `import { VoiceMobileSheet } from '@/features/voice/components/VoiceMobileSheet';`를 제거하고, 대신:
```tsx
import { VoiceMobileBar } from '@/features/voice/components/VoiceMobileBar';
```

- [ ] **Step 2: renderChatPanel에 headerBanner 전달**

`renderChatPanel`(라인 1051~)의 `<ChatPanel ... />`에 prop 추가(`compactActions={channel?.type === 'VOICE'}` 근처):
```tsx
      headerBanner={channel?.type === 'VOICE' ? (
        <VoiceMobileBar
          channelName={selectedChannelName ?? channel.name}
          connected={Boolean(voice.connection && voice.activeChannelId === channel.id)}
          isConnecting={voice.isConnecting}
          joinError={voice.joinError}
          onJoin={() => voice.join(channel.id, channel.classId)}
        />
      ) : undefined}
```
(`channel`은 `ChannelDto | null`. VOICE 분기에서 `channel`은 non-null이므로 `channel.name`/`channel.id`/`channel.classId` 접근 가능 — 단 타입상 `channel?.type === 'VOICE'` 가드 뒤에서도 `channel` 좁혀지지 않으면 `channel!.` 대신 `channel.type === 'VOICE'` 형태로 비교하거나 지역 변수로 좁힐 것. 가장 안전하게: `channel && channel.type === 'VOICE' ? (<VoiceMobileBar channelName={selectedChannelName ?? channel.name} ... onJoin={() => voice.join(channel.id, channel.classId)} />) : undefined`.)

- [ ] **Step 3: 프리조인 햄버거 예외 제거**

`AppShell.tsx` 라인 1168의 모바일 헤더 className에서 다음 절을 삭제(채팅이 항상 메인이라 불필요):
```
 && !(selectedChannel?.type === 'VOICE' && !(voice.connection && voice.activeChannelId === selectedChannel?.id))
```
즉 해당 조건식이 원래의 `... params.channelId === undefined))` 뒤에서 끝나도록 되돌린다.

- [ ] **Step 4: VoiceMobileSheet 렌더 제거**

`AppShell.tsx` 라인 1321의
```tsx
        {voice.connection && voice.activeChannelId && selectedChannel?.id === voice.activeChannelId && <VoiceMobileSheet />}
```
줄을 삭제. (그리드 시트는 이제 VoiceMobileBar가 소유.)

- [ ] **Step 5: VoiceMobileSheet 파일 삭제 + 참조 확인**

```bash
grep -rn "VoiceMobileSheet" apps/web/src   # AppShell 외 참조 없어야(있으면 STOP·보고)
git rm apps/web/src/features/voice/components/VoiceMobileSheet.tsx
```

- [ ] **Step 6: 타입체크 + 린트**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 0 errors. (`channel` 좁힘 타입에러 시 Step 2 주석대로 `channel && channel.type === 'VOICE'`로 조정.)

- [ ] **Step 7: 커밋**

```bash
git add apps/web/src/components/layout/AppShell.tsx apps/web/src/features/voice/components/VoiceMobileSheet.tsx
git commit -m "feat(voice): 모바일 화상 바 배선 + 플로팅 카메라보기/프리조인 햄버거예외 제거

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 6: 통합 검증 + 런타임 QA

- [ ] **Step 1: 전체 정적 검증**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint && pnpm --filter @campfire/web test src/features/voice src/features/chat`
Expected: typecheck/lint 0, 단위테스트 통과.

- [ ] **Step 2: 런타임 QA 체크리스트 (필수)**

로컬 dev(빈 포트 + Playwright 가짜카메라; [[project_voice_channel_ux_redesign]] 메모: 시드 student@likelion.org/password123, 클래스 cls-frontend-7, VOICE 채널 직접 insert) 또는 수동. 모바일 뷰포트(390×844):
- [ ] 화상 채널 열기(미접속) → **채팅 바로 보임 + 상단 '화상 입장' 바**. (프리조인이 전체화면 안 덮음)
- [ ] 상단 바 탭 → **프리조인 바텀시트** 올라옴, 입장 → 시트 닫히고 상단 바가 '통화 중 · 카메라 보기'로 전환, 채팅 유지
- [ ] '통화 중' 바 탭 → **카메라 그리드 바텀시트**, 그리드 표시. 하단 컨트롤바(🎤📷☎) 정상, **'카메라 보기' 떠다니는 버튼 없음(겹침 없음)**
- [ ] 다른 채널로 이동 → 플로팅 콜바(회귀 없음)
- [ ] **데스크톱(>768px)**: 화상 채널 미접속 → 프리조인 main + 우측 채팅 360px(불변), 접속 → 카메라 그리드 main(불변)
- [ ] 회귀: 일반 텍스트 채널/DM 헤더에 배너 없음(불변)

- [ ] **Step 3: (선택) 단위 테스트** — VoiceMobileBar의 connected→sheet 분기 등 가벼운 렌더 테스트 추가 시 커밋.

---

## 리스크 / 주의
- **`#vc-grid-slot` 유일성**: 모바일은 VoiceChannelView main 미렌더(데스크톱만) → 그리드 슬롯은 VoiceMobileBar 그리드 시트에만 존재. 접속 채널의 VoiceMobileBar만 connected=true라 시트 1개. 데스크톱은 main에만. 충돌 없음.
- **Task 4→5 중간 상태**: Task 4 후 모바일에서 화상 입장 수단이 잠시 없음(상단 바 미배선). Task 5에서 완성. 같은 PR/세션 내라 무방.
- **`channel` 타입 좁힘**: renderChatPanel의 `channel: ChannelDto | null`에서 VOICE 분기 시 non-null 좁힘 필요 — `channel && channel.type === 'VOICE'` 형태로.
- **프리조인 시트 높이/키보드**: `h-[80vh]` + `overflow-y-auto`. LecturePrejoin 콘텐츠(영상+기기선택+입장버튼)가 시트 안에서 스크롤되는지 런타임 확인.
- **포커스 복원**: MobileBottomSheet는 닫기 버튼에 초기 포커스만(트리거 복원 생략). 필요 시 후속.
