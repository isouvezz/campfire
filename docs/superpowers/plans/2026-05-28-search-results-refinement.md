# 검색 결과 개선 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 검색 결과를 슬랙식 카드(아바타·이름·채널/DM·날짜시간·본문)로 바꾸고, 검색 권한 스코프를 실제 읽기 권한과 정합화(타인 DM·미접근 비밀채널 노출 차단)한다.

**Architecture:** 권한은 검색·멘션 공용 `getAccessibleChannelIds`를 `canAccessChannelContent` 규칙과 일치시킨다. 검색 API는 아바타·채널타입을 반환하고 DM은 상대방 이름으로 후처리한다. `SearchResultsView`는 카드 레이아웃으로 렌더한다.

**Tech Stack:** Next.js App Router, Prisma($queryRaw + 일반쿼리), React, Tailwind, vitest.

**Spec:** `docs/superpowers/specs/2026-05-28-search-results-refinement-design.md`

---

## 파일 구조

- **Modify** `apps/web/src/lib/permissions/accessible-channels.ts` — 권한 스코프 정합(#3+#4).
- **Modify** `apps/web/src/features/chat/components/_lib.ts` — `dmPartnerId`·`formatSearchResultDateTime` 순수 함수.
- **Modify** `apps/web/src/features/chat/components/_lib.test.ts` — 위 두 함수 단위테스트.
- **Modify** `apps/web/src/app/api/v1/search/route.ts` — `SearchResult`에 `userAvatar`·`channelType`, SQL에 `u.avatar_url`·`c.type`, DM 상대방 이름 후처리.
- **Modify** `apps/web/src/features/chat/components/SearchResultsView.tsx` — 카드 UI(아바타·이름·채널/DM·날짜시간·본문).

`SearchResult` 타입은 `_lib.ts`에 정의돼 있고 route.ts가 생성·SearchResultsView가 소비한다. 필드 추가는 **route.ts(Task 3)에서** 한다(생성 지점과 함께 두어 빌드 그린 유지).

---

## Task 1: getAccessibleChannelIds 권한 정합 (#3 DM · #4 비밀채널)

**Files:**
- Modify: `apps/web/src/lib/permissions/accessible-channels.ts`

DB 의존 함수라 단위테스트 대신 typecheck + 런타임 검증(Task 5). 검색·멘션 공용이므로 양쪽 함께 정합된다.

- [ ] **Step 1: 함수 본문 교체**

`getAccessibleChannelIds`의 본문(현 14–43행)을 아래로 교체. ADMIN은 비-DM 전체 + 본인 DM만, 비-ADMIN은 공개/비밀(멤버·그룹·bypass매니저)/본인 DM:

```ts
export async function getAccessibleChannelIds(userId: string, isAdmin: boolean): Promise<string[]> {
  if (isAdmin) {
    // ADMIN은 모든 비-DM 채널 + 본인 참가 DM만 (타인 DM 검색/멘션 노출 차단)
    const channels = await prisma.channel.findMany({
      where: {
        OR: [
          { type: { not: 'DM' } },
          { type: 'DM', OR: [
            { name: { startsWith: `dm:${userId}:` } },
            { name: { endsWith: `:${userId}` } },
          ] },
        ],
      },
      select: { id: true },
    });
    return channels.map((c) => c.id);
  }
  // 비-ADMIN: canAccessChannelContent와 동일 규칙
  const channels = await prisma.channel.findMany({
    where: {
      OR: [
        { isPrivate: false, type: { not: 'DM' }, class: { enrollments: { some: { userId } } } },
        { isPrivate: true, type: { not: 'DM' }, OR: [
          { members: { some: { userId } } },
          { channelGroups: { some: { group: { members: { some: { userId } } } } } },
          { allowManagerBypass: true, class: { enrollments: { some: { userId, role: { in: [...MANAGEMENT_ROLES] } } } } },
        ] },
        { type: 'DM', OR: [
          { name: { startsWith: `dm:${userId}:` } },
          { name: { endsWith: `:${userId}` } },
        ] },
      ],
    },
    select: { id: true },
  });
  return channels.map((c) => c.id);
}
```

doc 주석(4–13행)도 새 규칙에 맞게 갱신: "비밀채널 = 명시 멤버 OR 그룹 접근 OR (allowManagerBypass + 관리역할). ADMIN은 비-DM 전체 + 본인 DM. canAccessChannelContent와 정합."

- [ ] **Step 2: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0. (관계명 `members`·`channelGroups`·`group.members`는 schema에서 확인됨.)

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/lib/permissions/accessible-channels.ts
git commit -m "fix(search): 검색 권한을 실제 읽기 권한과 정합 (타인 DM·미접근 비밀채널 차단)"
```

---

## Task 2: 순수 함수 dmPartnerId · formatSearchResultDateTime (TDD)

**Files:**
- Modify: `apps/web/src/features/chat/components/_lib.ts`
- Test: `apps/web/src/features/chat/components/_lib.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

`_lib.test.ts`의 기존 `import { ... } from './_lib'` 블록에 `dmPartnerId`, `formatSearchResultDateTime` 추가. 그리고 describe 블록 추가:

```ts
describe('dmPartnerId', () => {
  it('내가 앞쪽이면 뒤쪽 반환', () => {
    expect(dmPartnerId('dm:me:other', 'me')).toBe('other');
  });
  it('내가 뒤쪽이면 앞쪽 반환', () => {
    expect(dmPartnerId('dm:other:me', 'me')).toBe('other');
  });
  it('내 id가 없으면 null', () => {
    expect(dmPartnerId('dm:a:b', 'me')).toBeNull();
  });
  it('dm 형식이 아니면 null', () => {
    expect(dmPartnerId('general', 'me')).toBeNull();
    expect(dmPartnerId('dm:a', 'me')).toBeNull();
  });
});

describe('formatSearchResultDateTime', () => {
  it('날짜+시:분 포함, 초는 미포함', () => {
    const s = formatSearchResultDateTime('2026-05-27T13:31:05.000Z');
    expect(s).toContain('2026');
    expect(s).toMatch(/\d{1,2}:\d{2}/);        // 시:분 존재
    expect(s).not.toMatch(/\d{1,2}:\d{2}:\d{2}/); // 초 없음
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test _lib`
Expected: FAIL (두 함수 미export).

- [ ] **Step 3: 구현**

`_lib.ts`의 `formatSearchResultDate` 근처에 추가:

```ts
/**
 * DM 채널명(`dm:{a}:{b}`)에서 상대방(=selfId 아닌 쪽) userId 추출.
 * 형식 불일치 또는 selfId 미포함이면 null.
 */
export function dmPartnerId(channelName: string, selfId: string): string | null {
  if (!channelName.startsWith('dm:')) return null;
  const parts = channelName.split(':');
  if (parts.length !== 3) return null;
  const [, a, b] = parts;
  if (a === selfId) return b;
  if (b === selfId) return a;
  return null;
}

/** 검색 결과 카드용 날짜+시:분 (초 없음). 예: `2026. 5. 27. 오후 10:31`. */
export function formatSearchResultDateTime(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString('ko-KR')} ${d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}`;
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test _lib`
Expected: PASS (기존 + 신규).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/chat/components/_lib.ts apps/web/src/features/chat/components/_lib.test.ts
git commit -m "feat(search): dmPartnerId·formatSearchResultDateTime 순수 함수 추가"
```

---

## Task 3: 검색 API — 아바타·채널타입 + DM 상대방 이름 후처리

**Files:**
- Modify: `apps/web/src/app/api/v1/search/route.ts`

- [ ] **Step 1: SearchResult 타입 + 행 인터페이스 확장**

`_lib.ts`의 `SearchResult` 인터페이스에 두 필드 추가:
```ts
export interface SearchResult {
  id: string;
  channelId: string;
  channelName: string;
  userId: string;
  userName: string;
  userAvatar: string | null;
  channelType: string;
  content: string;
  createdAt: string;
}
```
`route.ts`의 `SearchResultRow` 인터페이스에 추가:
```ts
  user_avatar: string | null;
  channel_type: string;
```

- [ ] **Step 2: 두 SQL SELECT에 컬럼 추가 + dmPartnerId import**

`route.ts` 상단 import에 `import { dmPartnerId } from '@/features/chat/components/_lib';` 추가.

FTS와 ILIKE 양쪽 `$queryRaw`의 SELECT 줄을 아래로 교체(2곳):
```sql
        SELECT m.id, m.channel_id, m.user_id, m.content, m.created_at,
               u.name AS user_name, u.avatar_url AS user_avatar,
               c.name AS channel_name, c.type AS channel_type
```

- [ ] **Step 3: 두 매핑에 필드 추가**

FTS 매핑과 `searchWithLike` 매핑의 `rows.map(...)`(2곳)에 추가:
```ts
        userAvatar: r.user_avatar,
        channelType: r.channel_type,
```
(기존 id/channelId/channelName/userId/userName/content/createdAt 유지.)

- [ ] **Step 4: 응답 직전 DM 상대방 이름 후처리**

`const hasMore = rawData.length > limit;` 다음, `return` 직전에 추가. `data`의 DM 결과 `channelName`을 상대방 이름으로 치환(없으면 'DM'):

```ts
  const data = rawData.slice(0, limit);

  // DM 결과는 채널명(dm:a:b) 대신 상대방 이름으로 표시
  const selfId = session.user.id;
  const dmRows = data.filter((d) => d.channelType === 'DM');
  if (dmRows.length > 0) {
    const partnerIds = [...new Set(
      dmRows.map((d) => dmPartnerId(d.channelName, selfId)).filter((x): x is string => x !== null),
    )];
    const partners = partnerIds.length > 0
      ? await prisma.user.findMany({ where: { id: { in: partnerIds } }, select: { id: true, name: true } })
      : [];
    const nameById = new Map(partners.map((p) => [p.id, p.name]));
    for (const d of dmRows) {
      const pid = dmPartnerId(d.channelName, selfId);
      d.channelName = pid ? (nameById.get(pid) ?? 'DM') : 'DM';
    }
  }

  return NextResponse.json({ data, hasMore });
```
(기존 `const hasMore = ...; return NextResponse.json({ data: rawData.slice(0, limit), hasMore });` 2줄을 위 블록으로 대체.)

- [ ] **Step 5: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/app/api/v1/search/route.ts apps/web/src/features/chat/components/_lib.ts
git commit -m "feat(search): 검색 응답에 아바타·채널타입 추가·DM 상대방 이름 후처리"
```

---

## Task 4: SearchResultsView 카드 UI

**Files:**
- Modify: `apps/web/src/features/chat/components/SearchResultsView.tsx`

- [ ] **Step 1: import 교체 (아바타·날짜포매터)**

`_lib` import에서 `formatSearchResultDate` → `formatSearchResultDateTime`로 교체하고, 파일 상단에 아바타 컴포넌트 import 추가:
```ts
import { AvatarWithStatus } from '@/components/ui/AvatarWithStatus';
```
(`formatSearchResultDate`가 이 파일에서 더 안 쓰이면 import에서 제거.)

- [ ] **Step 2: 결과 리스트를 카드로 교체**

현재 `{results.map((r) => ( <button ...border-b...> ...#channelName · userName · date... </button> ))}`(257–272행)를 아래로 교체. 카드 컨테이너로 감싸고, 헤더 `[아바타][이름][#채널/@상대방][날짜+시간]` + 본문:

```tsx
        <div className="space-y-0.5 px-2 py-2">
          {results.map((r) => (
            <button
              key={r.id}
              onClick={() => onNavigate(r.channelId, r.id)}
              className="flex w-full gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[#35373c]"
            >
              <div className="mt-0.5 shrink-0">
                <AvatarWithStatus name={r.userName} avatarUrl={r.userAvatar} size="sm" showStatus={false} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2 text-[11px]">
                  <span className="font-semibold text-zinc-200">{r.userName}</span>
                  <span className="truncate text-zinc-400">
                    {r.channelType === 'DM' ? `@${r.channelName}` : `#${r.channelName}`}
                  </span>
                  <span className="ml-auto shrink-0 text-zinc-500">{formatSearchResultDateTime(r.createdAt)}</span>
                </div>
                <div className="mt-0.5 line-clamp-2 text-sm text-zinc-300">{highlightTerms(r.content, highlightPattern)}</div>
              </div>
            </button>
          ))}
        </div>
```
(로딩·빈·에러 블록은 이 래퍼 밖에 그대로 유지.)

- [ ] **Step 3: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/chat/components/SearchResultsView.tsx`
Expected: exit 0, lint 출력 없음.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/features/chat/components/SearchResultsView.tsx
git commit -m "feat(search): 검색 결과를 카드(아바타·이름·채널/DM·날짜시간·본문)로 변경"
```

---

## Task 5: 전체 검증

**Files:** 없음.

- [ ] **Step 1: 전체 verify**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test _lib && pnpm --filter @campfire/web lint`
Expected: typecheck 0, `_lib` 테스트 통과(dmPartnerId·formatSearchResultDateTime 포함), lint 0 errors.

- [ ] **Step 2: orphan 확인**

`formatSearchResultDate`가 SearchResultsView 교체 후 어디서도 안 쓰이면 `_lib`에서 제거 가능하나 **다른 곳 사용 여부 확인 후**에만**:
Run: `grep -rn "formatSearchResultDate\b" apps/web/src --include=*.ts*`
- 사용처 0이면(테스트 제외) 제거 고려, 아니면 유지. (본 작업이 만든 orphan만 정리.)

- [ ] **Step 3: 런타임 검증(배포 후, chrome-devtools) — 체크리스트**

1. 검색 결과가 카드 형태(아바타·이름·`#채널`/`@상대방`·날짜+시간·본문 2줄).
2. **ADMIN 계정 검색**: 타인 DM 미노출, 본인 DM은 `@상대방`으로 노출.
3. **매니저 검색**: `allowManagerBypass=false` 비밀채널 미노출.
4. 그룹으로만 접근하는 채널이 검색에 노출.
5. 본문 하이라이트·무한스크롤·필터 회귀 없음.

---

## 자체 점검 결과

- **Spec 커버리지**: A(Task 1)·B(Task 2 dmPartnerId + Task 3 후처리)·C(Task 4 카드)·D(Task 3 필드) 전부 매핑. 권한 #3+#4는 Task 1에 통합.
- **타입 일관성**: `SearchResult`에 `userAvatar: string|null`·`channelType: string` 추가(Task 3) ↔ Task 4가 `r.userAvatar`·`r.channelType` 소비. `dmPartnerId`(Task 2) ↔ Task 3 호출 시그니처 일치. `formatSearchResultDateTime`(Task 2) ↔ Task 4 사용.
- **빌드 그린 순서**: 타입 필드는 생성 지점(route.ts, Task 3)에서 추가하므로 Task 1·2는 독립적으로 그린. Task 4는 Task 3의 필드에 의존.
- **Placeholder**: 없음(모든 step에 실제 코드/명령).
