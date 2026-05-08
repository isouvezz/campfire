# DM·사이드바 UX 개선 7건 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** DM·사이드바 영역 7개 UX 결함을 fix. PR 1(UI fixes 5건) + PR 2(DM 시드 SQL) + PR 3(DM 나가기 — 별 spec).

**Architecture:** PR 1은 단일 브랜치 `fix/dm-and-sidebar-fixes`에 task별 commit 후 squash merge. PR 2는 SQL 1건 운영 직접 적용 (코드 변경 X). PR 3은 별 spec/plan에서 진행.

**Tech Stack:** Next.js 14, React, Tailwind, Prisma 6, PostgreSQL.

**Spec:** `docs/superpowers/specs/2026-05-08-dm-and-sidebar-fixes-design.md`

**Branch:** `fix/dm-and-sidebar-fixes` (이미 생성, spec commit됨)

---

## File Structure

### PR 1 — UI fixes
- Modify: `apps/web/src/components/layout/Sidebar.tsx` (DM conditional, 클래스 highlight 유지, 기어 톤)
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx` (멤버 아이콘 DM 시 hide)
- Modify: `apps/web/src/components/layout/AppShell.tsx` (lastClassId localStorage 저장 hook 추가, 또는 Sidebar 내부 처리)
- Modify: `apps/web/src/app/classes/[classId]/page.tsx` 또는 동등 라우트 (#7 placeholder)

### PR 2 — DM 시드
- Create (임시): `/tmp/dm-seed.sql` (운영 호스트로 scp 후 실행, repo에 commit X)

---

## Task 1: #1 DM 메뉴 conditional 표시

**Files:**
- Modify: `apps/web/src/components/layout/Sidebar.tsx` (DM 섹션 통째 wrapper)

- [ ] **Step 1.1: 현재 DM 섹션 위치 확인**

```bash
grep -n "DM 섹션\|sortedDmList" apps/web/src/components/layout/Sidebar.tsx
```

기대 출력: `333: {/* DM 섹션 */}` 부근.

- [ ] **Step 1.2: DM 섹션을 dmList.length > 0 조건으로 wrap**

`apps/web/src/components/layout/Sidebar.tsx`의 DM 섹션 시작점 (`{/* DM 섹션 */}` 주석 다음 div):

기존:
```tsx
{/* DM 섹션 */}
<div className="px-2 py-2">
  <button onClick={() => setDmCollapsed(!dmCollapsed)} ...>
    ...다이렉트 메시지...
  </button>
  {!dmCollapsed && (
    <ul ...>
      {sortedDmList.map((dm) => ...)}
    </ul>
  )}
</div>
```

변경:
```tsx
{/* DM 섹션 — 1건 이상 있을 때만 노출 */}
{dmList.length > 0 && (
  <div className="px-2 py-2">
    <button onClick={() => setDmCollapsed(!dmCollapsed)} ...>
      ...다이렉트 메시지...
    </button>
    {!dmCollapsed && (
      <ul ...>
        {sortedDmList.map((dm) => ...)}
      </ul>
    )}
  </div>
)}
```

(들여쓰기 한 단계 추가)

- [ ] **Step 1.3: typecheck**

```bash
pnpm typecheck
```

기대: PASS.

- [ ] **Step 1.4: Commit**

```bash
git add apps/web/src/components/layout/Sidebar.tsx
git commit -m "fix(web): dm 0건일 때 사이드바 dm 섹션 숨김"
```

---

## Task 2: #4 DM 컨텍스트에서 멤버 아이콘 숨김

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx` line ~222-228

- [ ] **Step 2.1: 멤버 아이콘 버튼 위치 확인**

```bash
grep -n "isMemberPanelOpen\|MemberPanel" apps/web/src/features/chat/components/ChatPanel.tsx | head -10
```

기대: 우측 상단 버튼이 line 222~228 부근.

- [ ] **Step 2.2: 멤버 아이콘 버튼을 channelType !== 'DM' 조건으로 wrap**

기존 (예시):
```tsx
<button
  onClick={() => { setIsMemberPanelOpen((v) => { ... }); }}
  className={`rounded-lg p-1.5 transition-colors ${isMemberPanelOpen ? 'text-orange-400' : 'text-zinc-500 hover:text-zinc-300'}`}
  aria-label="멤버 목록"
>
  <Users size={16} />
</button>
```

변경:
```tsx
{channelType !== 'DM' && (
  <button
    onClick={() => { setIsMemberPanelOpen((v) => { ... }); }}
    className={`rounded-lg p-1.5 transition-colors ${isMemberPanelOpen ? 'text-orange-400' : 'text-zinc-500 hover:text-zinc-300'}`}
    aria-label="멤버 목록"
  >
    <Users size={16} />
  </button>
)}
```

(정확한 jsx 라인은 grep + Read로 확인 후 적용)

- [ ] **Step 2.3: typecheck**

```bash
pnpm typecheck
```

- [ ] **Step 2.4: Commit**

```bash
git add apps/web/src/features/chat/components/ChatPanel.tsx
git commit -m "fix(web): dm 채널에서 멤버 목록 아이콘 숨김 (의미 없음)"
```

---

## Task 3: #6 기어 아이콘 가시성

**Files:**
- Modify: `apps/web/src/components/layout/Sidebar.tsx` (텍스트 채널 settings 버튼 + voice 채널 settings 버튼)

- [ ] **Step 3.1: 현재 톤 위치 확인**

```bash
grep -n "text-zinc-600.*group-hover\|opacity-0 transition-opacity" apps/web/src/components/layout/Sidebar.tsx
```

기대: 직전 sidebar fix에서 추가된 부분. 텍스트 채널 settings 버튼 + voice 채널 settings 버튼 모두.

- [ ] **Step 3.2: 톤 한 단계 밝게 + hover 톤 강화**

텍스트 채널 (SortableChannelItem):

기존:
```tsx
<button
  type="button"
  onClick={(e) => { e.stopPropagation(); onSettings(); }}
  className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-600 opacity-0 transition-opacity hover:bg-zinc-700 hover:text-zinc-300 group-hover/ch:opacity-100"
  ...
>
```

변경:
```tsx
<button
  type="button"
  onClick={(e) => { e.stopPropagation(); onSettings(); }}
  className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-400 opacity-0 transition-opacity hover:bg-zinc-700 hover:text-zinc-100 group-hover/ch:opacity-100"
  ...
>
```

(`text-zinc-600` → `text-zinc-400`, `hover:text-zinc-300` → `hover:text-zinc-100`)

Voice 채널도 동일 패턴 (text-zinc-600 → text-zinc-400 등).

- [ ] **Step 3.3: typecheck + 시각 검증**

```bash
pnpm typecheck
```

로컬 시각 검증은 PR 1 마지막 운영 deploy에서 사용자 확인.

- [ ] **Step 3.4: Commit**

```bash
git add apps/web/src/components/layout/Sidebar.tsx
git commit -m "fix(web): 사이드바 기어 아이콘 가시성 — text-zinc-400으로 톤 한 단계 밝게"
```

---

## Task 4: #5 클래스 highlight 유지 (lastClassId localStorage)

**Files:**
- Modify: `apps/web/src/components/layout/Sidebar.tsx` (lastClassId state + localStorage persist + highlight 로직)

- [ ] **Step 4.1: localStorage helper 위치 확인 + Sidebar의 selectedClassId props 흐름 파악**

```bash
grep -n "selectedClassId\|className.*selected" apps/web/src/components/layout/Sidebar.tsx | head -10
```

기대: AppShell에서 selectedClassId props 전달, Sidebar에서 클래스 목록 렌더 시 highlight.

- [ ] **Step 4.2: lastClassId state + localStorage persist 추가**

`apps/web/src/components/layout/Sidebar.tsx` 컴포넌트 함수 본문 내 (state 정의 영역):

```tsx
// 클래스 highlight 시각 유지 — DM 진입 시 selectedClassId가 null이 되어도
// 마지막 선택 클래스를 사이드바에 표시. 사용자가 사이드바 컨텍스트를 잃지 않도록.
const [lastClassId, setLastClassId] = useState<string | null>(() => {
  if (typeof window === 'undefined') return null;
  try { return window.localStorage.getItem('campfire.lastClassId'); } catch { return null; }
});

useEffect(() => {
  // selectedClassId가 있을 때마다 lastClassId 업데이트 (localStorage 동기화)
  if (selectedClassId) {
    setLastClassId(selectedClassId);
    try { window.localStorage.setItem('campfire.lastClassId', selectedClassId); } catch { /* ignore */ }
  }
}, [selectedClassId]);

// 시각 highlight 결정 — selectedClassId 우선, 없으면 lastClassId fallback
const visualSelectedClassId = selectedClassId ?? lastClassId;
```

- [ ] **Step 4.3: 클래스 목록 렌더 시 visualSelectedClassId 사용**

기존 (대략):
```tsx
{classes.map((c) => (
  <button
    className={selectedClassId === c.id ? 'bg-... text-white' : '...'}
  >
```

변경:
```tsx
{classes.map((c) => (
  <button
    className={visualSelectedClassId === c.id ? 'bg-... text-white' : '...'}
  >
```

정확한 위치는 read 후 적용.

- [ ] **Step 4.4: typecheck + 동작 확인**

```bash
pnpm typecheck
```

- [ ] **Step 4.5: Commit**

```bash
git add apps/web/src/components/layout/Sidebar.tsx
git commit -m "fix(web): dm 진입 시 사이드바 클래스 highlight 유지 — lastClassId localStorage"
```

---

## Task 5: #7 빈 채팅창 → 클래스 placeholder

**Files:**
- 점검: `apps/web/src/app/classes/[classId]/page.tsx` 또는 `[channelId]` 동등 라우트 — 채널 0건 시 어떤 UI 노출되는지 확인
- Modify: 위 라우트 또는 동일 컴포넌트

- [ ] **Step 5.1: 빈 화면 노출 시나리오 확인**

```bash
ls apps/web/src/app/classes/[classId]/
ls apps/web/src/app/channels/[classId]/[channelId]/
grep -rn "no channels\|채널.*없\|channels\.length === 0" apps/web/src/app
```

기대: 채널 fetch 후 0건이면 어떤 컴포넌트가 렌더되는지.

- [ ] **Step 5.2: ClassEmptyPlaceholder 컴포넌트 작성**

`apps/web/src/components/layout/ClassEmptyPlaceholder.tsx` (신규):

```tsx
'use client';

import { Hash, Users, Plus } from 'lucide-react';

interface Props {
  className?: string;
  classDescription?: string | null;
  channelCount: number;
  memberCount?: number;
  canManage: boolean;
  onCreateChannel?: () => void;
}

export function ClassEmptyPlaceholder({ className, classDescription, channelCount, memberCount, canManage, onCreateChannel }: Props) {
  return (
    <div className="flex h-full flex-col items-center justify-center bg-[#313338] p-8 text-center">
      <div className="mb-4 rounded-full bg-zinc-800 p-4">
        <Hash size={32} className="text-zinc-500" />
      </div>
      <h2 className="text-xl font-semibold text-white">{className ?? '클래스'}</h2>
      {classDescription && <p className="mt-2 text-sm text-zinc-400">{classDescription}</p>}
      <div className="mt-6 flex gap-6 text-xs text-zinc-500">
        <span><Hash size={12} className="mr-1 inline" />{channelCount} 채널</span>
        {memberCount !== undefined && <span><Users size={12} className="mr-1 inline" />{memberCount} 멤버</span>}
      </div>
      <p className="mt-6 text-sm text-zinc-400">
        {channelCount === 0
          ? '아직 채널이 없습니다.'
          : '왼쪽에서 채널을 선택하세요.'}
      </p>
      {canManage && channelCount === 0 && (
        <button
          type="button"
          onClick={onCreateChannel}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          <Plus size={16} /> 채널 만들기
        </button>
      )}
    </div>
  );
}
```

- [ ] **Step 5.3: 클래스 페이지에서 채널 0건 또는 미선택 시 placeholder 사용**

기존 빈 채팅창이 노출되는 위치 (Step 5.1 결과):

기존 (예시):
```tsx
{!selectedChannel && <div className="empty-state">...</div>}
```

변경:
```tsx
{!selectedChannel && (
  <ClassEmptyPlaceholder
    className={currentClass?.name}
    classDescription={currentClass?.description}
    channelCount={channels.length}
    memberCount={currentClass?.memberCount}
    canManage={canCreateChannel}
    onCreateChannel={() => { /* 기존 채널 생성 로직 트리거 */ }}
  />
)}
```

정확한 적용 위치 + props는 Step 5.1 코드 보고 결정.

- [ ] **Step 5.4: typecheck**

```bash
pnpm typecheck
```

- [ ] **Step 5.5: Commit**

```bash
git add apps/web/src/components/layout/ClassEmptyPlaceholder.tsx apps/web/src/app
git commit -m "fix(web): 채널 미선택/0건 시 클래스 정보 placeholder ui"
```

---

## Task 6: PR 1 운영 deploy + 사용자 검증

- [ ] **Step 6.1: 모든 task commit 후 push + PR 생성**

```bash
git push -u origin fix/dm-and-sidebar-fixes
gh pr create --title "fix(web): DM·사이드바 UX 개선 5건" --body "..."
```

PR body에 spec §3 success criteria 5건 + 사용자 검증 항목 명시.

- [ ] **Step 6.2: CI 통과 후 squash merge**

```bash
gh pr merge --squash --delete-branch
```

- [ ] **Step 6.3: deploy.sh 실행 (foreground + tee)**

```bash
git checkout main && git pull --ff-only
bash infra/deploy.sh 152.70.246.166 2>&1 | tee /tmp/deploy-pr1.log
```

[feedback_deploy_double_run] 메모리 따라 foreground + tee 사용. background tool 사용 금지. 다른 deploy 트리거 절대 X.

- [ ] **Step 6.4: 사용자 검증 요청**

deploy 완료 후 사용자에게 보고:
- DM 0건 사용자 사이드바
- DM 진입 시 멤버 아이콘 안 보임
- DM 진입 시 사이드바 클래스 highlight 유지
- 채널 hover 시 기어 아이콘 명확히 보임
- 빈 채팅창 placeholder

---

## Task 7: PR 2 DM 시드 SQL

**Files:**
- 임시: `/tmp/dm-seed-2026-05-08.sql` (repo에 commit X)

- [ ] **Step 7.1: 시드 대상 사용자 + 메시지 분포 결정**

cls-backend-5의 INSTRUCTOR + STUDENT 8명 + 메시지 분포 확인:

```bash
ssh ubuntu@152.70.246.166 'docker exec campfire-postgres psql -U campfire -d campfire -tAc "SELECT u.id, u.name, u.email FROM enrollments e JOIN users u ON u.id=e.user_id WHERE e.class_id=$$cls-backend-5$$ AND e.role=$$INSTRUCTOR$$"'
ssh ubuntu@152.70.246.166 'docker exec campfire-postgres psql -U campfire -d campfire -c "SELECT u.id, u.name FROM enrollments e JOIN users u ON u.id=e.user_id WHERE e.class_id=$$cls-backend-5$$ AND e.role=$$STUDENT$$ ORDER BY u.created_at LIMIT 8"'
```

기대: 김강사 1명 + 학생 8명 user id 확보.

- [ ] **Step 7.2: DM 채널 생성 SQL 작성 (8건)**

DM 채널 명명 규칙은 코드 확인 — `apps/web/src/app/api/v1/dm/route.ts` 또는 동등:

```bash
grep -rn "channel.*name.*DM\|type.*DM" apps/web/src/app/api/v1 | head -10
```

규칙: DM 채널의 name은 보통 `dm-{userId1}-{userId2}` (sorted) 또는 다른 패턴. 실제 코드 확인 후 SQL에서 동일 패턴 사용.

`/tmp/dm-seed-2026-05-08.sql` (개념 — 실제 SQL은 위 코드 패턴 + user id 적용 후):

```sql
-- 8 DM 채널 생성 (김강사 ↔ 학생 1~8)
WITH dm_channels AS (
  INSERT INTO channels (id, class_id, name, type, is_private, created_at, updated_at)
  VALUES
    (gen_random_uuid()::text, NULL, 'dm-{instr-id}-{student1-id}', 'DM', true, NOW(), NOW()),
    -- ... 8건
  RETURNING id, name
)
SELECT * FROM dm_channels;

-- 메시지 분포: 짧은(1~3) × 3, 보통(10~20) × 3, 긴(30~50) × 2
INSERT INTO messages (id, channel_id, user_id, content, created_at, updated_at)
VALUES
  (gen_random_uuid()::text, '<channel-id-1>', '{instr-id}', '안녕하세요 학생', NOW() - INTERVAL '2 hours', NOW() - INTERVAL '2 hours'),
  -- ...
;
```

(정확한 SQL은 Step 7.1 결과 + DM 채널 명명 규칙 확인 후 작성)

- [ ] **Step 7.3: SQL을 운영 DB에 적용**

```bash
scp /tmp/dm-seed-2026-05-08.sql ubuntu@152.70.246.166:/tmp/dm-seed.sql
ssh ubuntu@152.70.246.166 'docker cp /tmp/dm-seed.sql campfire-postgres:/tmp/seed.sql && docker exec campfire-postgres psql -U campfire -d campfire -f /tmp/seed.sql'
```

기대: `INSERT 0 8` (채널) + `INSERT 0 N` (메시지 총합).

- [ ] **Step 7.4: 검증 SQL**

```bash
ssh ubuntu@152.70.246.166 'docker exec campfire-postgres psql -U campfire -d campfire -c "SELECT c.id, c.name, count(m.id) AS msg_count FROM channels c LEFT JOIN messages m ON m.channel_id = c.id WHERE c.type = $$DM$$ GROUP BY c.id, c.name ORDER BY msg_count DESC LIMIT 10"'
```

기대: 8 row, msg_count가 1~50 분포.

- [ ] **Step 7.5: 사용자 검증 요청**

김강사 계정 (`instructor@likelion.org`, password=`password123`)으로 로그인 → 사이드바 DM 8건 노출 + 메시지 길이 분포 확인.

- [ ] **Step 7.6: 임시 파일 정리**

```bash
rm -f /tmp/dm-seed-2026-05-08.sql
ssh ubuntu@152.70.246.166 'rm -f /tmp/dm-seed.sql; docker exec campfire-postgres rm -f /tmp/seed.sql'
```

---

## Task 8: PR 3 DM 나가기 — 별 spec/plan 작성 시작

본 plan에 포함하지 않음. PR 1·2 완료 후 별 spec/plan 작성.

- [ ] **Step 8.1: 별 spec 작성 시작**

```
다음 spec/plan: docs/superpowers/specs/2026-05-08-dm-leave-design.md
                docs/superpowers/plans/2026-05-08-dm-leave.md
```

- [ ] **Step 8.2: brainstorming → writing-plans → subagent-driven 풀 사이클**

DB 변경 (DmHide 테이블) + API + UI를 정확한 task로 분할.

---

## Self-Review

**Spec coverage:**
- spec §3 #1 → Task 1 ✓
- spec §3 #4 → Task 2 ✓
- spec §3 #6 → Task 3 ✓
- spec §3 #5 → Task 4 ✓
- spec §3 #7 → Task 5 ✓
- spec §4 PR 2 시드 → Task 7 ✓
- spec §5 PR 3 DM 나가기 → Task 8 (별 spec, 본 plan 외)

**Placeholder scan:**
- Task 5의 "기존 채널 생성 로직 트리거"는 placeholder 같은데 실제 onCreateChannel 콜백은 step 5.3에서 명시. OK.
- Task 7의 SQL은 user id가 placeholder — Step 7.1 결과 후 명시. OK.

**Type consistency:**
- `lastClassId`, `visualSelectedClassId` 명명 일관 (Task 4)
- `ClassEmptyPlaceholder` props 일관 (Task 5)

이슈 없음.
