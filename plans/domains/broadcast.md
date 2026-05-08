---
id: broadcast
package: "@campfire/admin"
paths:
  - apps/admin/src/app/broadcast
pages:
  - /admin/broadcast
forbidden:
  - apps/admin/src/lib/auth.ts
  - apps/admin/src/lib/system-settings.ts
  - prisma/schema.prisma
---

# broadcast — 공지/방송 도메인

## 범위
- 공지 작성/발송 페이지 (`/broadcast`)
- 공지 채널 정책 관련 코드

## 금지 영역
- 공지 채널 자동 생성/삭제 차단 정책 (사용자 메모 `feedback_announcement_policy`: 옵션 B)
- 시스템 설정 (`lib/system-settings.ts`)
- 인증/세션, Prisma broadcast/notification 모델

## 점수 향상 후보
- 공지 작성 form a11y (헤딩 구조, 라벨)
- 공지 미리보기 기능
- 발송 confirm dialog (실수 방지)
- typecheck/lint 정리
- 단위 테스트: 공지 대상 사용자 필터링 로직

## 사용자 시뮬 흐름
- 인증되지 않은 상태 navigate 시 /login redirect
