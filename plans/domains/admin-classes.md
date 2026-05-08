---
id: admin-classes
package: "@campfire/admin"
paths:
  - apps/admin/src/app/classes
pages:
  - /admin/classes
forbidden:
  - apps/admin/src/lib/auth.ts
  - apps/admin/src/app/api/auth
  - prisma/schema.prisma
---

# admin-classes — 관리자 클래스/그룹 도메인

## 범위
- 클래스 목록 페이지 (`/classes`)
- 클래스 상세 (`/classes/[classId]`) 및 그룹 관리

## 금지 영역
- 인증/세션 (admin auth)
- Prisma `class*`, `classMember*` 모델 마이그레이션 — 운영 데이터에 직접 영향

## 점수 향상 후보
- 클래스 카드 hover/focus state 일관성
- 빈 상태 ("아직 클래스가 없습니다") + CTA
- 그룹 드래그 앤 드롭 a11y (키보드 대안 제공)
- 클래스 검색 input debounce, no-result 메시지
- typecheck/lint 정리, classes 페이지 단위 테스트 추가

## 사용자 시뮬 흐름
- 인증되지 않은 상태 navigate 시 /login redirect (콘솔 에러 0)
