# 채팅 핀(고정 메시지) 개선 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 핀 기능에 클릭 점프·패널 내 해제·고정 상태 가시화·권한 통제를 더해 슬랙/디스코드 수준의 관리형 고정 메시지로 만든다.

**Architecture:** DB 스키마 변경 없음(`Message.pinnedAt` 기존재). 권한은 shared 순수 함수 `canManagePins`로 판정해 API(403)에서 강제하고 UI는 노출만 제어. 점프는 기존 `onMentionNavigate`/`targetMessageId` 경로를 재활용. 고정 상태 표시는 `MessageDto.pinnedAt`을 API 응답에 노출해 프론트에서 렌더.

**Tech Stack:** TypeScript strict, Next.js App Router API Routes, Prisma, React + Tailwind, vitest + @testing-library/react.

**Spec:** `docs/superpowers/specs/2026-05-23-chat-pin-improvements-design.md`

---

## File Structure

**생성**
- `packages/shared/src/permissions/pin-powers.ts` — 핀 권한 판정 순수 함수
- `packages/shared/src/permissions/pin-powers.test.ts` — 권한 함수 단위 테스트
- `apps/web/src/app/api/v1/messages/[messageId]/pin/__tests__/route.test.ts` — 핀 토글 권한 라우트 테스트
- `apps/web/src/features/chat/components/PinPanel.test.tsx` — 패널 점프/해제 렌더 테스트

**수정**
- `packages/shared/src/contracts/index.ts` — `MessageDto`에 `pinnedAt` 추가
- `packages/shared/src/index.ts` — `canManagePins` export
- `apps/web/src/app/api/v1/messages/[messageId]/pin/route.ts` — 비DM 권한 게이트
- `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` — GET DTO에 `pinnedAt`
- `apps/web/src/app/api/v1/channels/[channelId]/messages/[messageId]/context/route.ts` — DTO에 `pinnedAt`
- `apps/web/src/features/chat/hooks/useMessages.ts` — (타입은 MessageDto 상속, 변경 불요 확인)
- `apps/web/src/features/chat/components/MessageList.tsx` — 📌 배지, 핀 버튼 활성색·권한 게이트·토스트 분기
- `apps/web/src/features/chat/components/PinPanel.tsx` — 점프 콜백, 해제 버튼, 빈 상태 문구
- `apps/web/src/features/chat/components/ChatPanel.tsx` — `canManagePins` 계산·전달, 점프 배선

---

## Task 1: 핀 권한 판정 함수 (shared)

**Files:**
- Create: `packages/shared/src/permissions/pin-powers.ts`
- Create: `packages/shared/src/permissions/pin-powers.test.ts`
- Modify: `packages/shared/src/index.ts:13`

비DM 채널 핀 권한 = 글로벌 ADMIN 또는 management role(INSTRUCTOR/ASSISTANT/MANAGER). 기존 `lounge-powers.ts`와 동일 패턴.

- [ ] **Step 1: 실패하는 테스트 작성**

`packages/shared/src/permissions/pin-powers.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { canManagePins } from './pin-powers';

describe('canManagePins', () => {
  it('글로벌 ADMIN은 허용', () => {
    expect(canManagePins('STUDENT', 'ADMIN')).toBe(true);
  });
  it('INSTRUCTOR/ASSISTANT/MANAGER는 허용', () => {
    expect(canManagePins('INSTRUCTOR')).toBe(true);
    expect(canManagePins('ASSISTANT')).toBe(true);
    expect(canManagePins('MANAGER')).toBe(true);
  });
  it('STUDENT는 거부', () => {
    expect(canManagePins('STUDENT')).toBe(false);
  });
  it('역할 없으면 거부', () => {
    expect(canManagePins(null)).toBe(false);
    expect(canManagePins(undefined)).toBe(false);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/shared test pin-powers`
Expected: FAIL — `canManagePins` is not exported / module not found

- [ ] **Step 3: 구현 작성**

`packages/shared/src/permissions/pin-powers.ts`:
```ts
import { isManagementRole } from '../role-presentation';

/**
 * 비DM 채널의 핀 고정·해제 권한. 글로벌 ADMIN 또는 클래스 management 역할만 허용.
 * DM 채널은 이 함수를 거치지 않고 참가자 여부(isDmParticipant)로 판정한다.
 */
export function canManagePins(role: string | null | undefined, globalRole?: string | null): boolean {
  if (globalRole === 'ADMIN') return true;
  return isManagementRole(role);
}
```

- [ ] **Step 4: export 추가**

`packages/shared/src/index.ts:13` 의 `export { canUseLoungePowerTools } from './permissions/lounge-powers';` 바로 다음 줄에 추가:
```ts
export { canManagePins } from './permissions/pin-powers';
```

- [ ] **Step 5: 테스트 통과 확인**

Run: `pnpm --filter @campfire/shared test pin-powers`
Expected: PASS (4 tests)

- [ ] **Step 6: 커밋**

```bash
git add packages/shared/src/permissions/pin-powers.ts packages/shared/src/permissions/pin-powers.test.ts packages/shared/src/index.ts
git commit -m "feat(shared): 핀 권한 판정 canManagePins 추가"
```

---

## Task 2: MessageDto에 pinnedAt 필드 (shared)

**Files:**
- Modify: `packages/shared/src/contracts/index.ts:55-70`

- [ ] **Step 1: 필드 추가**

`packages/shared/src/contracts/index.ts` 의 `MessageDto` 인터페이스에서 `reactions?: ReactionGroup[];` (line 69) 바로 다음에 추가:
```ts
  /** 고정 시각. null이면 미고정. ISO 문자열. */
  pinnedAt?: string | null;
```

- [ ] **Step 2: 빌드/타입 확인**

Run: `pnpm --filter @campfire/shared build`
Expected: 성공 (타입 전용 변경, 에러 없음)

- [ ] **Step 3: 커밋**

```bash
git add packages/shared/src/contracts/index.ts
git commit -m "feat(shared): MessageDto에 pinnedAt 필드 추가"
```

---

## Task 3: 핀 토글 권한 게이트 (API)

**Files:**
- Modify: `apps/web/src/app/api/v1/messages/[messageId]/pin/route.ts`
- Create: `apps/web/src/app/api/v1/messages/[messageId]/pin/__tests__/route.test.ts`

비DM 채널: 기존 enrollment + `canAccessChannelContent` 통과 후, `canManagePins(enrollment.role, session.user.role)` 가 false면 403. DM: 현행 `isDmParticipant` 유지.

- [ ] **Step 1: 실패하는 테스트 작성**

`apps/web/src/app/api/v1/messages/[messageId]/pin/__tests__/route.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    message: { findUnique: vi.fn(), update: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    channelMember: { findUnique: vi.fn() },
    groupMember: { findMany: vi.fn() },
    channelGroup: { findFirst: vi.fn() },
    channel: { findUnique: vi.fn() },
  },
}));

vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { POST } from '../route';

function ctx() {
  return { params: Promise.resolve({ messageId: 'm-1' }) };
}
function req() {
  return new Request('http://localhost/api/v1/messages/m-1/pin', { method: 'POST' });
}

// 공개(비private) TEXT 채널 메시지 — canAccessChannelContent는 통과시킴
function publicTextMessage(role: string) {
  mockPrisma.message.findUnique.mockResolvedValue({
    id: 'm-1', channelId: 'ch-1', pinnedAt: null,
    channel: { classId: 'c-1', type: 'TEXT', name: 'general', isPrivate: false, allowManagerBypass: false },
  });
  mockPrisma.enrollment.findUnique.mockResolvedValue({ userId: 'u-1', classId: 'c-1', role });
  mockPrisma.message.update.mockResolvedValue({ id: 'm-1', pinnedAt: new Date() });
}

describe('POST /api/v1/messages/:messageId/pin 권한', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'USER' } });
  });

  it('STUDENT는 비DM 채널에서 403', async () => {
    publicTextMessage('STUDENT');
    const res = await POST(req(), ctx());
    expect(res.status).toBe(403);
    expect(mockPrisma.message.update).not.toHaveBeenCalled();
  });

  it('INSTRUCTOR는 200 + 토글', async () => {
    publicTextMessage('INSTRUCTOR');
    const res = await POST(req(), ctx());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.action).toBe('pinned');
  });

  it('글로벌 ADMIN은 STUDENT enrollment여도 200', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'ADMIN' } });
    publicTextMessage('STUDENT');
    const res = await POST(req(), ctx());
    expect(res.status).toBe(200);
  });

  it('DM 참가자는 management 아님에도 200', async () => {
    mockPrisma.message.findUnique.mockResolvedValue({
      id: 'm-1', channelId: 'dm-1', pinnedAt: null,
      channel: { classId: 'c-1', type: 'DM', name: 'dm:u-1:u-2', isPrivate: true, allowManagerBypass: false },
    });
    mockPrisma.message.update.mockResolvedValue({ id: 'm-1', pinnedAt: new Date() });
    const res = await POST(req(), ctx());
    expect(res.status).toBe(200);
  });
});
```

> 참고: `isDmParticipant`는 채널 이름을 `dm:<idA>:<idB>` 형태로 파싱한다. 테스트의 DM name(`dm:u-1:u-2`)에 인증 사용자 `u-1`이 포함되도록 했다. 실제 포맷이 다르면 `apps/web/src/app/api/v1/dm/_lib.ts`를 확인해 name을 맞춘다.

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test pin/__tests__/route`
Expected: FAIL — STUDENT 케이스가 200을 반환(현재 권한 게이트 없음)

- [ ] **Step 3: 권한 게이트 구현**

`apps/web/src/app/api/v1/messages/[messageId]/pin/route.ts` 의 import에 `canManagePins` 추가 — line 5 `import { canAccessChannelContent } from '@/lib/permissions/channel-access';` 다음 줄:
```ts
import { canManagePins } from '@campfire/shared';
```

그리고 비DM 분기(현재 `else { ... }` 블록, line 37-55)에서 `if (!allowed) { ... }` 반환 직후(line 54 닫는 중괄호 다음, 블록 안)에 권한 게이트 추가:
```ts
    if (!canManagePins(enrollment?.role, session.user.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: '핀 고정·해제는 강사·운영진만 가능합니다' } }, { status: 403 });
    }
```
(이 코드는 `else` 블록 안, `enrollment`가 이미 조회된 위치에 둔다. `enrollment`는 같은 블록 line 38에서 선언됨.)

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test pin/__tests__/route`
Expected: PASS (4 tests)

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/app/api/v1/messages/[messageId]/pin/route.ts apps/web/src/app/api/v1/messages/[messageId]/pin/__tests__/route.test.ts
git commit -m "feat(chat): 핀 토글에 강사·운영진 권한 게이트 (DM은 참가자 허용)"
```

---

## Task 4: 메시지 응답에 pinnedAt 노출 (API)

**Files:**
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts:90-104`
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/[messageId]/context/route.ts:111-124`

두 라우트 모두 `include`를 써서 스칼라 `pinnedAt`은 이미 쿼리됨 — DTO 매핑에만 추가하면 된다.

- [ ] **Step 1: 목록 라우트 DTO에 pinnedAt 추가**

`apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` 의 GET `data.map` 반환 객체(line 90-104)에서 `reactions,` (line 103) 다음에 추가:
```ts
      pinnedAt: m.pinnedAt ? m.pinnedAt.toISOString() : null,
```

- [ ] **Step 2: context 라우트 DTO에 pinnedAt 추가**

`apps/web/src/app/api/v1/channels/[channelId]/messages/[messageId]/context/route.ts` 의 `data.map` 반환 객체(line 111-124)에서 `reactions,` (line 123) 다음에 추가:
```ts
      pinnedAt: m.pinnedAt ? m.pinnedAt.toISOString() : null,
```

- [ ] **Step 3: 타입 확인**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 성공 (MessageDto에 pinnedAt 있으므로 타입 일치)

- [ ] **Step 4: useMessages 타입 확인 (변경 불요 검증)**

`apps/web/src/features/chat/hooks/useMessages.ts` 는 `MessageDto`를 직접 사용하므로 별도 타입 추가 불필요. grep으로 확인:

Run: `grep -n "MessageDto" apps/web/src/features/chat/hooks/useMessages.ts`
Expected: import/사용 확인됨 — 추가 변경 없음

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts apps/web/src/app/api/v1/channels/[channelId]/messages/[messageId]/context/route.ts
git commit -m "feat(chat): 메시지 목록·context 응답에 pinnedAt 노출"
```

---

## Task 5: 타임라인 고정 표시 + 토글 명확화 (MessageList)

**Files:**
- Modify: `apps/web/src/features/chat/components/MessageList.tsx`

핀 버튼은 데스크톱 호버 메뉴에만 있음(line 216-225). 권한 없으면 숨김, 고정 상태면 활성색, 토글 응답으로 토스트 분기. 고정 메시지엔 📌 "고정된 메시지" 배지.

- [ ] **Step 1: MessageItem props 타입에 canPin 추가**

`apps/web/src/features/chat/components/MessageList.tsx` 의 MessageItem 타입 정의(line 95 `}: {` 이후)에서 `onEditRequestHandled?: () => void;` (line 114) 다음에 추가:
```ts
  canPin: boolean;
```

- [ ] **Step 2: MessageItem 구조분해에 canPin 추가**

같은 파일 구조분해(line 75-95)에서 `onEditRequestHandled,` (line 94) 다음에 추가:
```ts
  canPin,
```

- [ ] **Step 3: 핀 버튼 — 권한 게이트 + 활성색 + 토스트 분기**

데스크톱 호버 메뉴의 핀 버튼(line 216-225) 전체를 다음으로 교체:
```tsx
            {canPin && (
              <button
                onClick={async () => {
                  const res = await fetch(`/api/v1/messages/${msg.id}/pin`, { method: 'POST' });
                  if (res.ok) {
                    const json = await res.json() as { data: { action: 'pinned' | 'unpinned' } };
                    toast(json.data.action === 'pinned' ? '메시지를 고정했습니다' : '고정을 해제했습니다', 'success');
                  } else {
                    toast('핀을 변경할 수 없습니다', 'error');
                  }
                  window.dispatchEvent(new CustomEvent('pin-toggle-request', { detail: { channelId: msg.channelId } }));
                }}
                className={`rounded-md p-1.5 transition-colors hover:bg-zinc-700 hover:text-white ${msg.pinnedAt ? 'text-orange-400' : 'text-zinc-400'}`}
                title={msg.pinnedAt ? '고정 해제' : '고정'}
              >
                <Pin size={16} />
              </button>
            )}
```

- [ ] **Step 4: 고정 메시지 📌 배지 추가**

콘텐츠 영역 div(line 291 `<div className="min-w-0 flex-1">`)의 여는 태그 바로 다음에 추가:
```tsx
            {msg.pinnedAt && (
              <div className="mb-0.5 flex items-center gap-1 text-[10px] font-medium text-orange-400/80">
                <Pin size={10} className="fill-current" /> 고정된 메시지
              </div>
            )}
```

- [ ] **Step 5: MessageList props에 canPin 추가**

MessageListProps 인터페이스(line 49-)에서 마지막 prop 다음에 추가:
```ts
  canPin?: boolean;
```
그리고 MessageList 함수 시그니처(line 378)의 구조분해 끝(`onDismissFailed` 다음)에 `canPin = false` 추가:
```ts
... onRetry, onDismissFailed, canPin = false }: MessageListProps) {
```

- [ ] **Step 6: MessageItem 호출부에 canPin 전달**

MessageItem 렌더(line 598-618)에서 `onEditRequestHandled={...}` 다음에 추가:
```tsx
              canPin={canPin}
```

- [ ] **Step 7: 타입/린트 확인**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 성공

- [ ] **Step 8: 커밋**

```bash
git add apps/web/src/features/chat/components/MessageList.tsx
git commit -m "feat(chat): 고정 메시지 📌 배지·핀 버튼 활성색·권한 게이트·토스트 분기"
```

---

## Task 6: 핀 패널 점프 + 해제 + 문구 (PinPanel)

**Files:**
- Modify: `apps/web/src/features/chat/components/PinPanel.tsx`
- Create: `apps/web/src/features/chat/components/PinPanel.test.tsx`

항목 클릭 → `onJump(messageId)`. 권한자에겐 해제 버튼. 빈 상태 문구 수정.

- [ ] **Step 1: 실패하는 렌더 테스트 작성**

`apps/web/src/features/chat/components/PinPanel.test.tsx`:
```tsx
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { PinPanel } from './PinPanel';

vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('./MarkdownContent', () => ({ MarkdownContent: ({ content }: { content: string }) => <div>{content}</div> }));
vi.mock('./RightSidebarShell', () => ({
  RightSidebarShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const PIN = { id: 'm-1', userName: '강사', content: '공지입니다', createdAt: '2026-05-23T00:00:00Z', pinnedAt: '2026-05-23T01:00:00Z' };

describe('PinPanel', () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: [PIN] }) }) as unknown as typeof fetch;
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('항목 클릭 시 onJump(messageId) 호출', async () => {
    const onJump = vi.fn();
    render(<PinPanel channelId="ch-1" isOpen onClose={() => {}} canManage={false} onJump={onJump} />);
    await waitFor(() => screen.getByText('공지입니다'));
    fireEvent.click(screen.getByText('공지입니다'));
    expect(onJump).toHaveBeenCalledWith('m-1');
  });

  it('canManage=false면 해제 버튼 미렌더', async () => {
    render(<PinPanel channelId="ch-1" isOpen onClose={() => {}} canManage={false} onJump={() => {}} />);
    await waitFor(() => screen.getByText('공지입니다'));
    expect(screen.queryByLabelText('고정 해제')).toBeNull();
  });

  it('canManage=true면 해제 버튼 렌더', async () => {
    render(<PinPanel channelId="ch-1" isOpen onClose={() => {}} canManage onJump={() => {}} />);
    await waitFor(() => screen.getByText('공지입니다'));
    expect(screen.getByLabelText('고정 해제')).toBeTruthy();
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test PinPanel`
Expected: FAIL — `onJump`/`canManage` prop 미존재, 해제 버튼 없음

- [ ] **Step 3: PinPanel props 확장**

`apps/web/src/features/chat/components/PinPanel.tsx` 의 `PinPanelProps` 인터페이스(line 17-23)에 추가:
```ts
  canManage?: boolean;
  onJump?: (messageId: string) => void;
```
그리고 컴포넌트 구조분해(line 25)에 `canManage = false, onJump` 추가:
```tsx
export function PinPanel({ channelId, isOpen, onClose, onUserMentionClick, onGroupMentionClick, canManage = false, onJump }: PinPanelProps) {
```

- [ ] **Step 4: 해제 핸들러 추가**

`fetchPins` (line 30-44) 다음에 추가:
```tsx
  const handleUnpin = useCallback(async (messageId: string) => {
    setPins((prev) => prev.filter((p) => p.id !== messageId)); // 낙관적 제거
    try {
      const res = await fetch(`/api/v1/messages/${messageId}/pin`, { method: 'POST' });
      if (!res.ok) { toast('고정 해제에 실패했습니다', 'error'); fetchPins(); return; }
      window.dispatchEvent(new CustomEvent('pin-toggle-request', { detail: { channelId } }));
    } catch {
      toast('네트워크 오류로 고정 해제에 실패했습니다', 'error');
      fetchPins();
    }
  }, [channelId, toast, fetchPins]);
```

- [ ] **Step 5: 항목 클릭 점프 + 해제 버튼 렌더**

핀 항목 렌더(line 94-110, `pins.map((pin) => (...))`)를 다음으로 교체:
```tsx
        {pins.map((pin) => (
          <div key={pin.id} className="group/pin relative border-b border-[#202225]/50 px-4 py-3 transition-colors duration-150 hover:bg-[#35373c]">
            <button
              type="button"
              onClick={() => { onJump?.(pin.id); onClose(); }}
              className="block w-full text-left"
            >
              <div className="flex items-baseline gap-2">
                <span className="text-sm font-medium text-orange-400">{pin.userName}</span>
                <span className="text-[10px] text-zinc-600">
                  {new Date(pin.createdAt).toLocaleDateString('ko-KR')}
                </span>
              </div>
              <div className="mt-1">
                <MarkdownContent
                  content={pin.content}
                  onUserMentionClick={onUserMentionClick}
                  onGroupMentionClick={onGroupMentionClick}
                />
              </div>
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => handleUnpin(pin.id)}
                aria-label="고정 해제"
                className="absolute right-2 top-2 hidden rounded-md p-1 text-zinc-500 transition-colors hover:bg-zinc-700 hover:text-orange-400 group-hover/pin:block"
                title="고정 해제"
              >
                <Pin size={14} />
              </button>
            )}
          </div>
        ))}
```

- [ ] **Step 6: 빈 상태 문구 수정**

빈 상태 보조문구(line 91) `중요한 메시지를 우클릭하여 고정하세요` 를 다음으로 변경:
```tsx
          <p className="mt-1 text-xs text-zinc-600">메시지에 마우스를 올려 핀 버튼으로 고정하세요</p>
```

- [ ] **Step 7: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test PinPanel`
Expected: PASS (3 tests)

- [ ] **Step 8: 커밋**

```bash
git add apps/web/src/features/chat/components/PinPanel.tsx apps/web/src/features/chat/components/PinPanel.test.tsx
git commit -m "feat(chat): 핀 패널 클릭 점프·권한자 해제 버튼·빈 상태 문구"
```

---

## Task 7: 권한 계산 + 점프 배선 (ChatPanel)

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx`

ChatPanel엔 이미 `canManage = ADMIN || isManagementRole(classRole)` (line 242)와 `channelType` prop이 있다. 핀 권한 = DM이면 true(참가자), 아니면 canManage.

- [ ] **Step 1: 핀 권한 플래그 계산**

`apps/web/src/features/chat/components/ChatPanel.tsx` 의 `const canManage = ...` (line 242) 다음에 추가:
```tsx
  // 핀 권한: 일반 채널은 강사·운영진(canManage), DM은 참가자 양쪽 허용
  const canManagePins = channelType === 'DM' ? true : canManage;
```

- [ ] **Step 2: MessageList에 canPin 전달**

MessageList 렌더(line 560-605 영역, `currentUserRole={userRole}` 부근)에 prop 추가:
```tsx
              canPin={canManagePins}
```

- [ ] **Step 3: PinPanel에 canManage + onJump 전달**

PinPanel 렌더(line 668-674)를 다음으로 교체:
```tsx
        <PinPanel
          channelId={channelId}
          isOpen={isPinPanelOpen}
          onClose={() => setIsPinPanelOpen(false)}
          onUserMentionClick={handleUserMentionClick}
          onGroupMentionClick={handleGroupMentionClick}
          canManage={canManagePins}
          onJump={(msgId) => onMentionNavigate?.(channelId, msgId)}
        />
```

- [ ] **Step 4: 타입/린트 확인**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 성공

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/chat/components/ChatPanel.tsx
git commit -m "feat(chat): 핀 권한 계산·MessageList/PinPanel 배선·클릭 점프"
```

---

## Task 8: 전체 검증 + 런타임 확인

**Files:** (없음 — 검증만)

- [ ] **Step 1: 전체 verify**

Run: `pnpm verify`
Expected: lint + typecheck + test 모두 exit 0

- [ ] **Step 2: 개발 서버 런타임 확인**

Run: `pnpm --filter @campfire/web dev` (또는 기존 dev 서버)
chrome-devtools로 확인:
1. 강사 계정 — 메시지 호버 → 핀 버튼 보임 → 클릭 → "메시지를 고정했습니다" 토스트, 메시지에 📌 "고정된 메시지" 배지, 툴바 핀 활성색(orange).
2. 우측 핀 패널 열기 → 방금 고정한 메시지 표시 → 클릭 → 원본 메시지로 스크롤 + 하이라이트, 패널 닫힘.
3. 핀 패널 항목 hover → 해제 버튼 보임 → 클릭 → 목록에서 제거.
4. 학생 계정 — 메시지 호버 시 핀 버튼 미표시, 핀 패널은 조회 가능하나 해제 버튼 미표시.
5. DM — 참가자가 핀 버튼/해제 버튼 사용 가능.

- [ ] **Step 3: 검증 결과 보고**

런타임 확인 결과를 사용자에게 보고. UI 확인 불가 항목은 명시.

---

## Self-Review (작성자 체크 완료)

**Spec coverage:**
- 클릭 점프 → Task 6(onJump) + Task 7(배선) ✅
- 패널 내 해제 → Task 6 ✅
- 토글 명확화(📌+활성색+토스트) → Task 5 ✅
- 권한 제한 → Task 1(함수) + Task 3(API) + Task 5/7(UI 노출) ✅
- 빈 상태 문구 → Task 6 ✅
- 마이그레이션 없음 → DB 변경 태스크 없음 ✅

**Type consistency:** `canManagePins(role, globalRole)` 시그니처 Task 1/3/7 일치. `MessageDto.pinnedAt: string | null` Task 2에서 정의, Task 4(API)·Task 5(UI)에서 동일 사용. PinPanel `onJump(messageId: string)`·`canManage: boolean` Task 6 정의, Task 7 전달 일치. MessageList `canPin` Task 5 정의, Task 7 전달 일치.

**Placeholder scan:** 없음 — 모든 코드 블록 실제 코드.
