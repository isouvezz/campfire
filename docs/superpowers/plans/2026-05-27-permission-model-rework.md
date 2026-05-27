# 권한 모델 재구성 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 매니저를 클래스 최상위 권한으로, 강사/보조강사는 멘토/수강생 수준으로 낮추되 라이브 룸(강의·보이스·라운지) 모더레이션은 유지하고, 채팅 멤버목록 표시 순서는 불변으로 둔다.

**Architecture:** `isManagementRole`을 MANAGER 단독으로 재정의해 대부분의 호출처(클래스 관리·접근·개인정보)가 자동으로 MANAGER 전용이 되게 하고, 라이브 룸 모더레이션 표면만 신규 `isLectureModerator`(INSTRUCTOR·ASSISTANT·MANAGER)로 교체한다. 출석(출입기록)은 별도 prop으로 분리해 MANAGER 유지. `ROLE_ORDER`(표시)는 변경하지 않는다.

**Tech Stack:** TypeScript, Zod, Prisma, Next.js API routes, Socket.io, vitest.

**Spec:** `docs/superpowers/specs/2026-05-27-permission-model-rework-design.md`

**중요 — 호출처 분류 (전수):**
- **LECTURE (→ `isLectureModerator`)**: `apps/api/src/socket/breakout-handler.ts:61`, `apps/api/src/socket/video-handler.ts:22`, `apps/web/src/app/api/v1/livekit/mute-all/route.ts:24`, `livekit/remove-all/route.ts:30`, `livekit/participant/_auth.ts:7,63`, `packages/shared/src/permissions/lounge-powers.ts:10`, `apps/web/src/features/video/components/VideoPanel.tsx:33`, `apps/web/src/components/layout/AppShell.tsx:883`(보이스 showRecording).
- **ATTENDANCE 분리**: VideoPanel→VideoRoom에 `canViewAttendance`(= `isManagementRole`) 신규 prop. `lecture-attendance` 라우트는 코드 변경 없음(KEEP).
- **KEEP (코드 변경 없음, 재정의로 자동 MANAGER화)**: 위 LECTURE 외 모든 `isManagementRole`/`MANAGEMENT_ROLES` 호출처 (채널 CRUD·공지·핀·멤버관리·설정·activity/capture·daily-popup·auto-messages·branding·channel-categories·leave·lounge-config/map/audit·voice 접근·channel-access·pin-powers·mention fanout·accessible-channels 등). **이 파일들은 건드리지 않는다.**

---

### Task 1: 역할 헬퍼 재정의 + isLectureModerator 신설

**Files:**
- Modify: `packages/shared/src/role-presentation.ts`
- Modify: `packages/shared/src/contracts/index.ts` (re-export)
- Test: `packages/shared/src/__tests__/role-presentation.test.ts`

- [ ] **Step 1: role-presentation.ts 변경** — `MANAGEMENT_ROLES`를 MANAGER 단독으로, `isLectureModerator` 추가. `ROLE_ORDER`·`ROLE_LABELS`는 그대로 둔다.

`MANAGEMENT_ROLES`/`isManagementRole` 블록을 아래로 교체(기존 `isManagementRole` 함수 본문은 유지, 배열만 변경):

```ts
// 클래스 관리 권한(채널·설정·멤버·핀·공지·출결 등)은 매니저 단독. (2026-05-27 권한 재정의)
export const MANAGEMENT_ROLES = ['MANAGER'] as const;
export type ManagementRole = typeof MANAGEMENT_ROLES[number];

export function isManagementRole(role: string | undefined | null): boolean {
  if (!role) return false;
  return (MANAGEMENT_ROLES as readonly string[]).includes(role);
}

// 라이브 룸 모더레이션(강의·보이스·라운지: 조감·음소거·내보내기·손들기·메가폰 등)은
// 강사·보조강사·매니저. 표시 순서(ROLE_ORDER)·관리 권한(MANAGEMENT_ROLES)과 별개.
export const LECTURE_MODERATOR_ROLES = ['INSTRUCTOR', 'ASSISTANT', 'MANAGER'] as const;
export type LectureModeratorRole = typeof LECTURE_MODERATOR_ROLES[number];

export function isLectureModerator(role: string | undefined | null): boolean {
  if (!role) return false;
  return (LECTURE_MODERATOR_ROLES as readonly string[]).includes(role);
}
```

- [ ] **Step 2: contracts/index.ts re-export 추가**

`export { ROLE_LABELS, ROLE_ORDER, MANAGEMENT_ROLES, RoleSchema, isManagementRole, getRoleLabel } from '../role-presentation';` 줄을 아래로 교체:

```ts
export { ROLE_LABELS, ROLE_ORDER, MANAGEMENT_ROLES, LECTURE_MODERATOR_ROLES, RoleSchema, isManagementRole, isLectureModerator, getRoleLabel } from '../role-presentation';
export type { ClassRole, ManagementRole, LectureModeratorRole } from '../role-presentation';
```
(기존 `export type { ClassRole, ManagementRole }` 줄이 있으면 위 한 줄로 합치고 중복 제거.)

- [ ] **Step 3: role-presentation.test.ts 갱신/작성** — 새 의미 검증. 기존 테스트에 isManagementRole이 INSTRUCTOR=true를 기대하는 케이스가 있으면 교체.

```ts
import { describe, it, expect } from 'vitest';
import { isManagementRole, isLectureModerator, ROLE_ORDER } from '../role-presentation';

describe('isManagementRole — MANAGER 단독', () => {
  it.each([
    ['MANAGER', true],
    ['INSTRUCTOR', false],
    ['ASSISTANT', false],
    ['MENTOR', false],
    ['STUDENT', false],
    [undefined, false],
  ])('%s → %s', (role, expected) => {
    expect(isManagementRole(role as string | undefined)).toBe(expected);
  });
});

describe('isLectureModerator — 강사·보조·매니저', () => {
  it.each([
    ['INSTRUCTOR', true],
    ['ASSISTANT', true],
    ['MANAGER', true],
    ['MENTOR', false],
    ['STUDENT', false],
    [undefined, false],
  ])('%s → %s', (role, expected) => {
    expect(isLectureModerator(role as string | undefined)).toBe(expected);
  });
});

describe('ROLE_ORDER — 표시 순서 불변', () => {
  it('강사>보조>매니저>멘토>수강생 순', () => {
    expect(ROLE_ORDER).toEqual({ INSTRUCTOR: 0, ASSISTANT: 1, MANAGER: 2, MENTOR: 3, STUDENT: 4 });
  });
});
```

- [ ] **Step 4: shared 테스트 실행**

Run: `pnpm --filter @campfire/shared test role-presentation`
Expected: PASS. (주의: 이 변경으로 `pin-powers.test.ts`·`lounge-powers.test.ts`·일부 web route 테스트가 RED가 됨 — 각각 Task 2·5에서 수정. Task 1 단독 green 기준은 role-presentation.test.)

- [ ] **Step 5: 커밋**

```bash
git add packages/shared/src/role-presentation.ts packages/shared/src/contracts/index.ts packages/shared/src/__tests__/role-presentation.test.ts
git commit -m "feat(shared): 권한 재정의 — isManagementRole 매니저 단독 + isLectureModerator 신설"
```

---

### Task 2: 라운지 권한도구 → isLectureModerator

**Files:**
- Modify: `packages/shared/src/permissions/lounge-powers.ts`
- Test: `packages/shared/src/permissions/lounge-powers.test.ts`

- [ ] **Step 1: lounge-powers.test.ts 기대값 갱신 (실패 먼저)** — 강사/보조강사 = 권한도구 사용 가능, 멘토/수강생 = 불가로. 파일 내 INSTRUCTOR/ASSISTANT 기대를 true 유지, MENTOR/STUDENT false 유지, 그리고 함수 의미를 isLectureModerator 기준으로 케이스 정리:

```ts
import { describe, it, expect } from 'vitest';
import { canUseLoungePowerTools } from './lounge-powers';

describe('canUseLoungePowerTools — 라이브 룸 모더레이터(강사·보조·매니저)+ADMIN', () => {
  it.each([
    ['INSTRUCTOR', true],
    ['ASSISTANT', true],
    ['MANAGER', true],
    ['ADMIN', true],
    ['MENTOR', false],
    ['STUDENT', false],
    [null, false],
  ])('%s → %s', (role, expected) => {
    expect(canUseLoungePowerTools(role as string | null)).toBe(expected);
  });
});
```

- [ ] **Step 2: 테스트 실행 → 실패 확인**

Run: `pnpm --filter @campfire/shared test lounge-powers`
Expected: FAIL (현재 INSTRUCTOR가 isManagementRole=false라 false 반환 → 기대 true와 불일치).

- [ ] **Step 3: lounge-powers.ts 구현** — `isManagementRole` → `isLectureModerator`:

```ts
import { isLectureModerator } from '../role-presentation';

/**
 * 라운지 권한도구(메가폰·조감·zoom out·영역 청취·텔레포트) 사용 가능 여부.
 * 라이브 룸 모더레이터(강사·보조강사·매니저) + ADMIN.
 */
export function canUseLoungePowerTools(role: string | null | undefined): boolean {
  if (!role) return false;
  if (role === 'ADMIN') return true;
  return isLectureModerator(role);
}
```

- [ ] **Step 4: 테스트 실행 → 통과**

Run: `pnpm --filter @campfire/shared test lounge-powers`
Expected: PASS.

- [ ] **Step 5: 커밋**

```bash
git add packages/shared/src/permissions/lounge-powers.ts packages/shared/src/permissions/lounge-powers.test.ts
git commit -m "feat(shared): 라운지 권한도구를 라이브 모더레이터 기준으로 (isLectureModerator)"
```

---

### Task 3: 강의 모더레이션 서버 게이트 → isLectureModerator

**Files:**
- Modify: `apps/web/src/app/api/v1/livekit/mute-all/route.ts`
- Modify: `apps/web/src/app/api/v1/livekit/remove-all/route.ts`
- Modify: `apps/web/src/app/api/v1/livekit/participant/_auth.ts`
- Modify: `apps/api/src/socket/breakout-handler.ts`
- Modify: `apps/api/src/socket/video-handler.ts`

각 파일에서 `isManagementRole` import를 `isLectureModerator`로 바꾸고(또는 둘 다 import) 해당 게이트만 교체. **다른 로직/줄은 변경 금지.**

- [ ] **Step 1: mute-all/route.ts** — line 24 `const isInstructor = isManagementRole(enrollment?.role);` → `isLectureModerator`. import 교체.

```ts
// import 줄: isManagementRole → isLectureModerator
import { isLectureModerator } from '@campfire/shared';
// ...
const isInstructor = isLectureModerator(enrollment?.role);
```

- [ ] **Step 2: remove-all/route.ts** — line 30 동일 변경(`isManagementRole` → `isLectureModerator`, import 교체).

- [ ] **Step 3: participant/_auth.ts** — line 7 actor 게이트, line 63 target 보호 둘 다 `isManagementRole` → `isLectureModerator`. import 교체.

```ts
import { isLectureModerator } from '@campfire/shared';
// line 7:
const isInstructor = isLectureModerator(enrollment?.role);
// line 63 (대상이 모더레이터면 강제 음소거/내보내기 불가):
if (isLectureModerator(targetRole)) { /* 기존 분기 본문 유지 */ }
```

- [ ] **Step 4: breakout-handler.ts** — line 61 `(!isManagementRole(enrollment.role) && socket.user.role !== 'ADMIN')` → `(!isLectureModerator(enrollment.role) && socket.user.role !== 'ADMIN')`. import 교체.

- [ ] **Step 5: video-handler.ts** — line 22 `return requireManagement ? isManagementRole(e.role) : true;` → `isLectureModerator`. import 교체.

```ts
import { isLectureModerator } from '@campfire/shared';
// ...
return requireManagement ? isLectureModerator(e.role) : true;
```

- [ ] **Step 6: typecheck + 커밋**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/api typecheck`
Expected: exit 0.
```bash
git add apps/web/src/app/api/v1/livekit/mute-all/route.ts apps/web/src/app/api/v1/livekit/remove-all/route.ts apps/web/src/app/api/v1/livekit/participant/_auth.ts apps/api/src/socket/breakout-handler.ts apps/api/src/socket/video-handler.ts
git commit -m "feat: 강의 모더레이션 서버 게이트를 isLectureModerator로 (음소거·내보내기·breakout·hand)"
```

---

### Task 4: 화상/보이스 UI 모더레이터 플래그 + 출석 분리

**Files:**
- Modify: `apps/web/src/features/video/components/VideoPanel.tsx`
- Modify: `apps/web/src/features/video/components/VideoRoom.tsx`
- Modify: `apps/web/src/components/layout/AppShell.tsx`

- [ ] **Step 1: VideoPanel.tsx** — 모더레이터 플래그를 `isLectureModerator`로, 출석용 `canViewAttendance`(= `isManagementRole`) 분리해 VideoRoom에 전달.

line 7 import에 둘 다 포함:
```ts
import { isLectureModerator, isManagementRole } from '@campfire/shared';
```
line 33 교체 + 출석 플래그 추가:
```ts
const isLectureMod = isLectureModerator(currentClassRole);
const canViewAttendance = isManagementRole(currentClassRole);
```
line 62 breakout self-select 분기의 `!isInstructor` → `!isLectureMod`.
line 100 `showRecording={isInstructor && connection.recordingEnabled}` → `showRecording={isLectureMod && connection.recordingEnabled}` 로 바꾸고, VideoRoom에 `canViewAttendance={canViewAttendance}` prop 추가 전달.
(`isInstructor`로 참조되던 다른 곳이 있으면 전부 `isLectureMod`로. grep으로 확인: `grep -n isInstructor apps/web/src/features/video/components/VideoPanel.tsx`.)

- [ ] **Step 2: VideoRoom.tsx** — `canViewAttendance` prop을 받아 출석 버튼 게이팅을 `showRecording` 대신 이걸로.

VideoRoomProps 및 내부 컴포넌트 props에 `canViewAttendance?: boolean` 추가. line 613 부근:
```ts
// 기존: onOpenAttendance={showRecording && classId ? () => setAttendanceOpen(true) : undefined}
onOpenAttendance={canViewAttendance && classId ? () => setAttendanceOpen(true) : undefined}
```
`showRecording`은 손들기패널·조감·음소거·내보내기 등 라이브 도구에 계속 사용(변경 없음). `canViewAttendance`를 VideoRoom → VideoControlBar/MoreActionsMenu의 출석 항목까지 전달(현재 `onOpenAttendance`만 출석 트리거이므로 그 게이트만 교체).

- [ ] **Step 3: AppShell.tsx** — line 883 보이스 패널 showRecording을 `isLectureModerator`로:

line 32 import에 `isLectureModerator` 추가(이미 `isManagementRole` import 중).
```ts
import { isManagementRole, isLectureModerator } from '@campfire/shared';
```
line 883:
```ts
showRecording={isLectureModerator(currentClassRole) || session?.user?.role === 'ADMIN'}
```
(line 674·790의 `isManagementRole(currentClassRole)`은 채팅/채널 관리용 canManage이므로 **변경 금지** = MANAGER 유지.)

- [ ] **Step 4: typecheck + 커밋**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0.
```bash
git add apps/web/src/features/video/components/VideoPanel.tsx apps/web/src/features/video/components/VideoRoom.tsx apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(web): 화상/보이스 모더레이터 플래그 isLectureModerator + 출석은 매니저(canViewAttendance) 분리"
```

---

### Task 5: 깨진 KEEP-site 테스트를 MANAGER 전용 기대로 갱신

**배경:** Task 1의 재정의로 INSTRUCTOR/ASSISTANT가 management 권한을 잃어, 아래 테스트들이 "강사가 관리 가능"을 기대해 RED가 됨. 기대값을 **MANAGER만 가능**으로 갱신(코드는 변경 없음 — KEEP sites라 이미 올바름).

**Files (기대값 갱신):**
- `packages/shared/src/permissions/pin-powers.test.ts`
- `apps/web/src/app/api/v1/messages/[messageId]/pin/__tests__/route.test.ts`
- `apps/web/src/app/api/v1/classes/[classId]/lounge-chat/__tests__/route.test.ts`
- `apps/web/src/app/api/v1/classes/[classId]/channel-categories/route.test.ts`
- `apps/web/src/app/api/v1/channel-categories/[id]/route.test.ts`
- `apps/web/src/app/api/v1/channels/[channelId]/route.test.ts`
- `apps/web/src/app/api/v1/channels/[channelId]/read/__tests__/route.test.ts`
- `apps/web/src/features/chat/components/_lib.test.ts`
- `apps/web/src/components/ui/ClassSettingsModal/_lib.test.ts` (canManageMember/canEditClassSettings: INSTRUCTOR 기대 갱신)

- [ ] **Step 1: 깨진 테스트 식별**

Run: `pnpm --filter @campfire/shared test 2>&1 | tail -30; pnpm --filter @campfire/web test 2>&1 | grep -E "FAIL|✗|failed" | head -40`
Expected: 위 파일들의 management-gate 케이스 실패 목록.

- [ ] **Step 2: 기대값 갱신** — 각 실패 케이스에서 `INSTRUCTOR`/`ASSISTANT`로 "관리 가능(true/200/허용)"을 기대하던 것을 **MANAGER/ADMIN만 허용, INSTRUCTOR/ASSISTANT는 불가(false/403)** 로 변경. 예시(pin-powers.test.ts):

```ts
import { canManagePins } from './pin-powers';
describe('canManagePins — 매니저 전용 (globalRole ADMIN 예외 유지)', () => {
  it.each([
    ['MANAGER', true],
    ['INSTRUCTOR', false],
    ['ASSISTANT', false],
    ['MENTOR', false],
    ['STUDENT', false],
  ])('%s → %s', (role, expected) => {
    expect(canManagePins(role as string)).toBe(expected);
  });
  it('globalRole ADMIN은 허용(기존 시그니처 유지)', () => {
    expect(canManagePins('STUDENT', 'ADMIN')).toBe(true);
  });
});
```
(주의: `canManagePins(role, globalRole?)`의 ADMIN 분기가 globalRole로 처리되는지 실제 파일 확인 후 케이스 조정.)
route 테스트는 INSTRUCTOR enrollment로 200을 기대하던 케이스를 403으로, 또는 테스트의 actor role을 MANAGER로 교체(테스트 의도가 "관리자 동작 확인"이면 MANAGER로 교체가 적절). chat `_lib.test.ts`·`ClassSettingsModal/_lib.test.ts`의 canManage/canEdit 케이스도 INSTRUCTOR→false, MANAGER→true로.

- [ ] **Step 3: 테스트 실행 → 통과**

Run: `pnpm --filter @campfire/shared test && pnpm --filter @campfire/web test`
Expected: 전부 PASS (실서버 필요한 `__tests__/api/*.test.ts`의 fetch-failed는 환경 문제로 무관 — 기존과 동일).

- [ ] **Step 4: 커밋**

```bash
git add -A
git commit -m "test: 권한 재정의 반영 — 관리 게이트 기대값 매니저 전용으로 갱신"
```

---

### Task 6: 전수 감사 + 검증

**Files:** 없음 (감사·검증)

- [ ] **Step 1: 라이브 모더레이션 표면 누락 감사** — 강의/보이스/라운지 모더레이션 경로에 `isManagementRole`이 남아있지 않은지(= 강사가 강의진행 못 하는 회귀) 확인.

Run:
```bash
grep -rn "isManagementRole" apps/api/src/socket apps/web/src/app/api/v1/livekit apps/web/src/features/video apps/web/src/features/voice --include="*.ts" --include="*.tsx" | grep -v test
```
Expected: 출력 없음(전부 isLectureModerator로 전환됨). 남아있으면 LECTURE 누락 — Task 3/4로 복귀.

- [ ] **Step 2: KEEP-site 무변경 확인** — 클래스 관리 경로는 여전히 `isManagementRole`(MANAGER)인지 스폿 체크.

Run:
```bash
grep -rn "isManagementRole" apps/web/src/app/api/v1/classes/[classId]/settings apps/web/src/app/api/v1/channels --include="*.ts" | grep -v test | head
```
Expected: `isManagementRole` 유지(변경되지 않음).

- [ ] **Step 3: 멤버목록 표시 순서 불변 확인**

Run: `pnpm --filter @campfire/web exec vitest run src/features/chat/components/_lib.test.ts`
Expected: ROLE_ORDER 기반 정렬 테스트 PASS (강사>보조>매니저>멘토>수강생 불변).

- [ ] **Step 4: 전체 검증**

Run: `pnpm verify`
Expected: lint·typecheck·test 전부 통과(실서버 통합테스트 fetch-failed 제외).

- [ ] **Step 5: 수동 권한 매트릭스 (배포 후 런타임, 별도)** — 배포 시 chrome-devtools로: MANAGER=클래스설정/멤버관리/출입기록 가능, INSTRUCTOR=불가하되 강의 조감/음소거/내보내기/breakout 가능·출입기록 불가, STUDENT=둘 다 불가, 멤버목록 순서 강사 최상단. (배포는 사용자 요청 시.)

---

## 자체 검토 메모 (작성자)

- **Spec 커버리지**: isManagementRole 재정의=Task1, isLectureModerator=Task1, 라운지=Task2, 강의/보이스 서버 게이트=Task3, UI+출석분리=Task4, ROLE_ORDER 불변=Task1/6, 테스트 갱신=Task5, 감사=Task6. 누락 없음.
- **타입 일관성**: `isLectureModerator`·`MANAGEMENT_ROLES`·`LECTURE_MODERATOR_ROLES`·`canViewAttendance` 시그니처가 Task1 정의와 Task3/4 사용에서 일치.
- **RED 윈도우**: Task1~5 사이 일부 테스트 RED. Task5에서 전부 green, Task6에서 `pnpm verify` 최종 확인. subagent-driven 시 각 태스크는 해당 범위 테스트로 판정하고, 최종 green은 Task6.
- **함정**: commitlint subject 대문자 라틴 시작 거부(걸리면 한글). 서버·클라 게이트 동시 교체 필수(권한 우회 방지) — Task3(서버)+Task4(UI) 쌍으로.
