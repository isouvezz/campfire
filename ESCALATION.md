# Escalation Log

> AI 에이전트가 막혔을 때 기록하고, 프로젝트 오너가 응답하는 채널입니다.
> CONSTITUTION.md 2절(Escalation Protocol)에 해당하는 상황에서 사용.
> AI는 기록 후 **다른 독립적인 작업으로 이동**하고 여기서 기다리지 않습니다.

---

## Status Legend
- 🔴 `Open` - 응답 대기
- 🟡 `In Discussion` - 논의 중
- 🟢 `Resolved` - 해결됨 (참고용 보존)
- ⚫ `Cancelled` - 취소됨

## Tags
- `[URGENT]` - 즉시 응답 필요 (블로킹 범위 큼)
- `[REVIEW-GATE]` - Review Gate 영역 승인 요청
- `[ADR-NEEDED]` - 새 ADR이 필요한 결정

---

## Template

```
## #N [YYYY-MM-DD] 제목
**Status**: 🔴 Open
**Tags**: [TAG1] [TAG2]
**Raised by**: AI (session ID or context)
**Related**: ROADMAP 항목, PR 번호, 관련 ADR

### Context
무엇을 하려 했고, 왜 멈췄는지 명확히.

### The Question
구체적인 질문 또는 결정 요청.

### Options
- **Option A**: 설명 / 장점 / 단점
- **Option B**: 설명 / 장점 / 단점
- **Option C**: 설명 / 장점 / 단점

### Recommendation
AI의 권장안과 이유.

### Impact if Delayed
응답이 늦어지면 영향받는 작업.

### Workaround
대기 중 AI가 진행할 수 있는 독립 작업.

---

### Response (프로젝트 오너 작성)
**Date**: YYYY-MM-DD
**Decision**: 선택한 옵션 또는 새로운 방향
**Rationale**: 이유
**Follow-up**: 후속 조치 (ADR 작성, CONVENTIONS 갱신 등)
```

---

## Active Issues

## #3 [2026-04-22] LiveKit 화상 통합 승인 요청
**Status**: 🟢 Resolved
**Tags**: [REVIEW-GATE]
**Raised by**: AI (Phase 1 Week 3 화상 통합)
**Related**: ROADMAP Phase 1 Week 3, ADR-004

### Context
LiveKit 기반 화상 통합을 구현했습니다. Tier 1 영역(livekit)에 해당합니다.

### The Question
다음 구현을 승인해 주세요:
1. `apps/web/src/app/api/livekit/token/route.ts` — LiveKit 토큰 발급 (enrollment 검증, 역할별 권한)
2. `apps/web/src/features/video/` — 화상 UI (VideoRoom, VideoPanel, useLiveKit)
3. 탭 전환 시 화상 연결 유지 (display:hidden 방식)

### Implementation Summary
- POST /api/livekit/token: enrollment 확인 → AccessToken 발급 (강사: 화면공유 가능, 학생: 카메라/마이크만)
- LiveKit React SDK (@livekit/components-react) 기반 VideoConference 컴포넌트
- 화상 탭 → 채팅 탭 전환 시 LiveKit 연결 유지 (DOM hidden, 연결 끊지 않음)
- Docker Compose에 LiveKit 서버 이미 포함 (devkey/secret)

---

## #2 [2026-04-22] NextAuth 인증 로직 승인 요청
**Status**: 🟢 Resolved
**Tags**: [REVIEW-GATE]
**Raised by**: AI (Phase 1 Week 1 인증 구현)
**Related**: ROADMAP Phase 1 Week 1, `apps/web/src/lib/auth.ts`, `apps/web/src/middleware.ts`

### Context
NextAuth v5 (Auth.js beta) 기반 Credentials 인증을 구현했습니다. Tier 1 영역(auth 로직)에 해당합니다.

### The Question
다음 인증 구현을 승인해 주세요:
1. `apps/web/src/lib/auth.ts` — Credentials provider, JWT 콜백, 세션 콜백, authorized 콜백
2. `apps/web/src/middleware.ts` — 미인증 시 /login 리다이렉트
3. `apps/web/src/app/api/auth/[...nextauth]/route.ts` — NextAuth API 라우트
4. `prisma/seed.ts` — 테스트 계정 시딩 (admin/instructor/student, 비밀번호: password123)

### Implementation Summary
- 이메일+비밀번호 Credentials 인증 (ADR-002 기반)
- JWT 전략, httpOnly 쿠키
- 미인증 → /login 리다이렉트 (middleware)
- 로그인된 상태에서 /login → / 리다이렉트
- 세션에 id, role 포함

---

## #1 [2026-04-22] Prisma 초기 스키마 및 CI/CD 승인 요청
**Status**: 🟢 Resolved
**Tags**: [REVIEW-GATE]
**Raised by**: AI (Phase 1 Week 1 모노레포 셋업)
**Related**: ROADMAP Phase 1 Week 1, `apps/api/prisma/schema.prisma`, `.github/workflows/ci.yml`

### Context
Phase 1 Week 1 모노레포 셋업 중 Review Gate 영역에 해당하는 두 가지 파일을 생성했습니다:
1. `apps/api/prisma/schema.prisma` — User, Class, Enrollment, Channel, Message 초기 스키마
2. `.github/workflows/ci.yml` — typecheck + lint + test CI 파이프라인 (작성 예정)

### The Question
PR에 포함된 Prisma 스키마와 CI 파이프라인을 승인해 주세요.

### Recommendation
architecture.md의 데이터 모델 설계를 그대로 반영했습니다. CONVENTIONS.md의 DB 네이밍 규칙(snake_case, 복수형)을 준수했습니다.

### Impact if Delayed
Week 1 나머지 작업(NextAuth 로그인, 레이아웃)은 스키마 없이도 UI 작업 가능하므로 블로킹은 아닙니다.

### Workaround
스키마 승인 대기 중 UI 레이아웃 및 인증 UI 작업 진행 가능.

---

## Resolved (최근 10개)

(해결된 이슈를 여기로 이동. 10개 초과 시 `docs/archive/escalations-YYYY-MM.md`로 이관)

---

## Example (참고용, 실제 사용 시 삭제)

## #1 [2026-04-22] LiveKit token 만료 정책 결정 필요
**Status**: 🟢 Resolved
**Tags**: [ADR-NEEDED]
**Raised by**: AI (Week 3 화상 통합 작업 중)
**Related**: ROADMAP Phase 1 Week 3, `apps/api/src/livekit/token.ts`

### Context
LiveKit Access Token 생성 시 만료 시간 설정이 필요합니다. 강의는 보통 2~3시간이지만 연장 가능성이 있고, 중간에 재연결할 때 토큰이 만료되면 UX가 나빠집니다. 보안상 무제한 토큰은 부적절합니다.

### The Question
Token 만료 시간을 어떻게 설정할 것인가?

### Options
- **Option A**: 3시간 고정, 만료 5분 전 자동 갱신 API 호출
  - 장점: 구현 단순, 대부분의 강의 커버
  - 단점: 긴 강의(4시간+)에서 갱신 실패 시 중단 가능
- **Option B**: 강의 예정 종료시각 + 30분 유예
  - 장점: 강의별 맞춤, 보안성 우수
  - 단점: 강의 스키마에 예정 종료시각 필드 추가 필요
- **Option C**: 24시간 유효, 세션 로그아웃 시 revoke
  - 장점: UX 가장 매끄러움
  - 단점: 토큰 유출 시 피해 범위 큼, revoke 메커니즘 복잡

### Recommendation
**Option B** 권장. 강의 예정 종료시각은 어차피 스케줄링·알림에도 필요한 필드이고, 보안과 UX 균형이 가장 좋습니다.

### Impact if Delayed
Week 3 화상 통합 작업 중단. 우회 작업(채팅 스레드 기능)으로 전환 가능.

### Workaround
Week 2 Chat Core 추가 기능(스레드) 진행 중.

---

### Response
**Date**: 2026-04-22
**Decision**: Option B 채택
**Rationale**: 예정 종료시각 필드는 출석 체크·녹화 종료·알림에도 재사용 가능. 30분 유예는 연장 수업 대응에 충분.
**Follow-up**:
- ADR-007 작성 (LiveKit Token 정책)
- Class 스키마에 `scheduledEndAt` 필드 추가
- `apps/api/src/livekit/token.ts`에 로직 구현
