---
id: chat
package: "@campfire/web"
paths:
  - apps/web/src/app/(chat)/channels
  - apps/web/src/features/chat
  - apps/web/src/lib/socket-emitter.ts
pages:
  - /channels/[classId]/[channelId]
forbidden:
  - apps/api/src/socket/auth.ts
  - apps/web/src/lib/auth.ts
  - prisma/schema.prisma
---

# chat — 클래스 채팅 도메인

## 범위
- 클래스 채팅 페이지 및 관련 동적 라우트 (`/channels/[classId]/[channelId]`)
- 채팅 feature 컴포넌트/훅 (`features/chat/components`, `features/chat/hooks`)
- Socket.io 클라이언트 emitter

## 금지 영역
- Socket.io 인증 미들웨어 (`apps/api/src/socket/auth.ts`) — 변경 시 모든 클라이언트 재인증 필요
- Socket.io room/event 이름 (channel:join, message:new, typing 등) — 클라/서버 동시 변경 필요해서 이 도메인 단독으로 못 함
- NextAuth 코어, Prisma schema

## 점수 향상 후보 (예시)
- 메시지 입력창 a11y, 스크린 리더 라벨
- "메시지를 보내는 중..." loading state, 실패 시 retry 버튼
- 빈 채팅창 empty state ("아직 메시지가 없습니다")
- 메시지 추가 시 콘솔 에러/warning 정리
- features/chat 내 typecheck/lint 정리
- 새 단위 테스트: 메시지 그룹핑, 시간 표시 포맷

## 사용자 시뮬 흐름 (Playwright probe)
- 인증되지 않은 상태에서 navigate 시 /login으로 리다이렉트 확인 (콘솔 에러 0)
- 향후: 로그인 후 navigate → DOM에 메시지 영역 렌더 확인
