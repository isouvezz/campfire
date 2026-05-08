---
id: auth
package: "@campfire/web"
paths:
  - apps/web/src/app/login
  - apps/admin/src/app/login
  - apps/web/src/auth.config.ts
  - apps/admin/src/auth.config.ts
  - packages/shared/src/auth
pages:
  - /login
forbidden:
  - apps/web/src/auth.ts
  - apps/admin/src/auth.ts
  - packages/shared/src/auth/callbacks.ts
  - prisma/schema.prisma
---

# auth — 로그인/세션 도메인

## 범위
- web 로그인 페이지 + admin 로그인 페이지
- NextAuth Edge config (auth.config.ts)
- 공유 auth 헬퍼 (packages/shared/src/auth/*)
- 로그인 form 컴포넌트, 에러 메시지

## 금지 영역 (수정 시도 시 즉시 rollback)
- `auth.ts` (NextAuth root)
- `auth/callbacks.ts` (jwt/session callback)
- Prisma schema

## 점수 향상 후보 (예시)
- 로그인 form a11y: label-input 연결, aria-invalid, aria-describedby
- 에러 메시지: "Invalid credentials" → 한국어로 사용자 친화적 메시지
- loading state: submit 중 disable + spinner
- 단위 테스트: 잘못된 비번/사용자 등 cases
- typecheck/lint cleanup (해당 paths 안에서)

## 사용자 시뮬 흐름 (Playwright probe)
- /login navigate → 콘솔 에러 0 확인
