---
id: admin-monitoring
package: "@campfire/admin"
paths:
  - apps/admin/src/app/audit
  - apps/admin/src/app/monitoring
  - apps/admin/src/app/client-log
  - apps/admin/src/app/recordings
pages:
  - /admin/monitoring
forbidden:
  - apps/admin/src/lib/auth.ts
  - apps/admin/src/lib/audit.ts
  - prisma/schema.prisma
---

# admin-monitoring — 관리자 모니터링/감사 도메인

## 범위
- 감사 로그 (`/audit`)
- 시스템 모니터링 (`/monitoring`)
- 클라이언트 로그 (`/client-log`)
- 녹화 목록 (`/recordings`)

## 금지 영역
- audit 헬퍼 (`lib/audit.ts`) — 로그 스키마 변경 시 기존 로그 호환 끊김
- 인증/세션, Prisma audit 모델

## 점수 향상 후보
- 로그 테이블 가상 스크롤 도입 검토 (1000+ 로그 시 느림)
- 로그 필터 UX (날짜 범위 선택, 다중 필터)
- 빈 상태 메시지
- typecheck/lint 정리, 페이지 단위 테스트 추가

## 사용자 시뮬 흐름
- 인증되지 않은 상태 navigate 시 /login redirect
