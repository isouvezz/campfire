---
id: livekit
package: "@campfire/web"
paths:
  - apps/web/src/features/video
  - apps/web/src/features/voice
  - apps/web/src/lib/livekit.ts
pages: []
forbidden:
  - apps/web/src/app/api/v1/livekit
  - apps/web/src/app/api/livekit
  - apps/web/src/lib/auth.ts
---

# livekit — 화상/음성 도메인

## 범위
- 비디오 feature (`features/video/components`, `features/video/hooks`)
- 음성 feature (`features/voice/components`, `features/voice/hooks`)
- LiveKit 헬퍼 라이브러리 (`lib/livekit.ts`)

## 금지 영역
- LiveKit token 발급 API (`api/v1/livekit/*`, `api/livekit/*`) — 토큰 시그니처 변경 시 운영 룸 즉시 끊김
- LiveKit webhook 핸들러
- NextAuth 코어

## 점수 향상 후보
- features/video typecheck/lint 정리
- 비디오 컨트롤 a11y (카메라 토글 button label, screen reader 알림)
- 연결 실패 시 사용자 안내 메시지 (지금은 generic "Connection failed")
- 단위 테스트: useLiveKit hook의 상태 머신, room name 정규화

## 사용자 시뮬 흐름 (Playwright probe)
- 직접 페이지 없음 (`pages: []`). bundle/lint/typecheck/coverage만으로 점수 산출.
