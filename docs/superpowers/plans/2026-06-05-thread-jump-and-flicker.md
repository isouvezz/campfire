# 스레드 목록 원본 점프 + 채널전환 플리커 수정 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 우측 사이드바 '스레드' 목록 클릭 시 메인 채널의 원본(부모) 메시지로 스크롤+하이라이트하며 답글 패널도 함께 열고, 채널 전환 시 스레드 목록의 깜빡임을 제거한다.

**Architecture:** 기존 `targetMessageId`(스크롤+하이라이트+미로드 fetch-around) 인프라를 재사용한다. ChatPanel에 로컬 스크롤 타깃과 nonce를 두어 스레드 클릭을 이 경로에 연결하고, 같은 부모 재클릭도 nonce로 재스크롤한다. 플리커는 `ThreadListPanel`을 `key={channelId}`로 remount + 초기 로딩 상태로 stale 프레임/빈상태 깜빡임을 없앤다.

**Tech Stack:** Next.js 14 App Router, React, TypeScript strict, Vitest + Testing Library(jsdom).

작업 디렉토리: `apps/web` (worktree `fix-crossclass-inbox-nav`, 브랜치 `fix/crossclass-inbox-nav`).

---

## File Structure

- `apps/web/src/features/chat/components/_lib.ts` — 스크롤 dedup 키 순수 헬퍼 추가(`scrollDedupeKey`).
- `apps/web/src/features/chat/components/_lib.test.ts` — 헬퍼 단위 테스트.
- `apps/web/src/features/chat/components/MessageList.tsx` — `scrollNonce` prop 수용, 스크롤 dedup을 (id, nonce) 복합 키로 변경.
- `apps/web/src/features/chat/components/ChatPanel.tsx` — 로컬 스크롤 타깃·nonce 상태, `effectiveTarget` 일원화, 스레드 클릭 핸들러, prop/채널 변경 시 클리어, `ThreadListPanel`에 `key`.
- `apps/web/src/features/chat/components/ThreadListPanel.tsx` — 초기 `isLoading=true`(빈상태 깜빡임 방지).
- `apps/web/src/features/chat/components/__tests__/ThreadListPanel.test.tsx` — 빈상태 깜빡임 방지 + remount 동작 테스트.

---

## Task 1: 스크롤 dedup 키 순수 헬퍼

같은 부모 메시지 재클릭 시에도 재스크롤되도록, 스크롤 트리거를 `(targetMessageId, nonce)` 복합 키로 식별한다. 먼저 키 생성 로직을 순수 함수로 추출해 TDD한다.

**Files:**
- Modify: `apps/web/src/features/chat/components/_lib.ts`
- Test: `apps/web/src/features/chat/components/_lib.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

`_lib.test.ts` 파일 맨 끝(마지막 `});` 다음 줄)에 추가:

```ts
describe('scrollDedupeKey', () => {
  it('같은 id·nonce면 같은 키', () => {
    expect(scrollDedupeKey('m1', 0)).toBe(scrollDedupeKey('m1', 0));
  });

  it('nonce가 다르면 키가 달라짐(같은 메시지 재스크롤 허용)', () => {
    expect(scrollDedupeKey('m1', 1)).not.toBe(scrollDedupeKey('m1', 0));
  });

  it('id가 다르면 키가 달라짐', () => {
    expect(scrollDedupeKey('m1', 0)).not.toBe(scrollDedupeKey('m2', 0));
  });
});
```

그리고 `_lib.test.ts` 상단의 import 블록(`from './_lib'`)에 `scrollDedupeKey`를 추가한다. (예: `buildSearchQueryParams,` 줄 옆에 `scrollDedupeKey,` 추가)

- [ ] **Step 2: 테스트가 실패하는지 확인**

Run: `cd apps/web && pnpm exec vitest run src/features/chat/components/_lib.test.ts -t scrollDedupeKey`
Expected: FAIL — `scrollDedupeKey is not a function` / 또는 import 에러.

- [ ] **Step 3: 헬퍼 구현**

`_lib.ts`의 `buildSearchQueryParams` 함수 정의 바로 위(또는 파일 내 적절한 export 위치)에 추가:

```ts
/**
 * 메시지 스크롤 dedup 키 — 같은 메시지라도 nonce를 바꾸면 재스크롤을 허용한다.
 * (MessageList가 sorted 재계산 시 반복 스크롤하지 않도록 키 동일 시 스킵하는 데 사용)
 */
export function scrollDedupeKey(targetMessageId: string, scrollNonce: number): string {
  return `${targetMessageId}#${scrollNonce}`;
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `cd apps/web && pnpm exec vitest run src/features/chat/components/_lib.test.ts -t scrollDedupeKey`
Expected: PASS (3 passed)

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/chat/components/_lib.ts apps/web/src/features/chat/components/_lib.test.ts
git commit -m "feat(web): 스크롤 dedup 키 헬퍼 추가(재클릭 재스크롤용)"
```

---

## Task 2: MessageList — scrollNonce 수용 + 복합 키 dedup

`MessageList`의 스크롤 effect가 `(targetMessageId, scrollNonce)` 복합 키로 동작하게 한다. 같은 id라도 nonce가 바뀌면 재스크롤하고, `sorted` 변동 시 반복 스크롤하지 않는 기존 의도는 유지한다.

**Files:**
- Modify: `apps/web/src/features/chat/components/MessageList.tsx`

> 참고: MessageList는 의존성이 많은 대형 컴포넌트라 스크롤 동작(`scrollIntoView`)은 jsdom 단위테스트가 취약하다. dedup 로직은 Task 1 헬퍼로 단위 검증하고, 실제 스크롤은 Task 5(수동/Playwright)에서 검증한다. 본 Task는 타입체크로 회귀를 막는다.

- [ ] **Step 1: import에 헬퍼 추가**

`MessageList.tsx` 상단의 `from './_lib'` import에 `scrollDedupeKey`를 추가한다. (이미 `formatRelativeTime` 등 `_lib`에서 import 중이면 그 목록에 추가; 없으면 새 import 라인 추가: `import { scrollDedupeKey } from './_lib';`)

확인: `grep -n "from './_lib'" apps/web/src/features/chat/components/MessageList.tsx`

- [ ] **Step 2: props 타입에 scrollNonce 추가**

`MessageList.tsx:78` 부근 `targetMessageId?: string | null;` 바로 다음 줄에 추가:

```ts
  scrollNonce?: number;
```

- [ ] **Step 3: 함수 시그니처 구조분해에 scrollNonce 추가**

`MessageList.tsx:702`의 구조분해에서 `targetMessageId,` 다음에 `scrollNonce = 0,`를 추가한다. 즉:

```ts
export function MessageList({ messages, isLoading, currentUserId, currentUserName, currentUserRole, channelId, classId, onEdit, onDelete, onOpenThread, onSendDM, onMention, onUserMentionClick, onGroupMentionClick, onChannelMentionClick, getUserStatus, onLoadMore, hasMore, onReply, targetMessageId, scrollNonce = 0, onRetry, onDismissFailed, canPin = false }: MessageListProps) {
```

- [ ] **Step 4: 스크롤 effect를 복합 키 기반으로 변경**

`MessageList.tsx:864-889`의 스크롤 effect를 아래로 교체한다(현재 dedup은 `scrolledForTargetRef.current === targetMessageId`).

기존:
```ts
    if (scrolledForTargetRef.current === targetMessageId) return;
```
변경:
```ts
    const scrollKey = scrollDedupeKey(targetMessageId, scrollNonce);
    if (scrolledForTargetRef.current === scrollKey) return;
```

기존:
```ts
    scrolledForTargetRef.current = targetMessageId;
```
변경:
```ts
    scrolledForTargetRef.current = scrollKey;
```

그리고 effect 의존성 배열에 `scrollNonce`를 추가한다:
```ts
  }, [targetMessageId, scrollNonce, isLoading, sorted, toast]);
```

(주: `exists` 판정·`document.getElementById(\`msg-${targetMessageId}\`)`·`setHighlightId(targetMessageId)` 등 나머지 로직은 그대로 둔다. `scrolledForTargetRef`의 타입은 `string | null` 그대로 유효하다.)

- [ ] **Step 5: 타입체크**

Run: `cd apps/web && pnpm typecheck`
Expected: 에러 없음 (exit 0)

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/features/chat/components/MessageList.tsx
git commit -m "feat(web): MessageList scrollNonce로 같은 메시지 재스크롤 지원"
```

---

## Task 3: ChatPanel — 스레드 클릭을 원본 점프에 연결

ChatPanel에 로컬 스크롤 타깃과 nonce를 두고, 스레드 목록 클릭 시 메인 채널 스크롤(+미로드 fetch)과 답글 패널을 동시에 트리거한다. 네비게이션(멘션/검색)으로 prop `targetMessageId`가 들어오거나 채널이 바뀌면 로컬 타깃을 클리어한다.

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx`

> 참고: ChatPanel은 대형 컨테이너라 단위테스트 대신 타입체크 + Task 5 수동/Playwright로 검증한다.

- [ ] **Step 1: 로컬 스크롤 상태 추가**

`ChatPanel.tsx:111`의 `const [threadByIdTarget, ...] = useState<{ parentId: string } | null>(null);` 다음 줄에 추가:

```ts
  const [localScrollTarget, setLocalScrollTarget] = useState<string | null>(null);
  const [scrollNonce, setScrollNonce] = useState(0);
```

- [ ] **Step 2: effectiveTarget 계산 + useMessages에 적용**

`ChatPanel.tsx:108`의 `} = useMessages(channelId, socket, currentUser, targetMessageId);`를 다음으로 변경한다. 먼저 `useMessages` 호출 위에서 `effectiveTarget`를 만들 수 없으므로(구조분해가 먼저 옴), `useMessages` 인자를 인라인으로 둔다:

```ts
  } = useMessages(channelId, socket, currentUser, localScrollTarget ?? targetMessageId);
```

> 주의: `localScrollTarget`/`setLocalScrollTarget`는 Step 1에서 `useMessages` 구조분해보다 아래에 선언되어 있다. JS `const`는 호이스팅되지 않으므로 **Step 1의 두 `useState` 선언을 `useMessages(...)` 호출보다 위로** 옮긴다. 구체적으로: `ChatPanel.tsx`에서 `useMessages(...)` 구조분해 블록(약 99~108행) 바로 위에 두 줄을 둔다.

수정 후 형태(예시):
```ts
  const [localScrollTarget, setLocalScrollTarget] = useState<string | null>(null);
  const [scrollNonce, setScrollNonce] = useState(0);
  const {
    messages,
    // ...기존 구조분해 그대로...
    dismissFailedMessage,
  } = useMessages(channelId, socket, currentUser, localScrollTarget ?? targetMessageId);
```

그리고 Step 1에서 `threadByIdTarget` 아래에 넣었던 중복 선언이 있다면 제거한다(선언은 한 곳에서만).

- [ ] **Step 3: MessageList에 effectiveTarget + scrollNonce 전달**

`ChatPanel.tsx:680`의 `targetMessageId={targetMessageId}`를 다음으로 변경:

```ts
          targetMessageId={localScrollTarget ?? targetMessageId}
          scrollNonce={scrollNonce}
```

- [ ] **Step 4: 스레드 목록 클릭 핸들러 변경**

`ChatPanel.tsx:811`의
```ts
          onOpenThread={(parentId) => openThreadById(parentId, undefined, true)}
```
를 다음으로 변경:

```ts
          onOpenThread={(parentId) => {
            setLocalScrollTarget(parentId);
            setScrollNonce((n) => n + 1);
            openThreadById(parentId, undefined, true);
          }}
```

- [ ] **Step 5: prop targetMessageId 변경 시 로컬 타깃 클리어**

`ChatPanel.tsx`의 채널 리셋 useEffect(`}, [channelId]);` 블록, 약 196~203행) 바로 아래에 새 effect를 추가한다:

```ts
  // 멘션/검색 등 외부 네비게이션으로 prop targetMessageId가 갱신되면 로컬 스크롤 타깃을 비워
  // prop이 우선되도록 한다(stale 로컬 타깃이 외부 점프를 가리지 않게).
  useEffect(() => {
    setLocalScrollTarget(null);
  }, [targetMessageId]);
```

- [ ] **Step 6: 채널 전환 시 로컬 타깃 클리어**

`ChatPanel.tsx:196-203`의 채널 리셋 effect 본문에 `setLocalScrollTarget(null);` 한 줄을 추가한다(기존 `setReplyTo(null);` 다음 줄):

```ts
    setReplyTo(null);
    setLocalScrollTarget(null);
    lastConsumedThreadKey.current = null;
```

- [ ] **Step 7: 타입체크**

Run: `cd apps/web && pnpm typecheck`
Expected: 에러 없음 (exit 0)

- [ ] **Step 8: 커밋**

```bash
git add apps/web/src/features/chat/components/ChatPanel.tsx
git commit -m "feat(web): 스레드 목록 클릭 시 원본 메시지로 점프(+답글 패널)"
```

---

## Task 4: 채널 전환 스레드 목록 플리커 제거

`ThreadListPanel`을 채널별로 remount하여 옛 채널 목록의 stale 프레임을 없애고, 초기 로딩 상태로 빈상태("아직 스레드가 없습니다") 깜빡임을 방지한다.

**Files:**
- Modify: `apps/web/src/features/chat/components/ThreadListPanel.tsx`
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx`
- Test: `apps/web/src/features/chat/components/__tests__/ThreadListPanel.test.tsx`

- [ ] **Step 1: 실패 테스트 작성 — 초기 로딩 동안 빈상태 미표시**

`__tests__/ThreadListPanel.test.tsx`의 `describe('ThreadListPanel', ...)` 안에 추가:

```ts
  it('열린 직후 fetch 진행 중에는 빈상태 문구를 보이지 않는다(깜빡임 방지)', () => {
    // 영원히 pending인 fetch — 초기 렌더 상태를 관찰
    global.fetch = vi.fn(() => new Promise(() => {})) as unknown as typeof fetch;
    render(
      <ThreadListPanel
        channelId="ch-1"
        isOpen
        onClose={() => {}}
        unreadParentIds={new Set()}
        onOpenThread={() => {}}
      />
    );
    expect(screen.queryByText('아직 스레드가 없습니다')).toBeNull();
  });

  it('채널이 바뀌어 remount되면 새 채널의 스레드만 보인다(stale 미표시)', async () => {
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: true, json: async () => ({ data: { threads: [ITEM1] } }),
    }).mockResolvedValueOnce({
      ok: true, json: async () => ({ data: { threads: [ITEM2] } }),
    }) as unknown as typeof fetch;

    const { rerender } = render(
      <ThreadListPanel key="ch-1" channelId="ch-1" isOpen onClose={() => {}} unreadParentIds={new Set()} onOpenThread={() => {}} />
    );
    await waitFor(() => screen.getByText('첫 번째 원글'));

    // key 변경 → remount (채널 전환 모사)
    rerender(
      <ThreadListPanel key="ch-2" channelId="ch-2" isOpen onClose={() => {}} unreadParentIds={new Set()} onOpenThread={() => {}} />
    );
    await waitFor(() => screen.getByText('두 번째 원글'));
    expect(screen.queryByText('첫 번째 원글')).toBeNull();
  });
```

- [ ] **Step 2: 테스트가 실패하는지 확인**

Run: `cd apps/web && pnpm exec vitest run src/features/chat/components/__tests__/ThreadListPanel.test.tsx -t 깜빡임`
Expected: FAIL — 초기 `isLoading=false`라 첫 렌더에서 빈상태 문구가 보여 `queryByText('아직 스레드가 없습니다')`가 non-null.

- [ ] **Step 3: ThreadListPanel 초기 isLoading=true**

`ThreadListPanel.tsx:24`의
```ts
  const [isLoading, setIsLoading] = useState(false);
```
를
```ts
  const [isLoading, setIsLoading] = useState(true);
```
로 변경.

- [ ] **Step 4: 테스트 통과 확인**

Run: `cd apps/web && pnpm exec vitest run src/features/chat/components/__tests__/ThreadListPanel.test.tsx`
Expected: PASS (기존 테스트 포함 전부 통과)

- [ ] **Step 5: ChatPanel에서 key로 채널별 remount**

`ChatPanel.tsx:806`의 `<ThreadListPanel` 여는 태그에 `key={channelId}`를 추가:

```tsx
        <ThreadListPanel
          key={channelId}
          channelId={channelId}
```

- [ ] **Step 6: 타입체크 + 해당 테스트 재실행**

Run: `cd apps/web && pnpm typecheck && pnpm exec vitest run src/features/chat/components/__tests__/ThreadListPanel.test.tsx`
Expected: typecheck exit 0, 테스트 전부 PASS

- [ ] **Step 7: 커밋**

```bash
git add apps/web/src/features/chat/components/ThreadListPanel.tsx apps/web/src/features/chat/components/ChatPanel.tsx apps/web/src/features/chat/components/__tests__/ThreadListPanel.test.tsx
git commit -m "fix(web): 채널 전환 시 스레드 목록 플리커 제거(remount+초기 로딩)"
```

---

## Task 5: 전체 검증 + 수동/런타임 확인

**Files:** 없음 (검증만)

- [ ] **Step 1: 전체 verify**

Run: `pnpm verify`
Expected: lint(0 errors) + typecheck(exit 0) + test 통과. (DB 통합테스트 7파일은 worktree `DATABASE_URL` 부재로 setup 실패 — 본 변경과 무관, 기존과 동일.)

- [ ] **Step 2: 수동/Playwright 런타임 확인 (chrome-devtools + 시드/운영 테스트계정)**

다음 시나리오를 확인:
1. 스레드 목록 항목 클릭 → 메인 채널이 원본 메시지로 스크롤 + 하이라이트(약 2초) + 우측 답글 패널 오픈.
2. 같은 스레드 다시 클릭 → 다시 스크롤+하이라이트(재클릭 재스크롤).
3. 화면에 없던(오래된) 원본의 스레드 클릭 → 주변 컨텍스트 fetch 후 스크롤.
4. 스레드 목록을 연 채 다른 채널로 전환 → 옛 목록이 한 프레임도 보이지 않고 새 채널 목록으로 전환(플리커 없음).
5. 회귀: 멘션/검색 결과 클릭 jump-to-message가 기존대로 동작.

- [ ] **Step 3: (필요 시) WORKLOG 갱신 후 커밋**

```bash
git add -A && git commit -m "docs: 스레드 점프/플리커 작업 검증 기록" --allow-empty
```

---

## Self-Review 결과

- **Spec 커버리지**: 기능1(원본 점프=Task 3, 미로드 fetch=effectiveTarget→useMessages, 답글 패널=openThreadById, 재클릭=Task1/2 nonce) / 기능2(플리커=Task 4 key+isLoading) 모두 태스크로 매핑됨.
- **Placeholder**: 없음(모든 코드 블록 실제 코드).
- **타입 일관성**: `scrollDedupeKey(targetMessageId, scrollNonce)` 시그니처가 Task1 정의·Task2 사용에서 일치. `scrollNonce` prop은 Task2(MessageList) 정의·Task3(ChatPanel) 사용 일치. `localScrollTarget`/`setLocalScrollTarget`/`setScrollNonce` 명칭 일관.
- **주의(실행자용)**: Task3 Step2에서 `localScrollTarget` 선언이 `useMessages` 호출보다 위에 있어야 함(JS const 비호이스팅) — Step에 명시함.
