# Work Log

> AI 에이전트가 **매일 작업 종료 시** 갱신하는 일지입니다.
> 프로젝트 오너가 30초 내로 현황을 파악할 수 있도록 간결하게 작성하세요.
> 최신 항목이 위로 오도록 역순 정렬.

---

## Template (새 항목 추가 시 복사)

```
## YYYY-MM-DD

### Completed
- [#PR번호] 제목 — 한 줄 설명

### In Progress
- 현재 작업 중인 항목 — 진행률 (예: 70%)

### Blocked
- 블로킹 원인 — ESCALATION.md #N 참조

### Next
- 내일/다음 세션 계획 1~3개

### Notes
- 기타 중요 사항 (설정 변경, 의존성 추가, 실수한 점)
```

---

## 2026-04-22

### Completed
- ADR-002: Authentication Strategy (NextAuth + JWT) — `docs/adr-002-authentication` 브랜치
- ADR-003: Realtime Communication (Socket.io + Redis Adapter) — `docs/adr-003-realtime-communication` 브랜치
- ADR-004: Video Media Server (LiveKit self-hosted) — `docs/adr-004-video-media-server` 브랜치

### Blocked
- PR 생성 불가 — GitHub 리모트 미설정. 리포지토리 URL 필요.

### Next
- 리모트 설정 후 3개 ADR PR 생성
- ROADMAP Phase 0 나머지: PRD, Architecture 문서 작성

### Notes
- 각 ADR은 별도 브랜치에 커밋 완료 (main 기반)
- PROJECT_CONTEXT.md 4.2의 기각 옵션 모두 포함

---

## 2026-04-22 (예시)

### Completed
- [#12] feat(auth): NextAuth 기반 로그인 구현
- [#13] feat(db): User, Class, Enrollment Prisma 스키마

### In Progress
- Session 미들웨어 — 60% (ESCALATION #3 해결 대기)

### Blocked
- Session 미들웨어 → ESCALATION #3 (토큰 만료 정책 결정 필요)

### Next
- ESCALATION #3 해결 후 Session 미들웨어 완료
- Week 2 Chat Core 진입: Channel·Message 스키마 작성

### Notes
- `pnpm add @auth/prisma-adapter` 추가
- `.env.example` 갱신: `NEXTAUTH_SECRET`, `NEXTAUTH_URL` 추가
- 로컬 Docker Compose에 Postgres 포트 5433 매핑 (기존 5432 충돌)
