# 화상채널 화면공유를 카메라 그리드 내부 포커스로 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 화상(VOICE) 채널에서 화면 공유 시, 공유 화면이 메인 상단을 55% 밴드로 차지해 카메라/채팅을 찌그러뜨리던 것을 없애고, **카메라 그리드 영역(`#vc-grid-slot`) 안에서 강의 포커스 뷰처럼 "공유=큰 타일 + 참가자 카메라=썸네일 스트립"** 으로 렌더링한다. 채팅(우측 360px)은 영향받지 않는다.

**Architecture:** 현재 공유 스테이지는 `ScreenShareStage`가 AppShell의 `#vc-share-slot`(메인 상단 55%)로 portal하고, `voice-screenshare-changed` 이벤트로 AppShell이 메인을 상하 분할한다. 이를 제거하고, 카메라 그리드를 그리는 `VoiceParticipants`가 공유 트랙 유무를 직접 판단해 `#vc-grid-slot` 내부에 "그리드" 또는 "포커스(큰 공유 타일 + 카메라 썸네일 스트립)"를 분기 렌더한다. 강의 `FocusedAside` 레이아웃 패턴(`flex-col sm:flex-row`, 데스크톱 우측 180px 세로 / 모바일 하단 가로 스트립)을 복제한다. 모바일은 그리드 시트가 같은 `#vc-grid-slot`을 제공하므로 자동 적용된다.

**Tech Stack:** Next.js 14 App Router, React, TypeScript strict, Tailwind, LiveKit (`@livekit/components-react`), Vitest(jsdom). 신규 의존성 없음.

**조사 메모(현재 코드 기준, worktree `feat/voice-share-in-grid`):**
- `AppShell.tsx`: `screenShareActive` state(L211-213), `voice-screenshare-changed` 리스너(L226-239), `#vc-share-slot`(L1330-1332, 활성 시 `h-[55%]`), `#vc-grid-slot`(L1375).
- `VoiceRoom.tsx`: `VoiceParticipants`(L41-81, `#vc-grid-slot`에 grid portal), 공유 state `viewingSid`/`selectShare`/`closeShare`/`userClosedRef`(L100-103), 트리에 `ScreenShareSelector`(L130, **portal 없어 안 보이는 dead UI**) + `ScreenShareStage`(L133, `#vc-share-slot` portal).
- `ScreenShareStage.tsx`: `pickFocusedScreenShare`(from `_lib`)·`toggleScreenShareFullscreen`(파일 내 정의)·큰 타일(`VideoTrack object-contain` + 발표자 라벨 + fullscreen/close 버튼) + 다중공유 썸네일 스트립. `voice-screenshare-changed` emit(분할 신호).
- 강의 참조: `VideoRoom.tsx` `FocusParticipants`(L693-775), `FocusedAside.tsx`(L77-92, 썸네일 스트립 레이아웃).

---

## File Structure

| 파일 | 변경 | 책임 |
|---|---|---|
| `apps/web/src/features/voice/components/_lib.ts` | 수정 | `toggleScreenShareFullscreen` 이전(ScreenShareStage→여기), `pickFocusedScreenShare` 그대로 |
| `apps/web/src/features/voice/components/_lib.test.ts` | 수정 | `pickFocusedScreenShare` 단위 테스트 보강 |
| `apps/web/src/features/voice/components/VoiceFocusLayout.tsx` | 생성 | 그리드 내부 포커스 레이아웃 — 큰 공유 타일 + 참가자 카메라 썸네일 스트립 |
| `apps/web/src/features/voice/components/VoiceRoom.tsx` | 수정 | `VoiceParticipants`가 공유 유무로 grid/focus 분기 + 공유 state 흡수. `ScreenShareSelector`·`ScreenShareStage` 제거 |
| `apps/web/src/features/voice/components/ScreenShareStage.tsx` | 삭제 | 로직이 VoiceFocusLayout/_lib로 이동, dead Selector 제거 |
| `apps/web/src/components/layout/AppShell.tsx` | 수정 | `#vc-share-slot`·`screenShareActive`·`voice-screenshare-changed` 분할 제거 |

작업 디렉토리: `/Users/simu/Documents/GitHub/campfire/.claude/worktrees/voice-share`. 모든 명령은 거기서 실행. (의존성 설치 필요 시 `pnpm install --prefer-offline` 후 `pnpm db:generate`.)

---

## Task 1: 공유 선택/전체화면 헬퍼를 `_lib`로 이전 + 테스트

**Files:**
- Modify: `apps/web/src/features/voice/components/_lib.ts`
- Modify: `apps/web/src/features/voice/components/_lib.test.ts`

- [ ] **Step 1: `_lib.ts` 현재 내용 확인**

Run: `sed -n '1,80p' apps/web/src/features/voice/components/_lib.ts`
Expected: `pickFocusedScreenShare`가 이미 정의되어 있음. (없으면 ScreenShareStage.tsx에서 import 경로 확인.)

- [ ] **Step 2: `toggleScreenShareFullscreen`를 `_lib.ts`에 추가**

`apps/web/src/features/voice/components/_lib.ts` 끝에 추가(ScreenShareStage.tsx의 동일 함수 이전):

```ts
/** 화면공유 더블클릭 시 video(없으면 컨테이너)를 브라우저 fullscreen으로. */
export async function toggleScreenShareFullscreen(container: HTMLElement | null): Promise<void> {
  if (!container) return;
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    const target = container.querySelector('video') ?? container;
    if (target.requestFullscreen) await target.requestFullscreen();
  } catch (err) {
    console.warn('[fullscreen] toggle failed', err);
  }
}
```

- [ ] **Step 3: `pickFocusedScreenShare` 테스트 보강**

`apps/web/src/features/voice/components/_lib.test.ts`에 `pickFocusedScreenShare` 테스트가 없으면 추가(있으면 이 Step 건너뜀). 먼저 `_lib.test.ts`와 `_lib.ts`의 `pickFocusedScreenShare` 시그니처 확인:

Run: `grep -n "pickFocusedScreenShare" apps/web/src/features/voice/components/_lib.ts apps/web/src/features/voice/components/_lib.test.ts`

시그니처가 `pickFocusedScreenShare(sids: string[], currentViewing: string | null): string | null`이면 다음 테스트를 `_lib.test.ts`에 추가:

```ts
import { pickFocusedScreenShare } from './_lib';

describe('pickFocusedScreenShare', () => {
  it('보던 공유가 아직 있으면 그대로 유지', () => {
    expect(pickFocusedScreenShare(['a', 'b'], 'b')).toBe('b');
  });
  it('보던 게 없으면 최신(마지막) 공유 선택', () => {
    expect(pickFocusedScreenShare(['a', 'b'], null)).toBe('b');
  });
  it('공유가 하나도 없으면 null', () => {
    expect(pickFocusedScreenShare([], 'a')).toBeNull();
  });
});
```

> 실제 시그니처/동작이 다르면(예: 항상 마지막 반환) 위 기대값을 실제 구현에 맞춘다. 목적은 "헬퍼가 의도대로 동작함"을 회귀로 고정하는 것.

- [ ] **Step 4: 테스트 실행**

Run: `pnpm --filter @campfire/web test voice/components/_lib`
Expected: PASS (기존 + 신규 케이스).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/voice/components/_lib.ts apps/web/src/features/voice/components/_lib.test.ts
git commit -m "refactor(voice): 화면공유 fullscreen 헬퍼를 _lib로 이전 + pickFocusedScreenShare 테스트"
```

---

## Task 2: `VoiceFocusLayout` — 그리드 내부 포커스 레이아웃 컴포넌트

**Files:**
- Create: `apps/web/src/features/voice/components/VoiceFocusLayout.tsx`

강의 `FocusedAside`의 레이아웃 패턴(`flex flex-col sm:flex-row`, 데스크톱 우측 180px 세로 / 모바일 하단 가로 스트립)을 복제하되, 강의 hook 의존성 없이 음성용으로 단순화한다. 큰 타일은 ScreenShareStage에서 쓰던 `VideoTrack object-contain` + 라벨 + fullscreen/close를 재사용한다. 카메라 썸네일은 기존 `VoiceTile`을 재사용한다.

- [ ] **Step 1: 컴포넌트 생성**

Create `apps/web/src/features/voice/components/VoiceFocusLayout.tsx`:

```tsx
'use client';

import { useRef } from 'react';
import { VideoTrack, type TrackReference } from '@livekit/components-react';
import { Maximize2, X } from 'lucide-react';
import type { Participant } from 'livekit-client';
import { VoiceTile } from './VoiceTile';
import { toggleScreenShareFullscreen } from './_lib';

interface VoiceFocusLayoutProps {
  /** 크게 표시할 공유 트랙 */
  focusedShare: TrackReference;
  /** 다른 공유 트랙들(2개 이상일 때 전환용 썸네일) */
  otherShares: TrackReference[];
  /** 카메라 썸네일로 표시할 참가자들(전원) */
  participants: Participant[];
  /** 다른 공유 선택 */
  onSelectShare: (sid: string) => void;
  /** 포커스 닫기(그리드로 복귀) */
  onClose: () => void;
}

/**
 * 화상 채널 화면공유 포커스 레이아웃 — #vc-grid-slot 내부에서 렌더.
 * 강의 FocusParticipants 패턴: 큰 공유 타일(좌/위) + 참가자 카메라 썸네일 스트립(우 180px / 모바일 하단 가로).
 */
export function VoiceFocusLayout({
  focusedShare,
  otherShares,
  participants,
  onSelectShare,
  onClose,
}: VoiceFocusLayoutProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const presenterName = focusedShare.participant.name || focusedShare.participant.identity;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-2 sm:flex-row">
      {/* 큰 공유 타일 */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
        <div
          ref={stageRef}
          className="group/stage relative min-h-0 flex-1 cursor-pointer overflow-hidden rounded-lg bg-[#1a1b1e]"
          onDoubleClick={() => void toggleScreenShareFullscreen(stageRef.current)}
          title="더블클릭하여 전체화면 (ESC로 해제)"
        >
          <VideoTrack trackRef={focusedShare} className="!h-full !w-full object-contain" />
          <div className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-black/55 px-2 py-1 text-xs text-white">
            {presenterName}님의 화면
          </div>
          <div className="absolute right-2 top-2 flex gap-1.5">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); void toggleScreenShareFullscreen(stageRef.current); }}
              className="rounded-md bg-black/50 p-1.5 text-white opacity-0 transition-opacity hover:bg-black/70 group-hover/stage:opacity-100"
              title="전체화면"
              aria-label="전체화면"
            >
              <Maximize2 size={16} />
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onClose(); }}
              className="rounded-md bg-black/50 p-1.5 text-white opacity-0 transition-opacity hover:bg-black/70 group-hover/stage:opacity-100"
              title="공유 화면 닫기"
              aria-label="공유 화면 닫기"
            >
              <X size={16} />
            </button>
          </div>
        </div>
        {/* 공유 2개 이상이면 공유 전환 썸네일(큰 타일 아래 가로) */}
        {otherShares.length > 0 && (
          <div className="flex shrink-0 gap-2 overflow-x-auto">
            {[focusedShare, ...otherShares].map((tr) => {
              const sid = tr.publication?.trackSid ?? tr.participant.identity;
              const isFocused = sid === (focusedShare.publication?.trackSid ?? focusedShare.participant.identity);
              return (
                <button
                  key={sid}
                  type="button"
                  onClick={() => onSelectShare(sid)}
                  className={`relative aspect-video h-14 shrink-0 overflow-hidden rounded-md ${isFocused ? 'ring-2 ring-green-500' : 'opacity-70 hover:opacity-100'}`}
                  title={tr.participant.name || tr.participant.identity}
                >
                  <VideoTrack trackRef={tr} className="!h-full !w-full object-cover" />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 참가자 카메라 썸네일 스트립 — 데스크톱 우측 180px 세로 / 모바일 하단 가로 */}
      <aside className="w-full min-w-0 shrink-0 overflow-hidden sm:w-[180px] sm:overflow-y-auto">
        <div className="flex flex-row gap-2 overflow-x-auto p-0.5 sm:flex-col sm:overflow-x-visible">
          {participants.map((p) => (
            <div key={p.identity} className="h-20 w-28 shrink-0 sm:h-auto sm:w-auto">
              <VoiceTile participant={p} />
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}
```

> `VoiceTile`의 실제 props가 `{ participant }`인지 Task 진행 중 확인(현재 VoiceRoom L70 `<VoiceTile participant={p} />`). 다르면 맞춘다. `TrackReference` 타입은 `@livekit/components-react`에서 import.

- [ ] **Step 2: 타입체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0. (에러 시 `VoiceTile` props·`TrackReference` import 정정.)

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/features/voice/components/VoiceFocusLayout.tsx
git commit -m "feat(voice): 화면공유 그리드내 포커스 레이아웃 컴포넌트(큰 타일+카메라 스트립)"
```

---

## Task 3: `VoiceParticipants`가 grid/focus 분기 + 공유 state 흡수

**Files:**
- Modify: `apps/web/src/features/voice/components/VoiceRoom.tsx`

`ScreenShareSelector`(dead)·`ScreenShareStage`(상단 분할)를 제거하고, `VoiceParticipants`가 공유 트랙을 직접 감지해 `#vc-grid-slot` 내부에 grid 또는 `VoiceFocusLayout`을 분기 렌더한다. 공유 보기 state(`viewingSid`/`closeShare`/`userClosedRef`)를 `VoiceParticipants` 내부로 옮긴다.

- [ ] **Step 1: import 추가/정리**

`VoiceRoom.tsx` 상단 import에 추가:
```ts
import { Track } from 'livekit-client';
import { useTracks, type TrackReference } from '@livekit/components-react';
import { VoiceFocusLayout } from './VoiceFocusLayout';
import { pickFocusedScreenShare } from './_lib';
```
(`useParticipants`, `createPortal`, `usePathname`, `useState`, `useEffect`, `useRef`, `useCallback`는 이미 있을 것 — 없으면 추가. `ScreenShareSelector`/`ScreenShareStage` import는 Step 4에서 제거.)

- [ ] **Step 2: `VoiceParticipants` 교체**

현재 `function VoiceParticipants() { ... }`(L41-81) 전체를 다음으로 교체:

```tsx
function VoiceParticipants() {
  const participants = useParticipants();
  const pathname = usePathname();
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  // 화면공유 트랙 — 포커스 분기 판단.
  const shareTracks = useTracks(
    [{ source: Track.Source.ScreenShare, withPlaceholder: false }],
    { onlySubscribed: true },
  ) as TrackReference[];
  const sids = shareTracks.map((t) => t.publication?.trackSid ?? t.participant.identity);
  const sidKey = sids.join(',');

  // 개인별 공유 보기 상태(닫으면 그리드로 복귀, 새 공유 시 자동 표시).
  const [viewingSid, setViewingSid] = useState<string | null>(null);
  const userClosedRef = useRef(false);
  const selectShare = useCallback((sid: string) => { userClosedRef.current = false; setViewingSid(sid); }, []);
  const closeShare = useCallback(() => { userClosedRef.current = true; setViewingSid(null); }, []);

  const viewing = viewingSid && sids.includes(viewingSid) ? viewingSid : null;

  // 자동 선택/정리: 공유 없으면 닫힘 리셋. 안 보고 있고 안 닫았으면 최신 자동 표시.
  useEffect(() => {
    if (sids.length === 0) { userClosedRef.current = false; return; }
    if (viewing) return;
    if (userClosedRef.current) return;
    const next = pickFocusedScreenShare(sids, viewingSid);
    if (next) setViewingSid(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sidKey, viewing, viewingSid]);

  // 슬롯 재탐색(라우트/시트 변화).
  useEffect(() => {
    const find = () => setSlot(document.getElementById('vc-grid-slot'));
    find();
    const t = setTimeout(find, 0);
    window.addEventListener('vc-grid-slot-changed', find);
    return () => {
      clearTimeout(t);
      window.removeEventListener('vc-grid-slot-changed', find);
    };
  }, [pathname]);

  if (!slot) return null;

  const focusedShare = viewing
    ? shareTracks.find((t) => (t.publication?.trackSid ?? t.participant.identity) === viewing) ?? null
    : null;

  // 포커스 모드: 공유를 보고 있으면 큰 타일 + 카메라 썸네일 스트립.
  if (focusedShare) {
    const otherShares = shareTracks.filter((t) => t !== focusedShare);
    return createPortal(
      <VoiceFocusLayout
        focusedShare={focusedShare}
        otherShares={otherShares}
        participants={participants}
        onSelectShare={selectShare}
        onClose={closeShare}
      />,
      slot,
    );
  }

  // 그리드 모드(기존).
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

> 주의: `VoiceTile`은 이미 이 파일에서 import 중. `useCallback`·`useRef` import 없으면 추가.

- [ ] **Step 3: `VoiceRoom`에서 공유 state·dead 컴포넌트 제거**

`export function VoiceRoom(...)` 본문에서:
- `viewingSid`/`userClosedRef`/`selectShare`/`closeShare` 선언(L100-103)을 **삭제**(이제 VoiceParticipants 내부에 있음).
- LiveKitRoom 자식에서 `<ScreenShareSelector ... />`(L130)와 `<ScreenShareStage ... />`(L133) 두 줄을 **삭제**.
- `<VoiceParticipants />`는 인자 없이 그대로 유지.

- [ ] **Step 4: ScreenShareStage import 제거**

`VoiceRoom.tsx` 상단의 `import { ScreenShareSelector, ScreenShareStage } from './ScreenShareStage';`(또는 유사) 줄을 **삭제**.

- [ ] **Step 5: 타입체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0. (`ScreenShareStage.tsx`가 아직 존재하므로 미사용 export 경고는 Task 5에서 삭제. import만 끊겼는지 확인.)

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/features/voice/components/VoiceRoom.tsx
git commit -m "feat(voice): VoiceParticipants가 공유 시 그리드 내부 포커스로 분기 렌더"
```

---

## Task 4: AppShell의 상단 분할(`#vc-share-slot`) 제거

**Files:**
- Modify: `apps/web/src/components/layout/AppShell.tsx`

- [ ] **Step 1: `screenShareActive` state 제거**

L211-213의 다음을 삭제:
```ts
  // 음성채널 화면공유 활성 여부 — VoiceRoom의 ScreenShareStage가 voice-screenshare-changed로 통지.
  // true면 메인을 상단(공유)/하단(채팅)으로 분할.
  const [screenShareActive, setScreenShareActive] = useState(false);
```

- [ ] **Step 2: `voice-screenshare-changed` 리스너 effect 제거**

L226-239 부근의 `voice-screenshare-changed` 관련 `useEffect`(주석 "음성채널 화면공유 분할 on/off" 포함, `onShareChanged`/`setScreenShareActive` 사용) 블록 전체를 삭제한다.

Run(삭제 전 정확한 범위 확인): `grep -n "screenShareActive\|voice-screenshare-changed\|setScreenShareActive" apps/web/src/components/layout/AppShell.tsx`
→ 매칭된 라인이 모두 제거되도록 한다.

- [ ] **Step 3: `#vc-share-slot` div 제거**

L1330-1332의 다음을 삭제:
```tsx
          {voice.connection && (
            <div id="vc-share-slot" className={screenShareActive ? 'shrink-0 h-[55%] border-b border-border-strong' : 'hidden'} />
          )}
```

- [ ] **Step 4: 잔여 참조 확인**

Run: `grep -n "screenShareActive\|vc-share-slot\|voice-screenshare-changed" apps/web/src/components/layout/AppShell.tsx`
Expected: 출력 없음(전부 제거됨).

- [ ] **Step 5: 타입체크 + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/components/layout/AppShell.tsx`
Expected: exit 0, 신규 에러 없음(미사용 import/var 없도록).

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/layout/AppShell.tsx
git commit -m "refactor(web): 화상 화면공유 상단 분할(vc-share-slot) 제거 — 포커스는 그리드 내부로"
```

---

## Task 5: `ScreenShareStage.tsx` 삭제 + 잔여 정리

**Files:**
- Delete: `apps/web/src/features/voice/components/ScreenShareStage.tsx`

- [ ] **Step 1: 다른 참조 없는지 확인**

Run: `grep -rn "ScreenShareStage\|ScreenShareSelector" apps/web/src --include=*.ts --include=*.tsx | grep -v "ScreenShareStage.tsx"`
Expected: 출력 없음(VoiceRoom에서 이미 제거됨). 남아 있으면 그 참조를 먼저 제거.

- [ ] **Step 2: 파일 삭제**

```bash
git rm apps/web/src/features/voice/components/ScreenShareStage.tsx
```

- [ ] **Step 3: 전체 타입체크 + lint**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0.

Run: `pnpm --filter @campfire/web lint 2>&1 | grep -A2 "voice/components\|AppShell" | head`
Expected: 신규 에러 없음(미사용 import 정리됨).

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "chore(voice): 미사용 ScreenShareStage 삭제(로직 VoiceFocusLayout/_lib로 이전)"
```

---

## Task 6: 전체 검증 + 운영 시각 검증 + PR

**Files:** 없음(검증).

- [ ] **Step 1: 전체 verify**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test voice && pnpm --filter @campfire/web build`
Expected: typecheck exit 0, voice 테스트 통과, build 성공. (DB 의존 통합테스트는 DATABASE_URL 없으면 실패 — 무관, voice 단위/빌드로 판정.)

- [ ] **Step 2: 변경 범위 점검**

Run: `git diff origin/main --stat`
Expected: 변경 파일 — `_lib.ts`, `_lib.test.ts`, `VoiceFocusLayout.tsx`(신규), `VoiceRoom.tsx`, `ScreenShareStage.tsx`(삭제), `AppShell.tsx`, 플랜 문서. 금지 영역(Socket room/event, Prisma migration, LiveKit token, .env, deploy.sh) 미수정.

- [ ] **Step 3: 운영 시각 검증(배포 후, chrome-devtools)**

배포 후 화상 채널 "강의실"에서 화면 공유를 켜고 확인:
1. 공유 화면이 **카메라 그리드 영역 안에서 큰 타일**로 뜨고, 참가자 카메라가 **우측(데스크톱)/하단(모바일) 썸네일 스트립**으로 표시되는가.
2. **상단 55% 밴드가 더 이상 없고**, 채팅(우 360px)이 찌그러지지 않는가.
3. 공유 닫기(X) → 그리드 복귀. 공유 종료 → 그리드 복귀.
4. 다인원·다중 공유·모바일 시트에서 레이아웃이 깨지지 않는가.

> 실 강의/실사용자 방해 없도록 테스트 계정·저트래픽 채널에서. 카메라 송출 주의.

- [ ] **Step 4: push + PR**

```bash
git push -u origin feat/voice-share-in-grid
gh pr create --base main --title "fix(voice): 화면공유를 카메라 그리드 내부 포커스로(상단 분할 제거)" --body "화면공유 시 메인 상단 55% 밴드로 떠 카메라/채팅을 찌그러뜨리던 것을 제거하고, 카메라 그리드 영역 안에서 강의식 포커스(큰 공유 타일 + 카메라 썸네일 스트립)로 렌더. 채팅 폭 무손실. 모바일은 그리드 시트가 같은 슬롯을 제공해 자동 적용.

🤖 Generated with [Claude Code](https://claude.com/claude-code)"
```

---

## Self-Review 결과

- **Spec 커버리지**: 상단 분할 제거(T4·T5), 그리드 내부 포커스 렌더(T2·T3), 큰 타일+카메라 썸네일 스트립(T2), 채팅 무손실(분할 제거의 결과), 모바일 자동 적용(그리드 시트 공유 — T3가 `#vc-grid-slot` 사용하므로 자동), 다중 공유 전환(T2 otherShares), 닫기/자동선택(T3 viewing 로직) — 모두 태스크 매핑.
- **Placeholder 스캔**: 신규 컴포넌트(T2)·VoiceParticipants(T3)·AppShell 편집(T4)은 완전한 코드. T1 Step3·T2 Step1의 "실제 props/시그니처 확인" 지시는 기존 코드 의존 통합 지점(VoiceTile props, pickFocusedScreenShare 시그니처)이라 명시.
- **타입 일관성**: `VoiceFocusLayout` props(focusedShare/otherShares/participants/onSelectShare/onClose)가 T2 정의와 T3 호출에서 일치. `TrackReference`·`Track.Source.ScreenShare`·`useTracks` 사용 일관. `viewingSid`/`selectShare`/`closeShare`/`userClosedRef`가 VoiceRoom에서 VoiceParticipants로 이동(중복 정의 없음 — T3 Step3에서 VoiceRoom 원본 삭제).
- **주의**: 이 변경은 **시각 레이아웃 refactor**라 단위 테스트로 외관을 보장하기 어렵다 — `pickFocusedScreenShare`만 단위 테스트하고, 레이아웃은 typecheck+build+**운영 시각 검증**(T6 Step3)으로 판정. 정직하게 명시.
