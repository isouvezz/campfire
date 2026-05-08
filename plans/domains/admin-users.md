---
id: admin-users
package: "@campfire/admin"
paths:
  - apps/admin/src/app/users
pages:
  - /admin/users
forbidden:
  - apps/admin/src/lib/auth.ts
  - apps/admin/src/app/api/auth
  - prisma/schema.prisma
---

# admin-users — 관리자 사용자 도메인

## 범위
- 사용자 목록 페이지 (`/users`)
- 사용자 상세 (`/users/[userId]`)

## 금지 영역
- 인증/세션
- Prisma `user`, `account`, `session` 모델

## 점수 향상 후보
- 사용자 테이블 정렬 가능한 헤더 (a11y aria-sort)
- 사용자 검색 input 라벨링
- 권한 변경 confirm modal 사용성
- typecheck/lint 정리
- 단위 테스트: 사용자 필터/정렬 로직

## 사용자 시뮬 흐름
- 인증되지 않은 상태 navigate 시 /login redirect (콘솔 에러 0)
