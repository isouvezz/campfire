---
id: auth
package: "@campfire/web"
paths:
  - apps/web/src/app/login
  - apps/admin/src/app/login
  - apps/web/src/lib/auth.types.ts
pages:
  - /login
forbidden:
  - apps/web/src/lib/auth.ts
  - apps/admin/src/lib/auth.ts
  - apps/web/src/app/api/auth
  - apps/admin/src/app/api/auth
  - apps/api/src/socket/auth.ts
  - prisma/schema.prisma
---

# auth — 로그인/세션 도메인

## 범위
- web 로그인 페이지 (`apps/web/src/app/login/`) + admin 로그인 페이지 (`apps/admin/src/app/login/`)
- 각 앱의 auth 타입 정의 (`auth.types.ts`)
- 로그인 form 컴포넌트, 에러 메시지

## 금지 영역 (수정 시도 시 즉시 rollback)
- `lib/auth.ts` — NextAuth 루트 설정 (web/admin 공통). 변경 시 모든 사용자 세션 영향
- `app/api/auth/**` — NextAuth route handler ([...nextauth])
- `apps/api/src/socket/auth.ts` — Socket.io 인증 미들웨어 (변경 시 실시간 통신 끊김)
- Prisma schema (User, Session, Account)

## 점수 향상 후보 (예시)
- 로그인 form a11y: label-input 연결, aria-invalid, aria-describedby, role="alert"
- 에러 메시지 사용자 친화: "Invalid credentials" → "이메일 또는 비밀번호가 올바르지 않습니다"
- loading state: submit 중 button disable + spinner, 두 번 클릭 방지
- 단위 테스트 (`apps/web/src/__tests__/api/auth.test.ts` 보강): 잘못된 비번/사용자/expired token 케이스
- 로그인 페이지 typecheck/lint cleanup (해당 paths 안에서)
- 키보드 네비게이션: tab 순서, Enter로 submit

## 사용자 시뮬 흐름 (Playwright probe)
- `/login` navigate → 콘솔 에러 0 확인
- 향후: 잘못된 자격 증명으로 submit → 에러 메시지 노출 → screen reader 친화 확인
