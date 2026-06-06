# 강의 채팅 리워크 v2 구현 계획

> **For agentic workers:** superpowers:subagent-driven-development로 구현. 강하게 결합된 UI 상태 변경이라 단일 응집 태스크로 구현 후 spec/품질 2단계 리뷰.

**Goal:** 강의 채팅 패널을 참가자 패널과 같은 우측 영역에 360px·헤더+X로 표시하고, 랜딩↔입장 연속성·컨트롤바 토글·입장 시 기본 열림을 구현한다.

**Architecture:** `chatOpen` state를 `VideoPanel`로 승격(데스크톱 기본 열림). `withChat` 래퍼가 모든 분기 동일 구조로 채팅 인스턴스를 안정 위치에 유지(연속성, 닫힘=CSS hidden). 채팅 패널은 `ParticipantsPanel` 패턴 차용. 컨트롤바·랜딩에 토글. 채팅↔참가자 한 번에 하나.

**Tech Stack:** Next.js 14, React, Tailwind, LiveKit components, socket.io-client. 프론트엔드 전용.

상세 설계: `docs/superpowers/specs/2026-06-06-lecture-chat-design.md` 의 "리워크 v2" 절.

---

### Task 1: 강의 채팅 리워크 (응집 단일 태스크)

**Files:**
- Modify: `apps/web/src/features/video/components/LectureChatDock.tsx`
- Modify: `apps/web/src/features/video/components/VideoPanel.tsx`
- Modify: `apps/web/src/features/video/components/VideoRoom.tsx`
- Modify: `apps/web/src/features/video/components/LecturePrejoin.tsx`

- [ ] **Step 1: `LectureChatDock` 재작성**
  - props를 `{ classId, socket, currentClassRole, open, onClose }`로 변경.
  - `MobileBottomSheet`·`useIsDesktop`·플로팅 버튼 import/사용 제거.
  - channelId fetch 유지. channelId 없으면 `return null`.
  - 렌더(ParticipantsPanel 동형):
    - `open`일 때만 모바일 backdrop `<div className="md:hidden fixed inset-0 z-[80] bg-black/50" onClick={onClose} aria-hidden="true" />`.
    - `<aside>` className: `flex flex-col bg-surface-panel border-l border-border-strong h-full fixed inset-y-0 right-0 z-[81] w-[85vw] max-w-sm pt-[env(safe-area-inset-top)] md:pt-0 pb-[env(safe-area-inset-bottom)] md:pb-0 md:relative md:w-[360px] md:shrink-0 md:z-auto md:inset-auto` + (`open ? '' : 'hidden'`).
    - 헤더: `<header className="flex items-center justify-between border-b border-border-strong px-4 py-3">` → `<h3 className="text-sm font-semibold text-foreground-strong">강의 채팅</h3>` + X 버튼 `<button onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-hover hover:text-foreground-strong" aria-label="채팅 닫기"><X size={16} /></button>` (lucide `X` import).
    - 본문: `<div className="flex-1 min-h-0">` 안에 기존 `<ChatPanel embedded ... />`.

- [ ] **Step 2: `VideoPanel` — chatOpen state 승격 + 토글 전달**
  - `useState`/`useEffect` import(react). `const [chatOpen, setChatOpen] = useState(false); useEffect(() => { if (typeof window!=='undefined') setChatOpen(window.matchMedia('(min-width: 768px)').matches); }, []);`
  - `withChat`: `<LectureChatDock ... open={chatOpen} onClose={() => setChatOpen(false)} />` 전달.
  - connected 분기 `<VideoRoom>`에 `chatOpen={chatOpen}` + `onToggleChat={() => setChatOpen(v => !v)}` + `onCloseChat={() => setChatOpen(false)}` 전달.
  - 3개 LecturePrejoin 분기 모두에 `chatOpen={chatOpen}` + `onToggleChat={() => setChatOpen(v => !v)}` 전달.

- [ ] **Step 3: `VideoRoom` — prop 관통 + 기본값 + 상호 배타 + 컨트롤바 버튼**
  - `VideoRoomProps`/`VideoRoom`/`FullRoomBody` 시그니처에 `chatOpen?: boolean; onToggleChat?: () => void; onCloseChat?: () => void` 추가하고 관통.
  - `FullRoomBody`의 `participantsOpen` 초기값을 `false`로, `useEffect` matchMedia 세팅 제거(채팅이 기본 열림).
  - 참가자 토글을 `() => setParticipantsOpen(v => { const n = !v; if (n) onCloseChat?.(); return n; })`로.
  - `VideoControlBar`/`MoreActionsMenu`에 `chatOpen`/`onToggleChat` prop 추가. 컨트롤바 '손 들기' 버튼 옆에 전용 버튼:
    `<button onClick={() => { setParticipantsOpen(false); onToggleChat?.(); }} ...>` — 단, `setParticipantsOpen`은 `VideoControlBar` 스코프에 없으므로 **참가자 닫기는 FullRoomBody에서 onToggleChat을 래핑**해 전달: `onToggleChat={() => { setParticipantsOpen(false); onToggleChatFromPanel(); }}` 형태로 FullRoomBody가 합성.
    버튼 마크업(hand 버튼 패턴): `className` = hand와 동일 토글 스타일, `active`=chatOpen일 때 주황(`bg-orange-600 text-white`)·아니면 `bg-zinc-700/50`. 아이콘 `MessageSquare size={15}`(lucide), `<span className="hidden lg:inline">채팅</span>`, `aria-label={chatOpen ? '채팅 닫기' : '채팅 열기'}`. `onToggleChat` 없으면 미렌더.

- [ ] **Step 4: `LecturePrejoin` — 채팅 토글 버튼**
  - props 추가: `chatOpen?: boolean; onToggleChat?: () => void`.
  - 마지막 '강의 참여' 버튼을 `<div className="flex items-center gap-2">`로 감싸고 옆에:
    `{onToggleChat && <button type="button" onClick={onToggleChat} className="rounded-lg border border-border bg-surface px-4 py-2.5 text-sm font-medium text-foreground-strong hover:bg-hover dark:border-0 dark:bg-hover">{chatOpen ? '채팅 닫기' : '채팅 열기'}</button>}`.

- [ ] **Step 5: 검증**
  - Run: `pnpm --filter @campfire/web typecheck` → 통과.
  - Run: `pnpm --filter @campfire/web lint` → 통과(신규 경고 0).
  - Run: `pnpm --filter @campfire/web test` → 기존 통과 유지.
  - 수동 확인 포인트(코드 레벨): withChat이 모든 분기 동일 구조인지, 닫힘 시 `hidden`으로 폭 0인지, 참가자/채팅 동시 open 불가인지.

- [ ] **Step 6: Commit**
  - `git add -A && git commit` (Conventional Commits, 한글 subject).
