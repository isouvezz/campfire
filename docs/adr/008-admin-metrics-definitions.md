# ADR-008: 어드민 메트릭 단일 정의 (BOT/soft-delete/archived/KST 정책)

- **Status**: Accepted (2026-05-20)
- **Context**: 어드민 페이지 곳곳의 숫자가 같은 의미인데 정의가 다르게 작성됨. "전체 유저"/"활성 사용자"/"전체 메시지"/"오늘 메시지" 등이 BOT/soft-delete/archived/timezone 처리에서 일관되지 않아 운영자가 어느 숫자가 진짜인지 모름 (data trust issue).

## Decision

`packages/shared/src/admin-metrics-defs.ts`에 모든 admin metric의 Prisma where 조건과 helper를 단일 정의하고, **모든 admin route는 import해 사용한다**.

### 정책

| 항목 | 정책 | helper |
|---|---|---|
| **사용자 카운트** | `globalRole != 'BOT'` AND `isActive = true` | `realUsersWhere()` |
| **활성 사용자 (heartbeat)** | `status != 'OFFLINE'` AND `lastHeartbeatAt > now - 90s` | `activeUsersWhere()` |
| **메시지 카운트** | `deletedAt = null` (soft-delete 제외) | `messageCountWhere(extra?)` |
| **클래스 카운트** | `isArchived = false` (archived 제외) | `activeClassesWhere()` |
| **timezone** | "오늘" 경계는 KST 자정 (UTC 컨테이너 환경에서도 정확) | `kstStartOfToday()` |
| **socket 연결 수** | Prometheus metric `campfire_socket_connections_current` (heartbeat 무관, 페이지 미오픈 사용자도 포함) | 별도 |

### UI 라벨

라벨은 정의를 직접 명시한다.
- "전체 유저 (봇 제외)" — `realUsersWhere`
- "활성 사용자 (heartbeat 90초)" — `activeUsersWhere`
- "전체 메시지" / "오늘 메시지 (KST)" — `messageCountWhere`
- "전체 클래스" — `activeClassesWhere`
- "WebSocket 연결" — Prometheus

## Consequences

### Positive
- 같은 의미 데이터는 모든 페이지에서 같은 숫자 표시 → 운영자 신뢰도 ↑
- 정책 변경 시 한 곳만 수정
- 새 admin route 추가 시 helper 사용 강제 (코드 리뷰 가이드)
- UTC 컨테이너 + KST 운영 환경의 timezone 버그 (매일 09:00에 "오늘" 리셋) 영구 해소

### Negative
- 기존 route 마이그레이션 작업 (~수 시간) — 완료
- BOT/archived 제외 정책이 일부 케이스(통계 대상 BOT, archived 클래스 분석 등)에 부적합할 수 있음 — 그 경우 helper 안 쓰고 명시적 where 작성하고 코멘트로 이유 명시

### Neutral
- "WebSocket 연결"과 "활성 사용자"는 서로 다른 메트릭으로 둘 다 유지 — 라벨로 구분

## 관련

- audit 문서: subagent의 admin data consistency 검사 결과
- spec: `docs/superpowers/specs/2026-05-20-cron-admin.md` (cron 어드민 작업)
- helper: `packages/shared/src/admin-metrics-defs.ts`
