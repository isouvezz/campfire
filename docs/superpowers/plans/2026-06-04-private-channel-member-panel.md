# 비공개 채널 멤버 패널 통합 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 비공개 채널에서 "멤버 관리 모달"과 "전체 멤버 목록"을 단일 우측 패널로 통합 — 채널 접근권 있는 사람만 평면 목록으로 보여주고, 관리자는 거기서 기존 모달로 초대.

**Architecture:** 백엔드 `/channels/{id}/access`가 직접+그룹 멤버를 합쳐 dedup·enrollment 교집합한 평면 `people: Member[]`를 추가 반환(순수 리졸버로 분리·테스트). 프론트 `MemberPanel`을 채널 인지화해 비공개면 그 목록을 렌더(그룹 비노출). 관리자 add/remove는 기존 `ChannelMembersModal` 재사용.

**Tech Stack:** Next.js 14 App Router API route, Prisma, React, vitest.

---

## 사실/앵커 (구현 전제 — 확인됨)

- `Member` 모양(= `/classes/{classId}/members` 응답, `MemberPanel.tsx:18-27`): `{ userId, name, email, avatarUrl?, role, status, statusMessage, statusEmoji }`.
- Prisma: `ChannelMember { channelId, userId }`, `ChannelGroup { channelId, groupId }`, `GroupMember { groupId, userId }`(`@@unique([groupId,userId])`), `Enrollment { userId, classId, role }`(`@@unique([userId,classId])`), `User { id,name,email,avatarUrl,status,statusMessage,statusEmoji }`.
- `/access` 라우트: `apps/web/src/app/api/v1/channels/[channelId]/access/route.ts` — 현재 `data: { members, groups, allowManagerBypass, isPrivate }` 반환.
- `MemberPanel.tsx`: `loadMembers`가 `/classes/${classId}/members` fetch(:52-68), `canManage = isManagementRole||ADMIN`(:50), 행에 `canManage` 전달(:202,215), `isOpen/classId` 의존 effect(:77-87).
- `ChatPanel.tsx`: 비공개 "멤버 관리" 아이콘 2곳(모바일 ~341-381, 데스크톱 ~568-603) → `setIsMemberModalOpen(true)`; `accessCount` state(:124)+loader(:131-151); `ChannelMembersModal`(:395-402, `canEdit={canManage}`); "멤버 목록" 아이콘(:654-690) → `setIsMemberPanelOpen`; `MemberPanel` 렌더(~712, `currentUserRole={userRole}`); `canManage`(:314).

---

## File Structure

- **Create** `apps/web/src/features/chat/lib/channel-access-people.ts` — 순수 리졸버 `resolveChannelPeople` + 타입. Prisma/electron 미import → 테스트 가능.
- **Create** `apps/web/src/features/chat/lib/__tests__/channel-access-people.test.ts` — 단위테스트.
- **Modify** `apps/web/src/app/api/v1/channels/[channelId]/access/route.ts` — `people` 필드 추가(리졸버 사용).
- **Modify** `apps/web/src/features/chat/components/MemberPanel.tsx` — 채널 인지(데이터 소스 분기·관리액션 숨김·초대버튼).
- **Modify** `apps/web/src/features/chat/components/ChatPanel.tsx` — 아이콘 통합(비공개 관리아이콘·accessCount 제거, MemberPanel에 채널 컨텍스트 전달).

---

## Task 1: 순수 리졸버 + 테스트

**Files:**
- Create: `apps/web/src/features/chat/lib/channel-access-people.ts`
- Test: `apps/web/src/features/chat/lib/__tests__/channel-access-people.test.ts`

- [ ] **Step 1: 실패하는 테스트 작성**

`apps/web/src/features/chat/lib/__tests__/channel-access-people.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { resolveChannelPeople, type EnrollmentLite } from '../channel-access-people';

function enr(over: Partial<EnrollmentLite> & { role: string; name: string }): EnrollmentLite {
  return {
    role: over.role, name: over.name, email: over.email ?? `${over.name}@x.io`,
    avatarUrl: over.avatarUrl ?? null, status: over.status ?? 'offline',
    statusMessage: over.statusMessage ?? null, statusEmoji: over.statusEmoji ?? null,
  };
}

const ENR = new Map<string, EnrollmentLite>([
  ['u1', enr({ role: 'STUDENT', name: '가' })],
  ['u2', enr({ role: 'MANAGER', name: '나' })],
  ['u3', enr({ role: 'STUDENT', name: '다' })],
]);

describe('resolveChannelPeople', () => {
  it('직접 멤버만', () => {
    const r = resolveChannelPeople(['u1', 'u2'], [], ENR);
    expect(r.map((p) => p.userId).sort()).toEqual(['u1', 'u2']);
    const u2 = r.find((p) => p.userId === 'u2')!;
    expect(u2.role).toBe('MANAGER');
    expect(u2.name).toBe('나');
  });

  it('그룹 멤버만', () => {
    const r = resolveChannelPeople([], ['u1', 'u3'], ENR);
    expect(r.map((p) => p.userId).sort()).toEqual(['u1', 'u3']);
  });

  it('직접+그룹 + 다중 그룹 중복 → userId 1회만', () => {
    // u1: 직접+그룹중복, u3: 두 그룹에 중복 등장
    const r = resolveChannelPeople(['u1'], ['u1', 'u3', 'u3'], ENR);
    expect(r.map((p) => p.userId).sort()).toEqual(['u1', 'u3']);
    expect(r.length).toBe(2);
  });

  it('enrollment 없는 유저(유령)는 제외', () => {
    const r = resolveChannelPeople(['u1', 'ghost'], ['alsoGhost'], ENR);
    expect(r.map((p) => p.userId)).toEqual(['u1']);
  });

  it('빈 입력 → []', () => {
    expect(resolveChannelPeople([], [], ENR)).toEqual([]);
  });

  it('Member 필드 매핑 + 이름 정렬', () => {
    const r = resolveChannelPeople(['u3', 'u1', 'u2'], [], ENR);
    expect(r.map((p) => p.name)).toEqual(['가', '나', '다']); // localeCompare ko
    expect(r[0]).toMatchObject({ userId: 'u1', email: '가@x.io', status: 'offline', statusMessage: null });
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run src/features/chat/lib/__tests__/channel-access-people.test.ts`
Expected: FAIL — `Cannot find module '../channel-access-people'`.

- [ ] **Step 3: 구현**

`apps/web/src/features/chat/lib/channel-access-people.ts`:
```ts
// 비공개 채널 접근권 보유자 평면 목록 리졸버 (순수). 직접 멤버 + 그룹 멤버를 합쳐
// userId로 중복 제거하고, 클래스 enrollment와 교집합하여 Member[]를 만든다.
// 그룹 출처는 노출하지 않는다(일반 채널처럼 평면 사람 목록).

export interface EnrollmentLite {
  role: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  status: string;
  statusMessage: string | null;
  statusEmoji: string | null;
}

export interface ChannelPerson {
  userId: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: string;
  status: string;
  statusMessage: string | null;
  statusEmoji: string | null;
}

export function resolveChannelPeople(
  directUserIds: string[],
  groupMemberUserIds: string[],
  enrollments: Map<string, EnrollmentLite>,
): ChannelPerson[] {
  const ids = new Set<string>([...directUserIds, ...groupMemberUserIds]);
  const out: ChannelPerson[] = [];
  for (const userId of ids) {
    const e = enrollments.get(userId);
    if (!e) continue; // 클래스에 더 이상 없는 유령 유저 제외
    out.push({
      userId, name: e.name, email: e.email, avatarUrl: e.avatarUrl,
      role: e.role, status: e.status, statusMessage: e.statusMessage, statusEmoji: e.statusEmoji,
    });
  }
  out.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  return out;
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run src/features/chat/lib/__tests__/channel-access-people.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: 커밋**
```bash
git add apps/web/src/features/chat/lib/channel-access-people.ts apps/web/src/features/chat/lib/__tests__/channel-access-people.test.ts
env -u NODE_OPTIONS git commit -m "feat(web): 비공개 채널 접근권 사람 목록 리졸버 + 테스트" \
  -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 2: `/access` 라우트에 `people` 추가

**Files:**
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/access/route.ts`

- [ ] **Step 1: import 추가**

파일 상단 import 블록에 추가:
```ts
import { resolveChannelPeople, type EnrollmentLite } from '@/features/chat/lib/channel-access-people';
```

- [ ] **Step 2: 그룹 멤버 + enrollment 조회 후 people 계산**

기존 `const [members, groups] = await Promise.all([...]);` 블록(라우트의 members/groups 조회) **다음**, `return NextResponse.json(...)` **이전**에 추가:
```ts
  // 평면 사람 목록(people): 직접 멤버 ∪ 그룹 멤버 → dedup → enrollment 교집합.
  const groupIds = groups.map((g) => g.group.id);
  const groupMembers = groupIds.length
    ? await prisma.groupMember.findMany({ where: { groupId: { in: groupIds } }, select: { userId: true } })
    : [];
  const directUserIds = members.map((m) => m.user.id);
  const groupMemberUserIds = groupMembers.map((gm) => gm.userId);
  const candidateIds = Array.from(new Set([...directUserIds, ...groupMemberUserIds]));

  const enrollmentRows = candidateIds.length
    ? await prisma.enrollment.findMany({
        where: { classId: channel.classId, userId: { in: candidateIds } },
        select: {
          role: true,
          user: { select: { id: true, name: true, email: true, avatarUrl: true, status: true, statusMessage: true, statusEmoji: true } },
        },
      })
    : [];
  const enrollmentMap = new Map<string, EnrollmentLite>(
    enrollmentRows.map((e) => [e.user.id, {
      role: e.role, name: e.user.name, email: e.user.email, avatarUrl: e.user.avatarUrl,
      status: e.user.status, statusMessage: e.user.statusMessage, statusEmoji: e.user.statusEmoji,
    }]),
  );
  const people = resolveChannelPeople(directUserIds, groupMemberUserIds, enrollmentMap);
```

- [ ] **Step 3: 응답에 people 추가**

`return NextResponse.json({ data: { ... } })`의 `data` 객체에 `people` 추가(기존 필드 유지):
```ts
  return NextResponse.json({
    data: {
      people,
      members: members.map((m) => ({
        id: m.user.id, name: m.user.name, avatarUrl: m.user.avatarUrl,
      })),
      groups: groups.map((g) => ({
        id: g.group.id, name: g.group.name, slug: g.group.slug,
        memberCount: g.group._count.members,
      })),
      allowManagerBypass: channel.allowManagerBypass,
      isPrivate: channel.isPrivate,
    },
  });
```

- [ ] **Step 4: 타입체크 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web typecheck`
Expected: PASS. (`channel.classId`는 select에 포함됨; `member.user.id`/`user.email` 등 select 필드 존재 확인.)

- [ ] **Step 5: 커밋**
```bash
git add apps/web/src/app/api/v1/channels/[channelId]/access/route.ts
env -u NODE_OPTIONS git commit -m "feat(web): /channels/:id/access 응답에 평면 people 목록 추가" \
  -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 3: `MemberPanel` 채널 인지화

**Files:**
- Modify: `apps/web/src/features/chat/components/MemberPanel.tsx`

- [ ] **Step 1: props 확장**

`interface MemberPanelProps`(:29-37)에 추가:
```ts
interface MemberPanelProps {
  classId: string;
  isOpen: boolean;
  currentUserId: string;
  currentUserRole: string;
  getUserStatus: (userId: string) => string;
  onClose: () => void;
  onMemberClick: (userId: string, userName: string, userRole: string, avatarUrl: string | null, e: React.MouseEvent) => void;
  // 비공개 채널 컨텍스트(있으면 채널 접근권 사람 목록으로 동작). 없으면 클래스 전체 명단(기존).
  channelId?: string;
  isPrivateChannel?: boolean;
  canManageChannel?: boolean;
  onManageClick?: () => void;
  refreshSignal?: unknown; // 값이 바뀌면 백그라운드 재로딩(예: 관리 모달 닫힘)
}
```
함수 시그니처 구조분해(:39)에도 추가: `..., channelId, isPrivateChannel, canManageChannel, onManageClick, refreshSignal }`.

- [ ] **Step 2: 데이터 소스 분기 + 채널 모드 플래그**

`canManage`(:50) 아래에 추가:
```ts
  // 비공개 채널 모드: 채널 접근권 사람 목록을 렌더. 행 관리액션(역할변경·추방)은 클래스 작업이라 숨김.
  const channelMode = Boolean(isPrivateChannel && channelId);
  const canManageRows = canManage && !channelMode;
  const sourceKey = channelMode ? `ch:${channelId}` : `cls:${classId}`;
```

`loadMembers`(:52-68)를 아래로 교체(URL 분기 + people 추출):
```ts
  const loadMembers = useCallback(async (background = false) => {
    if (!background) setIsLoading(true);
    try {
      const url = channelMode
        ? `/api/v1/channels/${channelId}/access`
        : `/api/v1/classes/${classId}/members`;
      const res = await fetch(url);
      if (res.ok) {
        const json = await res.json() as { data: Member[] | { people: Member[] } };
        const list = Array.isArray(json.data) ? json.data : json.data.people;
        setMembers(list);
        setFetchError(false);
        fetchedClassIdRef.current = sourceKey;
      } else {
        setFetchError(true);
      }
    } catch {
      setFetchError(true);
    }
    if (!background) setIsLoading(false);
  }, [channelMode, channelId, classId, sourceKey]);
```

- [ ] **Step 3: effect 의존성 — 소스 키 + refreshSignal 반영**

기존 effect(:77-87)를 아래로 교체(`classId` 비교를 `sourceKey`로, `refreshSignal` 추가):
```ts
  useEffect(() => {
    if (!isOpen) return;
    if (fetchedClassIdRef.current !== sourceKey) {
      fetchedClassIdRef.current = null;
      loadMembers(false);
    } else {
      loadMembers(true);
    }
  }, [isOpen, sourceKey, refreshSignal, loadMembers]);
```

- [ ] **Step 4: 행 관리액션 숨김**

행에 `canManage`를 넘기던 자리(:202, :215 등 `canManage={canManage}`)를 모두 `canManage={canManageRows}`로 교체(채널 모드에서 역할변경·추방 메뉴 비표시). `replace_all`로 `canManage={canManage}` → `canManage={canManageRows}`.

- [ ] **Step 5: 관리자 "초대/관리" 버튼**

패널 본문 상단(검색창 근처, 멤버 목록 렌더 직전)에 채널 모드 + 관리자일 때 버튼 추가. 검색 입력 블록 바로 다음에:
```tsx
      {channelMode && canManageChannel && onManageClick && (
        <button
          type="button"
          onClick={onManageClick}
          className="mx-3 mb-2 flex items-center justify-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700 transition-colors"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>
          멤버 초대 · 관리
        </button>
      )}
```
(검색 입력의 정확한 위치는 파일에서 검색창 JSX를 찾아 그 직후에 삽입. 위치만 다를 뿐 조건/내용은 위와 동일.)

- [ ] **Step 6: 타입체크 + 기존 테스트 회귀 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web typecheck`
Expected: PASS.
Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run src/features/chat`
Expected: PASS(기존 + Task1 테스트).

- [ ] **Step 7: 커밋**
```bash
git add apps/web/src/features/chat/components/MemberPanel.tsx
env -u NODE_OPTIONS git commit -m "feat(web): MemberPanel 채널 인지화(비공개=접근권 사람 목록)" \
  -m "비공개 채널이면 /access.people 렌더, 행 관리액션 숨김, 관리자 초대/관리 버튼 노출." \
  -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 4: `ChatPanel` 아이콘 통합

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx`

목표: 비공개 전용 "멤버 관리" 아이콘(2곳)과 `accessCount` 기계를 제거하고, 남은 "멤버 목록" 아이콘 하나가 패널을 연다. 패널에 채널 컨텍스트를 넘기고, 관리자는 패널의 "초대/관리" 버튼으로 기존 모달을 연다.

- [ ] **Step 1: MemberPanel 렌더에 채널 컨텍스트 전달**

`<MemberPanel ... />` 호출(~712)에 props 추가:
```tsx
          channelId={channelId ?? undefined}
          isPrivateChannel={isPrivateChannel}
          canManageChannel={canManage}
          onManageClick={() => setIsMemberModalOpen(true)}
          refreshSignal={isMemberModalOpen}
```
(`channelId`/`isPrivateChannel`/`canManage`/`setIsMemberModalOpen`/`isMemberModalOpen`는 ChatPanel에 이미 존재.)

- [ ] **Step 2: 비공개 "멤버 관리" 아이콘 2곳 제거**

`isPrivateChannel`로 감싸진 "멤버 관리" 버튼 블록 **2개**(모바일 헤더 ~341-381, 데스크톱 헤더 ~568-603)를 삭제한다. 각 블록은 `onClick={() => setIsMemberModalOpen(true)}` + `aria-label="멤버 관리"` + `accessCount` 배지를 포함하는 `{isPrivateChannel && ( ... )}` 또는 `{channelId && isPrivateChannel && ( ... )}` 형태. **두 곳 모두** 제거. (남길 것: "멤버 목록" 아이콘 :654-690, `ChannelMembersModal` :395-402.)

- [ ] **Step 3: accessCount state·loader 제거**

- `const [accessCount, setAccessCount] = useState<...>(null);`(:124) 삭제.
- `accessCount` 로딩 `useEffect`(:131-151) 전체 삭제.
- Step 2에서 배지 참조가 함께 지워졌는지 확인(`accessCount` 잔존 참조 0이어야).

- [ ] **Step 4: 타입체크/린트 — 미사용 정리 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web typecheck`
Expected: PASS (accessCount 등 미사용 잔존 없음).
Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec eslint src/features/chat/components/ChatPanel.tsx src/features/chat/components/MemberPanel.tsx`
Expected: 에러 0.

- [ ] **Step 5: 커밋**
```bash
git add apps/web/src/features/chat/components/ChatPanel.tsx
env -u NODE_OPTIONS git commit -m "feat(web): 비공개 채널 멤버 아이콘 단일화(패널로 통합)" \
  -m "비공개 전용 멤버 관리 아이콘·accessCount 제거. 멤버 패널이 채널 접근권 목록을 보여주고" \
  -m "관리자는 패널 내 초대/관리 버튼으로 기존 모달을 연다." \
  -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Task 5: 전체 검증 + 수동 QA

**Files:** (없음)

- [ ] **Step 1: 전체 typecheck/lint/test/build**

Run(모두 통과 기대):
- `env -u NODE_OPTIONS pnpm --filter @campfire/web typecheck`
- `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run src/features/chat`
- `env -u NODE_OPTIONS pnpm --filter @campfire/web lint`
- `env -u NODE_OPTIONS pnpm --filter @campfire/web build`

- [ ] **Step 2: 수동/운영 QA 항목**

1. **비공개 채널**: "멤버" 아이콘 1개만 노출(관리 아이콘 사라짐). 패널에 **접근권 있는 사람만** 평면으로(그룹 안 보임). 다중 그룹 소속자 중복 없이 1회.
2. 일반 멤버: 행 관리액션(역할변경·추방) 없음, 초대/관리 버튼 없음.
3. 관리자: "멤버 초대 · 관리" 버튼 → 기존 모달 → 추가/제거 → 모달 닫으면 패널 즉시 갱신.
4. **공개 채널**: 기존 전체 명단·역할변경·추방 그대로(회귀 없음).
5. 빈 비공개 채널: 빈 상태 메시지.

- [ ] **Step 3: 최종 리뷰 → PR → (승인 후) 머지·배포**

---

## Self-Review (작성자 점검 결과)

**1. 스펙 커버리지:**
- people 평면 목록(직접∪그룹 dedup·enrollment교집합) → Task1 리졸버 + Task2 라우트. ✅
- 그룹 비노출 → people에 그룹정보 없음, 패널 평면 렌더. ✅
- 우측 패널 통합 → Task3 MemberPanel 분기. ✅
- 관리자만 초대(모달 재사용) → Task3 버튼 + Task4 onManageClick→기존 모달. ✅
- 일반 멤버 보기전용 → Task3 canManageRows=false(채널모드). ✅
- 비공개 관리 아이콘 제거·단일화 → Task4. ✅
- 공개 채널 무변경 → channelMode 분기로 기존 경로 유지. ✅
- 엣지(다중그룹·직접 중복 dedup, 유령 제외, 빈 채널, bypass=명시적만) → Task1 테스트 + 스펙 문서. ✅

**2. 플레이스홀더 스캔:** 코드 스텝 실제 코드 포함. Task3 Step5/Task4 Step2는 위치 탐색이 필요하나 조건·내용·앵커를 명시(파일 내 검색창/아이콘 블록). 모호 지시 없음. ✅

**3. 타입 일관성:** `ChannelPerson`/`EnrollmentLite`(Task1) = 라우트 매핑(Task2) 일치. `Member`(MemberPanel) 필드 = people 필드 동일(userId,name,email,avatarUrl,role,status,statusMessage,statusEmoji). `resolveChannelPeople(directUserIds, groupMemberUserIds, enrollments)` 시그니처 Task1=Task2 일치. props명(channelId/isPrivateChannel/canManageChannel/onManageClick/refreshSignal) Task3 정의=Task4 전달 일치. ✅

**4. 비범위(YAGNI):** 그룹 배지·인라인 추가/제거·bypass 정밀산출·공개 채널 변경 제외. ✅
