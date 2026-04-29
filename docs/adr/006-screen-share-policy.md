# ADR-006: 화면 공유 권한 정책 — 모든 참가자 허용

- **Status**: Accepted
- **Date**: 2026-04-28
- **Deciders**: 재헌
- **Related**: ADR-004 (LiveKit 선택), CONSTITUTION 1.2 (Review Gate — 화상 통합)

## Context

화상 강의실(`class-{classId}` 룸)과 음성 채널(`voice-{channelId}` 룸)에서 LiveKit `canPublishSources` 그랜트로 트랙별 publish 권한을 제어합니다.

ADR-004 도입 시점의 초기 정책(Phase 1):

- **CAMERA / MICROPHONE**: 모든 참가자 허용
- **SCREEN_SHARE / SCREEN_SHARE_AUDIO**: 강사(`INSTRUCTOR`) 전용

이 정책은 "강의는 강사가 주도하고 학생은 시청"이라는 전형적 강의 모델을 가정한 것이었습니다.

### 운영 중 발견된 문제

1. **수강생 발표/시연 차단**: 학생이 자기 화면을 띄워 코드 리뷰·과제 시연·질문하는 워크플로가 막힘 (TA가 진행자 역할이어도 INSTRUCTOR 토큰을 얻지 못함)
2. **TA·관리자 누락**: voice 채널 라우트에서 `TA`·`ADMIN`도 허용되도록 별도 패치(`298b64e`)가 필요했고, video 토큰 라우트와 정책이 미묘하게 어긋남
3. **그룹 워크 시나리오**: 브레이크아웃·소그룹 토론에서 누구든 자기 결과물을 띄울 수 있어야 함

이 모두를 화이트리스트로 관리하는 것보다 **정책을 단순화**하는 편이 운영적으로 안전하다는 판단.

## Options Considered

### Option A: 강사 전용 유지 (기존)

- 장점: 학생이 부주의하게 자기 화면(개인정보 포함 가능)을 공유하는 사고 차단
- 단점: 위 운영 문제 그대로. 실시간 권한 격상 메커니즘이 별도로 필요해짐 (LiveKit은 토큰 갱신 필요 → UX 단절)

### Option B: 역할 화이트리스트 확장 (INSTRUCTOR + TA + ADMIN)

- 장점: 진행 권한자 모두 커버
- 단점: 학생 발표 시나리오는 여전히 차단. TA 추가 시 `enrollment.role` 분기가 두 라우트에 산재되며 정책이 양쪽에서 따로 흘러감

### Option C: 모든 참가자 허용 + 강사가 정책으로 통제 (선택)

- 설명: 토큰 발급 시 SCREEN_SHARE를 모두에게 부여. 부적절한 공유는 강사가 ParticipantsPanel에서 즉시 mute(camera/screen)·remove로 통제
- 장점
  - 정책 단순화 — 두 라우트 분기 제거
  - 학생 발표·TA 진행·그룹 시연 시나리오 모두 자연스럽게 동작
  - LiveKit RoomServiceClient.mutePublishedTrack가 이미 SCREEN_SHARE도 끌 수 있으므로 사후 통제 가능
- 단점
  - 부주의한 학생이 개인 화면(채팅창·이메일·기타 탭)을 공유할 위험
  - 최초 공유 직전엔 막을 방법이 없음(브라우저 selection dialog는 운영자가 관여 못 함)

## Decision

**Option C 채택.** 토큰 라우트(`apps/web/src/app/api/livekit/token/route.ts`, `apps/web/src/app/api/v1/voice/[channelId]/join/route.ts`) 양쪽에서 `canPublishSources`에 SCREEN_SHARE / SCREEN_SHARE_AUDIO를 모든 역할에 일괄 부여합니다.

부적절한 공유 발생 시 **강사·TA가 즉시 차단**하는 사후 통제 모델로 전환:

- ParticipantsPanel → ⋯ 메뉴 → "카메라 끄기"가 화면공유에도 동일하게 작동(추후 별도 항목으로 분리 검토)
- 필요 시 `remove` API로 강제 퇴장

이 결정은 코드(`298b64e`, `de3bc7f`)에 이미 반영되어 있으며, 본 ADR은 사후 정합성 회복 차원의 기록입니다.

## Consequences

### Positive

- 토큰 라우트 두 군데의 정책 분기 제거 — 코드 단순화
- 학생 발표·TA 진행·그룹 워크 시나리오 모두 토큰 갱신 없이 처리
- 운영자 정책 통제권 강화(사후 mute/remove로 실시간 제어)

### Negative

- 학생이 부주의로 개인 화면을 공유할 가능성 — 강사의 즉시 통제에 의존
- 화면 공유 사용량(대역폭) 추적이 더 중요해짐 (Phase 2 모니터링 항목)

### Neutral

- LiveKit API상 `canPublishSources`를 조정해도 기존 토큰을 가진 세션엔 적용 안 됨. 정책 회귀 시 모든 활성 세션에서 토큰 재발급 필요

## Implementation Notes

- 변경 영향 파일:
  - `apps/web/src/app/api/livekit/token/route.ts` — `isInstructor` 분기 제거
  - `apps/web/src/app/api/v1/voice/[channelId]/join/route.ts` — `canShareScreen` 분기 제거
- 클라이언트(`VideoRoom.tsx`)의 화면 공유 토글 버튼은 이미 무조건 노출 — 토큰 권한이 게이트 역할
- ParticipantsPanel 카메라 끄기 → 화면공유 끄기로 확장 시 `participant/mute/route.ts`의 `SOURCE_MAP`에 `screen_share` 추가만 하면 됨
- 감사 로그(`VIDEO_DISABLE_CAMERA`)와 동일하게 차단 시 `VIDEO_DISABLE_SCREEN_SHARE` 액션 추가 검토

## Revisit Triggers

이 결정을 재검토해야 할 조건:

- 학생 부주의로 인한 개인정보 노출 사고가 1건 이상 발생
- 화면 공유 동시 publish가 5개를 초과해 SFU/대역폭이 한계에 도달 (LiveKit 권장: 동시 1개)
- 멋사 외부에 노출되는 공개 강의 형태로 확장 (현재 폐쇄형)
- 악의적 공유(부적절 콘텐츠) 사고 발생

위 조건 충족 시 Option B(화이트리스트) 또는 "강사가 toggle하는 룸 단위 lock 모드"를 ADR-007로 검토.

## References

- ADR-004: Video Media Server (LiveKit Self-Hosted)
- LiveKit Docs: [Access Tokens — canPublishSources](https://docs.livekit.io/home/get-started/authentication/)
- 관련 커밋: `298b64e` (TA·ADMIN 허용), `de3bc7f` (모든 참가자 허용)
