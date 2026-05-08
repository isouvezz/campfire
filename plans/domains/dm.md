---
id: dm
package: "@campfire/web"
paths:
  - apps/web/src/app/(chat)/dm
  - apps/web/src/app/api/v1/dm
pages:
  - /dm/[channelId]
forbidden:
  - apps/api/src/socket/auth.ts
  - apps/web/src/lib/auth.ts
  - prisma/schema.prisma
---

# dm — 다이렉트 메시지 도메인

## 범위
- DM 페이지 (`/dm/[channelId]`) 및 DM 사이드바
- DM API route (`api/v1/dm/[channelId]`)

## 금지 영역
- Socket.io DM event 이름 (dm:join, dm:message 등)
- NextAuth 코어, Prisma schema (DM 모델 변경 금지)

## 점수 향상 후보
- DM 사이드바 a11y: 채널 리스트 키보드 네비게이션, focus ring
- 새 DM 시작 modal 사용성 (검색 input 자동 포커스, ESC 닫기)
- 읽지 않은 메시지 카운트 표시 일관성
- DM list typecheck/lint 정리
- 단위 테스트: DM channel sort 순서, 마지막 메시지 미리보기 truncate

## 사용자 시뮬 흐름
- 인증되지 않은 상태에서 navigate 시 /login으로 redirect (콘솔 에러 0)
