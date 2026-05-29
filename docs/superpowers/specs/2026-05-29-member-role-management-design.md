# 멤버 역할 관리 고도화 설계

- 날짜: 2026-05-29
- 상태: 승인됨 (브레인스토밍 완료)
- 범위: 클래스 설정(`ClassSettingsModal`) 멤버 탭의 역할 변경 기능

## 배경 / 문제

설정 모달 멤버 탭의 역할 변경은 현재 **수강생↔멘토 토글 버튼**만 제공한다. API(`PATCH /members/[userId]/role`)도 `ALLOWED_TARGET_ROLES = {STUDENT, MENTOR}`로 하드코딩되어 있다.

요구사항: **ADMIN·매니저**가 다른 사용자의 역할을 5종(강사·보조강사·매니저·멘토·수강생) 사이에서 변경할 수 있어야 하며, UI/UX도 정돈한다.

추가로 현재 역할 변경 로직이 두 라우트로 갈라져 있다:

- `PATCH /api/v1/classes/[classId]/members/[userId]/role` — STUDENT/MENTOR만, 권한상승 검사 없음 (UI가 사용 중)
- `PATCH /api/v1/classes/[classId]/members` — 5역할 + 권한상승 방지 로직 보유

이 발산을 단일 권한 규칙 함수로 수렴시킨다.

## 결정 사항 (브레인스토밍)

1. **권한 범위**: ADMIN은 5역할 전부 부여 가능(매니저 포함). 매니저는 **매니저 미만(강사·보조강사·멘토·수강생)만** 변경 가능 — 다른 사용자를 매니저로 임명하거나 다른 매니저를 변경하는 것은 ADMIN 전용. (기존 권한상승 방지 설계 유지)
2. **UI**: 역할 배지 클릭 → 드롭다운(아이콘+라벨 목록). 2단계에서 만든 `PortalPopover` 재사용.
3. **적용 방식**: 즉시 적용 + 토스트 (Discord/Slack 방식). 확인 다이얼로그 없음.
4. **API 정리**: 접근법 A — 권한 규칙을 `packages/shared`의 단일 함수로 두고 UI·API가 공유.

## 권한 규칙 (단일 진실 공급원)

`packages/shared/src/role-presentation.ts`에 추가:

```ts
export function getAssignableRoles(params: {
  isAdmin: boolean;
  actorRole: string | undefined | null; // actor의 해당 클래스 Enrollment.role
  targetRole: string | undefined | null; // 대상의 현재 역할
  isSelf: boolean;                        // actor === target 여부
}): ClassRole[];
```

진실표:

| 조건 | 반환 (부여 가능 역할) |
|---|---|
| `isSelf` | `[]` — 자기 자신의 역할은 변경 불가 |
| `isAdmin` | `['INSTRUCTOR','ASSISTANT','MANAGER','MENTOR','STUDENT']` 전부 |
| 매니저(`isManagementRole(actorRole)`) + 대상이 매니저(`isManagementRole(targetRole)`) | `[]` — 다른 매니저 변경 불가 |
| 매니저 + 대상이 매니저 아님 | `['INSTRUCTOR','ASSISTANT','MENTOR','STUDENT']` (MANAGER 제외) |
| 그 외 | `[]` — 권한 없음 |

규칙 우선순위: `isSelf` → `isAdmin` → 매니저 → 권한 없음.

이 함수를 **UI(드롭다운 선택지 렌더)와 API(검증)가 모두** 호출 → "화면엔 보이는데 저장은 거부됨" 류의 불일치가 구조적으로 불가능.

참고: `INSTRUCTOR`는 `ROLE_ORDER`상 최상위(0)이지만 관리역할(`MANAGEMENT_ROLES`)이 아니므로 매니저가 부여/변경 가능하다. 이는 의도된 동작이다(강사=라이브 모더레이터지 클래스 관리자 아님).

## 백엔드 API

`PATCH /api/v1/classes/[classId]/members/[userId]/role` 변경:

- 본문 `role`을 `RoleSchema`(zod)로 검증.
- 인증(`auth()`) 필수. `isAdmin = session.user.role === 'ADMIN'`.
- 대상 `Enrollment` 조회 → 없으면 404.
- actor의 해당 클래스 `Enrollment.role` 조회(ADMIN이면 enrollment 없어도 됨).
- `isSelf = userId === session.user.id`.
- `getAssignableRoles({ isAdmin, actorRole, targetRole: target.role, isSelf })`에 **새 역할이 포함될 때만** 통과, 아니면 **403**.
- 통과 시 `enrollment.update({ role })`, 200 + `{ enrollment: { userId, classId, role } }`.
- 기존 하드코딩(`ALLOWED_TARGET_ROLES`)·개별 self/관리역할 if문은 `getAssignableRoles`로 흡수.

## 프론트엔드 (`ClassSettingsModal/tabs/MembersTab.tsx`)

- 기존 수강생↔멘토 토글 버튼 삭제.
- 역할 배지를 버튼으로 만들고 클릭 시 `PortalPopover` 드롭다운 표시.
- 드롭다운 항목 = `getAssignableRoles(...)` 결과를 `ROLE_ICONS`(`apps/web/src/lib/role-presentation.tsx`) + `ROLE_LABELS`(`@campfire/shared`)로 렌더. 현재 역할에는 ✓ 표시(선택 시 no-op).
- `getAssignableRoles(...)` 가 빈 배열이면 배지는 정적(클릭 불가).
- 역할 선택 즉시: 낙관적 업데이트(로컬 멤버 목록 즉시 반영) → `PATCH` 호출 → 성공 토스트 / 실패 시 이전 역할로 롤백 + 에러 토스트. 행 단위 pending 잠금.
- **viewerRole 채우기**: 현재 `viewerRole` prop이 undefined로 들어와 `isAdmin`에만 의존. 매니저(비-admin)가 동작하려면 actor의 클래스 역할이 필요 → 멤버 목록(GET 응답)에서 `session.user.id`와 일치하는 enrollment를 찾아 `viewerRole`을 채운다.
- 접근성: `aria-haspopup="menu"`, `aria-expanded`. ESC·배경 클릭 닫기는 `PortalPopover`가 처리.

`ClassSettingsModal/_lib.ts`의 `canManageMember(...)`는 `getAssignableRoles(...).length > 0`으로 대체하거나 그 위에서 재정의(중복 제거).

## 엣지 케이스 / 에러처리

- 매니저가 강사를 강등하는 것은 허용(강사는 관리역할 아님).
- 마지막 매니저/강사 제거 가드는 넣지 않음(YAGNI — 전역 ADMIN이 항상 복구 가능).
- API 실패(403/404/네트워크): 낙관적 변경 롤백 + 토스트.
- BOT 글로벌 역할 등 특수 계정은 별도 처리하지 않음(기존 동작 유지).

## 테스트

- `getAssignableRoles` 단위 테스트: 진실표 전 케이스(self / admin / 매니저→매니저 차단 / 매니저→비매니저 / 권한없음).
- API route 권한 테스트(`route.test.ts`): admin 5역할 허용, 매니저 매니저부여 차단·매니저변경 차단, self 차단, 무효 역할 400, 대상 없음 404.
- (선택) `MembersTab` 드롭다운 렌더/선택 동작 테스트.

## 터치 파일

- `packages/shared/src/role-presentation.ts` (+ 단위 테스트)
- `apps/web/src/app/api/v1/classes/[classId]/members/[userId]/role/route.ts` (+ `route.test.ts`)
- `apps/web/src/components/ui/ClassSettingsModal/tabs/MembersTab.tsx`
- `apps/web/src/components/ui/ClassSettingsModal/_lib.ts`
- `apps/web/src/components/ui/PortalPopover.tsx` (재사용, 수정 없음)

## 비범위 (Out of scope)

- 역할 변경 시 대상 사용자 알림/이메일.
- 변경 이력(audit log).
- `/members` PATCH 라우트 통합/폐기(이번엔 `/role` 라우트만 정비; 통합은 후속 백로그).
