# Spec: 역할(ClassRole) 체계 5종으로 확장 + 아이콘 교체

- **Date**: 2026-05-08
- **Status**: Approved (브레인스토밍 합의)
- **Owner**: AI 에이전트 (Claude)
- **Reviewers**: 재헌
- **Related**: ADR-002 인증·인가, ADR-006 화면 공유 권한 (영향 없음)

## 1. Why

기존 클래스 내 역할이 `INSTRUCTOR` / `TA` / `STUDENT` 3종이었으나, 운영 시 다음 역할 구분이 필요:

- 매니저 (관리 행정 담당)
- 멘토 (질문 응답 등 일반 권한이지만 학생과 구분되는 위상)
- 보조강사 (강사 보조 — 기존 TA 의미 계승)

또한 멤버 목록의 강사 옆 왕관(`Crown`) 아이콘이 "왕"을 연상시켜 일부 사용자에게 불편함. 새 5개 역할 모두에 중립적 아이콘 적용 필요.

## 2. 데이터 모델 변경

### 2.1 새 enum

```prisma
enum ClassRole {
  INSTRUCTOR  // 강사
  ASSISTANT   // 보조강사 (NEW)
  MANAGER     // 매니저 (NEW)
  MENTOR      // 멘토 (NEW)
  STUDENT     // 수강생
}
```

기존 `TA` 값은 제거. 기존 row는 `ASSISTANT`로 매핑.

### 2.2 마이그레이션 3단계

PostgreSQL enum은 직접 값 삭제가 불가하므로 다음 절차:

1. **Step 1 (additive)**: ASSISTANT, MANAGER, MENTOR 값 추가
   ```sql
   ALTER TYPE "ClassRole" ADD VALUE 'ASSISTANT';
   ALTER TYPE "ClassRole" ADD VALUE 'MANAGER';
   ALTER TYPE "ClassRole" ADD VALUE 'MENTOR';
   ```
2. **Step 2 (data move)**: 기존 TA row 매핑
   ```sql
   UPDATE enrollments SET role = 'ASSISTANT' WHERE role = 'TA';
   ```
3. **Step 3 (rebuild enum)**: TA 값 제거 — Postgres는 enum drop value 직접 지원 X. 새 enum 생성 후 column 교체:
   ```sql
   ALTER TYPE "ClassRole" RENAME TO "ClassRole_old";
   CREATE TYPE "ClassRole" AS ENUM ('INSTRUCTOR','ASSISTANT','MANAGER','MENTOR','STUDENT');
   ALTER TABLE enrollments
     ALTER COLUMN role TYPE "ClassRole"
     USING role::text::"ClassRole";
   DROP TYPE "ClassRole_old";
   ```

운영 DB(`enrollments` 약 200건) 적용 전 백업 1회 + dry-run 권장.

### 2.3 Tier 분류

- enum 값 삭제 = CONSTITUTION 1.3 "파괴적 작업" → **Tier 1**
- 권한 매핑 로직 변경 = CONSTITUTION 1.5 "보안" 관련 가능 → **Tier 1**
- 본 spec 자체가 사용자 명시 승인이라 ESCALATION 절차 통과로 간주, AI 직접 진행 가능

## 3. 권한 매트릭스

| 권한 | 강사 | 보조강사 | 매니저 | 멘토 | 수강생 |
| --- | --- | --- | --- | --- | --- |
| 채팅 송수신 | ✅ | ✅ | ✅ | ✅ | ✅ |
| 화상 참여·화면공유 (ADR-006) | ✅ | ✅ | ✅ | ✅ | ✅ |
| 음성 채널 입장 | ✅ | ✅ | ✅ | ✅ | ✅ |
| **채널 개설** | ✅ | ✅ | ✅ | ❌ | ❌ |
| **그룹 관리** | ✅ | ✅ | ✅ | ❌ | ❌ |
| **공지 채널 글 작성** | ✅ | ✅ | ✅ | ❌ | ❌ |
| **멤버 역할 변경** | ✅ | ✅ | ✅ | ❌ | ❌ |
| **멤버 추가·제거** | ✅ | ✅ | ✅ | ❌ | ❌ |
| **클래스 archive** | ✅ | ✅ | ✅ | ❌ | ❌ |

관리 권한 3개 역할은 **정확히 동일 권한** (브레인스토밍 합의 — A옵션). 멘토와 수강생도 동일 권한.

`globalRole = 'ADMIN'`은 모든 권한을 별도로 가짐 (변경 없음).

## 4. UI — 아이콘·라벨 단일 source

새 파일 **`apps/web/src/lib/role-presentation.tsx`** + 동일 내용을 admin에서도 임포트하기 위해 **`packages/shared/src/role-presentation.ts`** (label·order만, JSX 제외) 분리.

### 4.1 packages/shared/src/role-presentation.ts (서버·클라이언트 공용)

```ts
export const ROLE_LABELS = {
  INSTRUCTOR: '강사',
  ASSISTANT: '보조강사',
  MANAGER: '매니저',
  MENTOR: '멘토',
  STUDENT: '수강생',
} as const satisfies Record<ClassRole, string>;

export const ROLE_ORDER: Record<ClassRole, number> = {
  INSTRUCTOR: 0,
  ASSISTANT: 1,
  MANAGER: 2,
  MENTOR: 3,
  STUDENT: 4,
};

export const MANAGEMENT_ROLES = ['INSTRUCTOR', 'ASSISTANT', 'MANAGER'] as const;
export type ManagementRole = typeof MANAGEMENT_ROLES[number];

export function isManagementRole(role: string | undefined): boolean {
  return role !== undefined && (MANAGEMENT_ROLES as readonly string[]).includes(role);
}
```

### 4.2 apps/web/src/lib/role-presentation.tsx (클라이언트 — 아이콘 JSX)

```tsx
import { Megaphone, BookMarked, Briefcase, Compass, GraduationCap } from 'lucide-react';

export const ROLE_ICONS: Record<ClassRole, React.ReactNode> = {
  INSTRUCTOR: <Megaphone size={12} className="text-yellow-400" />,
  ASSISTANT: <BookMarked size={12} className="text-cyan-400" />,
  MANAGER: <Briefcase size={12} className="text-blue-400" />,
  MENTOR: <Compass size={12} className="text-green-400" />,
  STUDENT: <GraduationCap size={12} className="text-zinc-500" />,
};
```

### 4.3 적용 위치

`MemberPanel.tsx`의 인라인 ROLE_ORDER/ROLE_LABELS/ROLE_ICONS는 모두 위 단일 source로 교체. 기타 chat·video 컴포넌트(`ChatPanel`, `MessageList`, `UserProfilePopup`, `ParticipantsPanel`)에서 role label/icon 표시 로직도 동일 source 사용.

## 5. 영향 받는 파일

### Prisma·DB

- `prisma/schema.prisma` — enum 변경
- `prisma/migrations/<timestamp>_class_role_rework/migration.sql` — 위 §2.2 3-step
- `prisma/seed.ts`, `prisma/seed-bulk.ts` — 신규 enum 사용 (TA reference 제거)

### Shared

- `packages/shared/src/contracts/index.ts` — role 타입 export 갱신
- `packages/shared/src/role-presentation.ts` (NEW) — label·order·MANAGEMENT_ROLES

### Web

- `apps/web/src/lib/role-presentation.tsx` (NEW) — 아이콘 JSX
- `apps/web/src/lib/group-permissions.ts` — `INSTRUCTOR || TA` → `isManagementRole`
- `apps/web/src/features/chat/components/MemberPanel.tsx` — 단일 source 사용
- `apps/web/src/features/chat/components/ChatPanel.tsx` — role 표시 부분
- `apps/web/src/features/chat/components/MessageList.tsx` — role 표시 부분
- `apps/web/src/features/video/components/VideoPanel.tsx` — role 체크
- `apps/web/src/features/video/components/ParticipantsPanel.tsx` — role 표시
- `apps/web/src/components/ui/UserProfilePopup.tsx` — role 표시
- `apps/web/src/components/ui/ProfileSettingsModal.tsx` — role 표시
- `apps/web/src/components/layout/Sidebar.tsx`, `AppShell.tsx` — role 체크 부분
- `apps/web/src/app/api/v1/classes/[classId]/groups/route.ts` 외 그룹 라우트들 — `isManagementRole` 사용
- `apps/web/src/app/api/v1/classes/[classId]/members/route.ts` — PATCH 시 새 5개 enum 허용
- `apps/web/src/app/api/v1/channels/[channelId]/route.ts` — 채널 관리 권한
- `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` — 공지 채널 작성 권한 등
- `apps/web/src/app/api/v1/messages/[messageId]/route.ts` — 메시지 삭제 권한
- `apps/web/src/app/api/v1/voice/[channelId]/join/route.ts` — voice 권한 (관리 권한자만 추가 액션 시 매핑)
- `apps/web/src/app/api/v1/livekit/mute-all/route.ts` — 강제 mute 등
- `apps/web/src/app/api/v1/livekit/participant/_auth.ts` — participant 인증
- `apps/web/src/app/api/v1/messages/[messageId]/thread/route.ts` — 영향 점검
- `apps/web/src/app/api/v1/search/route.ts` — role 필터 사용 시 영향 점검
- `apps/web/src/app/api/v1/classes/[classId]/unread/route.ts` — 영향 없음 예상이지만 grep 시 hit이라 확인

### Admin

- `apps/admin/src/lib/constants.ts` — role enum/label 정의
- `apps/admin/src/app/users/page.tsx`, `[userId]/page.tsx` — enrollment role 표시·수정
- `apps/admin/src/app/classes/[classId]/page.tsx` — 멤버 role 표시
- `apps/admin/src/app/api/v1/admin/classes/[classId]/members/route.ts` — PATCH 시 5개 enum 허용
- `apps/admin/src/app/api/v1/admin/classes/[classId]/members/bulk/route.ts` — bulk import role 매핑
- `apps/admin/src/app/api/v1/admin/users/[userId]/enrollments/route.ts` — enrollment 변경
- `apps/admin/src/app/api/v1/admin/users/route.ts` — role 통계 등
- `apps/admin/src/app/api/v1/admin/stats/route.ts` — role 카운트 영향
- `apps/admin/src/app/api/v1/admin/classes/route.ts` — class 목록 + role aggregate

### API (Socket.io)

- `apps/api/src/socket/group-mention-fanout.ts` — 그룹 멘션 권한 체크
- `apps/api/src/socket/chat-handler.ts` — 메시지 권한

테스트 파일들은 기존 패턴(현재 운영 코드의 jest/vitest 사용 여부 plan 단계에서 확인) 따름.

## 6. 마이그레이션 운영 적용 순서

1. PR 생성 → CI 통과
2. 운영 DB 백업 즉시 (cron 외 추가): `ssh ubuntu@152.70.246.166 'sudo bash /opt/campfire/infra/scripts/backup-to-oci.sh'`
3. PR 머지 → main → deploy.sh 실행
4. 자동 prisma migrate deploy 적용
5. health-check + admin /users에서 enrollment role 표시 검증
6. enrollments 분포 SQL 검증: 모든 row가 새 5개 enum 중 하나
7. 운영 검증 후 노션 batch 갱신 메모에 추가 (즉시 갱신은 X)

## 7. 테스트 전략

기존 코드의 테스트 인프라:
- Plan 단계에서 `pnpm test` 명령과 jest/vitest 설정 확인 후 다음 테스트 추가:

  - `apps/web/src/lib/__tests__/group-permissions.test.ts` — `canManageGroups` 5개 역할 × 4개 globalRole 조합 매트릭스
  - `apps/web/src/lib/__tests__/role-presentation.test.ts` — `isManagementRole`, ROLE_ORDER, ROLE_LABELS 일관성
  - `apps/admin/src/lib/__tests__/constants.test.ts` — admin role 상수가 shared와 일치
  - 기존 권한 테스트 fixture에서 `TA` 사용 시 `ASSISTANT`로 갱신

운영 DB 영향 큰 마이그레이션이라 dry-run:
- 로컬 DB 또는 staging snapshot에 migration 적용 → enrollments 분포 검증

## 8. Out of scope

- LiveKit 발표자 권한 — ADR-006 (모두 화면공유) 그대로
- voice 채널 권한 차이 — 모든 enrolled 입장 가능 그대로
- 디자인 시스템 색상 팔레트 변경 — 기존 Tailwind 기본 톤 사용 (yellow-400, cyan-400, blue-400, green-400, zinc-500)
- 멘토와 수강생의 권한 차이 — 동일 (단순화)
- 권한 매트릭스의 새 권한 추가 (예: 매니저만 출석 관리) — 본 spec 범위 외

## 9. Success criteria

- [ ] 운영 DB에 ASSISTANT/MANAGER/MENTOR enum 적용
- [ ] 기존 TA row → ASSISTANT 매핑 완료, TA 값 제거
- [ ] 멤버 목록(MemberPanel)에서 5개 역할이 새 아이콘으로 표시 (왕관 사라짐)
- [ ] 보조강사·매니저 계정으로 채널·그룹 개설 가능 검증
- [ ] 멘토 계정으로 채널 개설 시도 → 403 검증
- [ ] admin /users 화면에서 enrollment role 변경 시 5개 enum 모두 선택 가능
- [ ] 모든 테스트 통과 + typecheck/lint 통과
- [ ] 노션 batch 갱신 메모에 "권한 모델 표 갱신 필요(페이지 2)" 누적

## 10. 위험·완화

| 위험 | 완화 |
| --- | --- |
| enum drop value SQL 실패로 마이그레이션 중단 | §2.2 step 3는 검증된 패턴 (rename → create new → recast → drop). dry-run으로 사전 검증 |
| 운영 데이터 손실 | 마이그레이션 직전 OCI 백업 1회 추가 실행 |
| 40+ 파일 변경 누락으로 일부 화면에 옛 라벨 잔존 | grep으로 `'TA'`·`'INSTRUCTOR'` 단독 체크 등장 위치 일괄 점검 후 단일 source 사용 강제 |
| 권한 매핑 누락으로 보조강사·매니저가 채널 개설 못 함 | `isManagementRole` 단일 함수로 일괄, 테스트 매트릭스로 검증 |
| 노션 핸드북 권한 모델 표가 옛 정보 (3종)로 남음 | [feedback_notion_handbook_batch_update] 정책 따라 batch 갱신 — 사용자 요청 시 일괄 적용 |

## 11. 노션 갱신 영향 (batch 갱신 대기)

본 작업으로 노션 핸드북에 영향:
- 페이지 2 "시스템 한눈에": 권한 모델 표 (3종 → 5종)
- 페이지 9 "시스템 설정 키 사전": 영향 없음

사용자 명시 요청 시 일괄 update_page로 반영.

## 12. 운영 적용 결과 (2026-05-08)

PR #171 squash-merged + deploy.sh 실행:
- enum: `{INSTRUCTOR, ASSISTANT, MANAGER, MENTOR, STUDENT}` 정확
- enrollments 매핑: INSTRUCTOR 11 / **ASSISTANT 8 (이전 TA들 자동 매핑)** / STUDENT 183
- migration drift 0, health-check PASS
