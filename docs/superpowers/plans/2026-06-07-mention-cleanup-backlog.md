# 멘션/그룹 정리 백로그 구현 계획 (2026-06-07)

> superpowers:subagent-driven-development로 구현. 무동작변경 리팩터 중심. 저장형식·서버 의미 불변.

오늘 멘션/그룹 작업(#249/#253/#254/#255) 후속 정리. 적대감사 후 정리 리뷰(PR#255)에서 "판단 필요"로 남긴 항목들.

## 범위 결정
- **② resolveGroupIds 공용헬퍼** — 진행 (저위험, 중복제거)
- **③ GroupChip 컴포넌트 추출** — 진행 (저위험, 중복제거)
- **④ 비활성 `@@` suggestion 블록 정리** — 진행 (확인 단계 포함)
- **① 저장형식 `@@`→`@` 정규화 — 보류 권장** (사유 아래)

### ① 보류 권장 사유
표시는 이미 단일 `@`(#254/#255)라 **사용자 가시 문제 없음**. 저장 `@@`는 내부용이며: (a) 정규화해도 since-#253 `[@@name](group:id)` 기존 메시지 때문에 렌더 stripping이 여전히 필요(완전 제거 불가), (b) 파서 3형식→여전히 3형식, (c) 데이터포맷 변경이라 안정화된 기능에 리스크. **이득 < 리스크 → 스킵 권장.** 오너가 "저장까지 완전 통일" 원하면 별도 스펙으로.

---

### Task 1: `resolveMentionedGroupIds` 공용 헬퍼 추출 (②)

**Files:**
- Create: `packages/shared/src/group-mentions.ts`
- Modify: `packages/shared/src/index.ts` (export)
- Modify: `apps/api/src/socket/chat-handler.ts` (~258-276)
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` (~233-251)
- Modify: `apps/api/src/scheduler/auto-messages.ts` (~86-99)

현재 3곳에 동일 로직 복붙: `parseContentMentions`로 `groupSlugs`/`groupIds` 추출 → `prisma.group.findMany({where:{classId, OR:[{slug in slugs},{id in ids}]}, select:{id}})` → Set dedup. (chat-handler·messages는 클라 `mentionedGroupIds`도 합집합.)

- [ ] **Step 1: 헬퍼 작성** (`channel-access.ts` 선례대로 `PrismaClient | Prisma.TransactionClient` 인자)

```ts
import type { Prisma, PrismaClient } from '@prisma/client';

/**
 * 그룹 멘션 수신자 그룹 id 해석 — 본문 추출 slug(레거시)·id(신규) + 명시 id의 합집합 중
 * 해당 classId에 속한 그룹만 유효. 소켓/REST/스케줄러 공용(경로 간 동작 일치 보장).
 */
export async function resolveMentionedGroupIds(
  prisma: PrismaClient | Prisma.TransactionClient,
  classId: string,
  opts: { slugs?: string[]; ids?: string[] },
): Promise<string[]> {
  const slugs = opts.slugs ?? [];
  const ids = opts.ids ?? [];
  if (slugs.length === 0 && ids.length === 0) return [];
  const groups = await prisma.group.findMany({
    where: {
      classId,
      OR: [
        ...(slugs.length > 0 ? [{ slug: { in: slugs } }] : []),
        ...(ids.length > 0 ? [{ id: { in: ids } }] : []),
      ],
    },
    select: { id: true },
  });
  return Array.from(new Set(groups.map((g) => g.id)));
}
```

- [ ] **Step 2: 단위 테스트** `packages/shared/src/group-mentions.test.ts` — mock prisma로 slug만/id만/둘다/빈배열·dedup·classId 전달 검증.
- [ ] **Step 3: index.ts에서 export.**
- [ ] **Step 4: 3개 호출부 치환** — 각자 `slugs=groupSlugs`, `ids=[...idsFromContent, ...explicitGroupIds]`(chat-handler/messages) 또는 `ids=idsFromContent`(auto-messages). 기존 inline findMany+dedup 블록 제거, `validGroupIds = await resolveMentionedGroupIds(prisma, classId, {slugs, ids})`로 대체. **classId 출처 유지**(chat-handler: `channel.classId` 등). 나머지 흐름(fanout 호출·broadcast 태깅) 불변.
- [ ] **Step 5: 검증** — `pnpm --filter @campfire/shared test`, `pnpm --filter @campfire/api typecheck`, `pnpm --filter @campfire/web typecheck`, api 테스트(chat-handler 등).
- [ ] **Step 6: Commit.**

---

### Task 2: `GroupChip` 컴포넌트 추출 (③)

**Files:**
- Modify: `apps/web/src/features/chat/components/MarkdownContent.tsx`

현재 그룹 칩 마크업이 2곳 복붙: `a` 핸들러 `group:id` 분기(~111-123), `highlightMentions` 레거시 평문 `@@slug` 분기(~204-221). 동일 button/span + 동일 클래스 + `@`정규화 표시.

- [ ] **Step 1: 파일 내부에 `GroupChip` 정의** (같은 파일 모듈 스코프, export 불필요)

```tsx
function GroupChip({ display, onClick }: { display: string; onClick?: (e: React.MouseEvent) => void }) {
  const cls = 'rounded bg-orange-500/20 px-1 font-medium text-orange-300';
  return onClick ? (
    <button type="button" onClick={onClick} className={`cursor-pointer ${cls} transition-colors hover:bg-orange-500/30 hover:text-orange-200`}>
      {display}
    </button>
  ) : (
    <span className={cls}>{display}</span>
  );
}
```

- [ ] **Step 2: `a` 분기 치환** — `group:` 분기에서 `display`(선행 `@@`→`@` 정규화 결과) + `onClick={onGroupMentionClick ? (e)=>{e.stopPropagation(); onGroupMentionClick(groupId, e);} : undefined}`로 `<GroupChip>` 사용. (highlightMentions는 `key` 필요 → GroupChip 호출에 key 부여하거나 wrapper.)
- [ ] **Step 3: `highlightMentions` 분기 치환** — `display=`@${slug}``, `onClick`은 onGroupClick 래핑. `key={i}`는 GroupChip을 감싸는 곳에서 부여(컴포넌트에 key prop은 전달, JSX `<GroupChip key={i} .../>`).
- [ ] **Step 4: 검증** — `pnpm --filter @campfire/web exec vitest run MarkdownContent`, typecheck, eslint. 렌더 결과 동일(칩 텍스트·클래스·클릭) 확인.
- [ ] **Step 5: Commit.**

---

### Task 3: 비활성 `groupMention` `@@` suggestion 블록 정리 (④)

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatInput.tsx` (~242-254)

현재 `Mention.extend({name:'groupMention'}).configure({HTMLAttributes, renderHTML, suggestion:{char:'@@', allow:()=>false, items:()=>[], render: no-ops}})`. suggestion은 트리거 비활성(死코드)이지만 노드 스키마 유지용으로 존재.

- [ ] **Step 1: TipTap이 suggestion 생략을 허용하는지 확인** — `Mention.extend({name:'groupMention'}).configure({HTMLAttributes, renderHTML})`(suggestion 키 제거)로 시도. `pnpm --filter @campfire/web typecheck` + 에디터 단위/렌더 테스트 통과 확인.
  - 허용되면 suggestion 블록 전체 제거.
  - 미허용(런타임/타입 에러)이면 최소만 유지: `suggestion: { char: '@@', allow: () => false }` (items/render no-op 제거 시도, 안 되면 원복).
- [ ] **Step 2: 노드 스키마 보존 확인** — 기존 `groupMention` 노드 렌더·직렬화 무영향(렌더 테스트·markdown 라운드트립 테스트 통과).
- [ ] **Step 3: 검증 + Commit.**

---

## 자가 점검
- 모든 태스크 **무동작변경**(저장형식·서버 fanout 의미·렌더 결과 불변). 테스트로 동치 확인.
- ② classId 출처 3곳 다름 주의(channel.classId 등) — 치환 시 보존.
- ③ React `key` 누락 주의(highlightMentions map).
- 배포 별도(머지 후 일괄).
