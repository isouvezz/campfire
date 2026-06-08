# 모바일 헤더: 내 알림(@)을 케밥 밖으로 분리 Implementation Plan (TASK-6159)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 모바일 채팅 헤더에서 '내 알림(@)'을 케밥(⋮) 메뉴 밖으로 빼서 케밥 **바로 왼쪽**에 standalone 버튼으로 상시 노출한다. 이렇게 하면 멘션/스레드답글 미확인 빨간 점이 케밥을 열지 않아도 보여, "어디서 온 알림인지 모르겠다"는 문제가 사라진다(알림 소스는 '내 알림' 하나).

**Architecture:** 헤더 액션 컨테이너(`ChatPanel.tsx`)는 [데스크톱 아이콘 행(`hidden md:flex`)] + [모바일 케밥(`md:hidden`)] 구조다. 케밥(`ChatHeaderActionsMenu`)에서 '내 멘션' 행과 트리거 빨간 점을 제거하고, `ChatPanel`의 모바일 헤더에 `@` 버튼을 케밥과 동일한 가시성(`compactActions ? '' : 'md:hidden'`)으로 케밥 왼쪽에 추가한다. 데스크톱은 이미 아이콘 행에 `@`가 있으므로 변경 없음. 스레드는 기존대로 표기 없음.

**Tech Stack:** Next.js 14, React, TypeScript strict, Tailwind, lucide-react, Vitest(jsdom) + Testing Library.

**조사 메모(worktree `feat/mobile-mention-out-of-kebab`, 현재 코드):**
- `ChatPanel.tsx`: 액션 컨테이너 `<div className="flex items-center gap-0.5 md:gap-1 shrink-0">`(≈L660). 데스크톱 아이콘 행 `<div className={`${compactActions ? 'hidden' : 'hidden md:flex'} ...`}>`(≈L662, 내부에 데스크톱 `@` 버튼 ≈L679-690 — `toggleMentionInbox`, `hasUnreadNotifications` 점). 모바일 케밥 `<div className={compactActions ? '' : 'md:hidden'}>`(≈L757) → `<ChatHeaderActionsMenu ... hasUnread={hasUnreadNotifications} onToggleMention={toggleMentionInbox} active={{ mention: ... }} />`.
- `ChatHeaderActionsMenu.tsx`: 트리거 점(`hasUnread && !open`), '내 멘션' MenuRow(`trailing={hasUnread ? dot : undefined}`), props `hasUnread`/`onToggleMention`/`active.mention`.
- `ChatHeaderActionsMenu.test.tsx`: '내 멘션' 텍스트 존재를 단언하는 케이스 있음(수정 필요).

---

## File Structure

| 파일 | 변경 | 책임 |
|---|---|---|
| `apps/web/src/features/chat/components/ChatHeaderActionsMenu.tsx` | 수정 | '내 멘션' 행·트리거 점·관련 props 제거(케밥은 검색·고정·스레드·멤버·알림만) |
| `apps/web/src/features/chat/components/ChatHeaderActionsMenu.test.tsx` | 수정 | '내 멘션' 단언 제거 + 케밥에 없음을 단언 |
| `apps/web/src/features/chat/components/ChatPanel.tsx` | 수정 | 모바일 헤더에 standalone `@` 버튼을 케밥 왼쪽에 추가 + 케밥 호출에서 제거된 props 정리 |

작업 디렉토리: `/Users/simu/Documents/GitHub/campfire/.claude/worktrees/mention-kebab`. (의존성 없으면 `pnpm install --prefer-offline` 후 `pnpm db:generate`.)

---

## Task 1: 케밥에서 '내 멘션' 제거 (ChatHeaderActionsMenu)

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatHeaderActionsMenu.tsx`
- Modify: `apps/web/src/features/chat/components/ChatHeaderActionsMenu.test.tsx`

- [ ] **Step 1: 테스트 먼저 수정(실패 유도)**

`ChatHeaderActionsMenu.test.tsx`에서:
- 기본 props(파일 상단 ≈L13)에 `hasUnread`·`onToggleMention`가 있으면 제거하고, `active`에서 `mention` 제거. (타입 변경에 맞춤.)
- "케밥 클릭 시 모든 액션 + 알림 섹션 표시" 테스트(≈L29)에서 `expect(screen.getByText('내 멘션')).toBeTruthy();`(≈L33) 줄을 **삭제**하고, 대신 다음을 추가:

```ts
    // 내 멘션은 케밥 밖(헤더 standalone 버튼)으로 분리됨 — 케밥엔 없어야 함
    expect(screen.queryByText('내 멘션')).toBeNull();
```

다른 항목(검색/고정/스레드/멤버/알림) 단언은 그대로 둔다.

- [ ] **Step 2: 테스트 실행 — 실패 확인**

Run: `pnpm --filter @campfire/web test ChatHeaderActionsMenu`
Expected: FAIL — 아직 '내 멘션' 행이 렌더되어 `queryByText('내 멘션')`이 non-null (또는 타입 에러).

- [ ] **Step 3: 컴포넌트에서 '내 멘션'·점·props 제거**

`ChatHeaderActionsMenu.tsx`:

(a) `ChatHeaderActionsMenuProps`에서 다음을 제거: `hasUnread?: boolean;`, `onToggleMention: () => void;`. `active`의 타입에서 `mention: boolean`을 제거 → `active: { pin: boolean; thread: boolean; members: boolean };`. JSDoc의 "케밥 트리거와 '내 멘션' 행에 빨간 점" 주석 줄도 제거.

(b) 함수 파라미터 구조분해에서 `hasUnread = false,`와 `onToggleMention,` 제거.

(c) 트리거 버튼의 `aria-label`을 `'채널 메뉴'` 고정으로, 빨간 점 span 제거:

기존:
```tsx
        aria-label={hasUnread ? '채널 메뉴 (새 알림 있음)' : '채널 메뉴'}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <MoreVertical size={20} />
        {hasUnread && !open && (
          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#f04747] ring-2 ring-canvas" aria-hidden />
        )}
      </button>
```
교체:
```tsx
        aria-label="채널 메뉴"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <MoreVertical size={20} />
      </button>
```

(d) '내 멘션' MenuRow 줄을 **삭제**:
```tsx
            <MenuRow icon={<AtSign size={16} />} label="내 멘션" active={active.mention} onClick={() => run(onToggleMention)} trailing={hasUnread ? <span className="h-2 w-2 rounded-full bg-[#f04747]" aria-label="새 알림" /> : undefined} />
```

(e) 미사용이 된 import 정리: `AtSign` 제거(다른 데서 안 쓰면). `MenuRow`의 `trailing` prop은 다른 행에서 안 쓰면 그대로 둬도 무방(미사용 prop이지만 타입상 optional). lint가 미사용 변수만 잡으므로 `trailing`은 타입 정의에 남겨도 됨. **`AtSign` import만 확실히 제거**(미사용 시 lint 에러).

> 트리거 버튼의 `className`에 `relative`가 있는데 점을 지워도 그대로 둔다(다른 영향 없음).

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test ChatHeaderActionsMenu`
Expected: PASS (내 멘션 없음 단언 포함).

- [ ] **Step 5: 타입체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: `ChatPanel.tsx`가 아직 제거된 props(`hasUnread`/`onToggleMention`/`active.mention`)를 넘기고 있어 **타입 에러 발생 예상** — Task 2에서 해결. 이 단계에선 ChatHeaderActionsMenu 자체에 에러 없는지만 확인(있다면 위 수정 정정).

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/features/chat/components/ChatHeaderActionsMenu.tsx apps/web/src/features/chat/components/ChatHeaderActionsMenu.test.tsx
git commit -m "refactor(chat): 케밥에서 '내 멘션' 행·트리거 점 제거(헤더 standalone으로 분리 예정)"
```

---

## Task 2: ChatPanel 모바일 헤더에 standalone `@` 버튼 추가

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx`

- [ ] **Step 1: 케밥 왼쪽에 standalone `@` 버튼 추가**

모바일 케밥을 감싼 `<div className={compactActions ? '' : 'md:hidden'}>`(≈L757, `<ChatHeaderActionsMenu .../>`를 감싸는 div) **바로 앞에** 다음 버튼을 삽입한다(케밥과 같은 가시성이라 모바일/compactActions에서만 보이고 데스크톱은 기존 아이콘 행의 `@` 사용):

```tsx
              {/* 모바일/임베드: 내 알림(@)을 케밥 밖으로 — 점이 상시 보이게 (TASK-6159) */}
              <button
                onClick={toggleMentionInbox}
                className={`${compactActions ? '' : 'md:hidden'} relative rounded-lg p-2.5 transition-colors ${isMentionInboxOpen ? 'text-orange-600 dark:text-orange-400' : 'text-muted-foreground hover:bg-hover hover:text-foreground-strong'}`}
                aria-label={hasUnreadNotifications ? '내 멘션 (새 알림 있음)' : '내 멘션'}
              >
                <AtSign size={16} />
                {hasUnreadNotifications && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#f04747] ring-2 ring-canvas" aria-hidden />
                )}
              </button>
```

> `AtSign`은 `ChatPanel.tsx`에 이미 import되어 있음(데스크톱 `@`에서 사용). `toggleMentionInbox`·`isMentionInboxOpen`·`hasUnreadNotifications`도 이미 스코프에 있음.

- [ ] **Step 2: 케밥 호출에서 제거된 props 정리**

`<ChatHeaderActionsMenu ... />` 호출(≈L751-762)에서 다음 줄을 **삭제**:
- `hasUnread={hasUnreadNotifications}`
- `onToggleMention={toggleMentionInbox}`

그리고 `active` prop에서 `mention: isMentionInboxOpen,`을 제거(나머지 `pin/thread/members`는 유지):
```tsx
                  active={{ pin: isPinPanelOpen, thread: isThreadListOpen, members: isMemberPanelOpen }}
```

- [ ] **Step 3: 타입체크 + lint**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0 (Task 1의 타입 에러 해소됨).

Run: `pnpm --filter @campfire/web exec eslint src/features/chat/components/ChatPanel.tsx src/features/chat/components/ChatHeaderActionsMenu.tsx`
Expected: 신규 에러 없음(미사용 import 없음).

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/features/chat/components/ChatPanel.tsx
git commit -m "feat(chat): 모바일 헤더에 내 알림(@) standalone 버튼 — 케밥 좌측 상시 노출 (TASK-6159)"
```

---

## Task 3: 검증 + 좁은 화면 오버플로우 + 운영 시각 확인

**Files:** 없음(검증).

- [ ] **Step 1: 전체 검증**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test ChatHeaderActionsMenu && pnpm --filter @campfire/web build`
Expected: typecheck 0, 테스트 통과, build 성공.

- [ ] **Step 2: 변경 범위 점검**

Run: `git diff origin/main --stat`
Expected: `ChatHeaderActionsMenu.tsx`, `ChatHeaderActionsMenu.test.tsx`, `ChatPanel.tsx`(+ 플랜 문서)만. 금지 영역 미수정.

- [ ] **Step 3: 좁은 화면 오버플로우 확인(배포 후, chrome-devtools 360px 에뮬)**

모바일(360×640) 에뮬에서 채널 헤더 확인:
1. `@` 버튼이 케밥 **바로 왼쪽**에 보이고, 미확인 알림 시 빨간 점이 `@`에 뜨는가.
2. 채널명이 길어도 헤더가 **가로로 넘치지 않는가**(채널명 말줄임 유지, `@`+케밥 짤림 없음).
3. `@` 탭 → 알림함(멘션 inbox) 열림, 케밥엔 '내 멘션' 항목이 더 이상 없는가.
4. 데스크톱(≥768px)은 기존 아이콘 행 `@`만 보이고 standalone `@`는 숨겨지는가(중복 없음).

> 알림 점 동작은 멘션/스레드답글 수신이 필요 — 실 알림 또는 기존 상태로 확인. 실수업 방해 없게.

- [ ] **Step 4: push + PR**

```bash
git push -u origin feat/mobile-mention-out-of-kebab
gh pr create --base main --title "feat(chat): 모바일 헤더 내 알림(@)을 케밥 밖으로 분리 (TASK-6159)" --body "케밥(⋮) 안에 있던 '내 멘션'을 케밥 좌측 standalone 버튼으로 분리. 미확인 알림 빨간 점이 케밥을 열지 않아도 상시 노출되어 '어디서 온 알림인지 모르겠다' 문제 해소. 데스크톱은 기존 아이콘 행 그대로(중복 없음), 스레드 표기는 기존대로 없음.

TASK-6159

🤖 Generated with [Claude Code](https://claude.com/claude-code)"
```

---

## Self-Review 결과

- **Spec 커버리지**: 내 알림(@)을 케밥 밖 좌측으로(Task 2), 케밥에서 '내 멘션' 제거(Task 1), 스레드 무변경(미터치), 데스크톱 중복 방지(@ standalone은 `md:hidden`/compactActions만 — 데스크톱은 기존 아이콘행), 좁은 화면 오버플로우 검증(Task 3). 모두 매핑.
- **Placeholder 스캔**: 모든 코드 단계에 실제 코드. "≈L###"은 현재 파일 근사 위치(구현자가 grep으로 확정). 없음 처리.
- **타입 일관성**: `ChatHeaderActionsMenuProps`에서 `hasUnread`/`onToggleMention`/`active.mention` 제거(Task1) ↔ ChatPanel 호출에서 동일 props 제거(Task2). `active`는 `{pin,thread,members}`로 일치. standalone `@`는 기존 데스크톱 `@`와 동일 핸들러(`toggleMentionInbox`)·상태(`isMentionInboxOpen`,`hasUnreadNotifications`) 재사용.
- **주의**: 시각/반응형 변경이라 단위 테스트는 케밥의 '내 멘션' 부재만 커버. `@` 위치·오버플로우·데스크톱 중복은 typecheck+build+**운영 시각 검증**(Task3 Step3)으로 판정.
