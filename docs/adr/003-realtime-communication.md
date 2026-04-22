# ADR-003: Realtime Communication (Socket.io + Redis Adapter)

- **Status**: Proposed
- **Date**: 2026-04-22
- **Deciders**: 재헌
- **Related**: ROADMAP Phase 1 Week 2, ADR-001, ADR-002

## Context

본 플랫폼의 채팅 레이어는 Discord형 실시간 메시징을 제공해야 합니다. 주요 요구사항:

- **실시간 메시지 송수신**: 클래스 내 채널에서 수강생·강사·조교 간 즉시 메시지 전달
- **Presence**: 온라인/오프라인 상태 표시
- **성능 목표**: 메시지 도착 p95 < 200ms (PROJECT_CONTEXT 4.3)
- **규모**: 피크 동접 300~400명, 여유치 800명 대응 설계
- **수평 확장**: 서버 인스턴스가 여러 대일 때 메시지 브로드캐스트 보장
- **탭 전환 연속성**: 화상 탭으로 전환해도 채팅 연결 유지
- **이벤트 계약**: 프론트·백엔드가 동일한 타입으로 이벤트 정의 (`packages/shared/src/events`)
- **Phase 1 일정**: Week 2에 채팅 코어 완성, 4주 POC 내 안정화

현재 멋사는 Rocket.Chat을 커뮤니티·질의응답에 사용 중이나, 탭 전환 UX 통합과 커스터마이징 부담 때문에 자체 구현으로 결정되었습니다.

## Options Considered

### Option A: Socket.io 4.x + Redis Adapter

- 설명: Socket.io를 실시간 통신 레이어로 사용하고, Redis Adapter로 다중 서버 인스턴스 간 메시지 브로드캐스트를 처리
- 장점
  - 자동 재연결, 폴백(WebSocket → long polling), 룸/네임스페이스 내장
  - Redis Adapter로 수평 확장이 설정 한 줄로 해결
  - TypeScript 타입 지원 우수 (서버·클라이언트 이벤트 타입 공유)
  - 팀 경험 보유 (PROJECT_CONTEXT 4.1)
  - Acknowledgement 패턴 내장 — 메시지 전달 확인에 적합
  - 셀프호스팅, 추가 비용 없음
  - 커뮤니티·생태계 성숙 (10년+)
- 단점
  - Socket.io 프로토콜 오버헤드 (순수 WebSocket 대비)
  - 클라이언트가 Socket.io 전용 라이브러리 필요 (표준 WebSocket 클라이언트 불가)
  - 극한 규모(만 단위 CCU)에서는 전용 메시지 브로커 필요
- 예상 비용: 3~5일 (서버 + 클라이언트 + Redis 연동)

### Option B: Pusher / Ably (SaaS)

- 설명: 관리형 실시간 메시징 서비스에 위임
- 장점
  - 인프라 관리 불필요
  - 글로벌 분산, 즉시 확장
  - Presence 채널 내장
- 단점
  - 월 운영 비용: Pusher 기준 200 CCU 무료, 이후 $49/월~, 규모 확장 시 $200+/월
  - 내부 교육 플랫폼에 외부 SaaS 의존 — 데이터 주권 우려
  - 메시지 크기·빈도 제한 (Pusher: 메시지당 10KB, 초당 10개)
  - 커스텀 이벤트 라우팅 제약
  - 장애 시 대체 수단 없음
- 예상 비용: 1~2일 (설정) + 월 $100~300

### Option C: 순수 WebSocket (ws 라이브러리)

- 설명: Node.js `ws` 라이브러리로 WebSocket 서버를 직접 구현
- 장점
  - 프로토콜 오버헤드 최소 — 최고 성능
  - 표준 WebSocket API 사용 가능
  - 완전한 제어권
- 단점
  - 재연결, 하트비트, 룸 관리, 브로드캐스트를 모두 직접 구현
  - 다중 서버 인스턴스 간 메시지 라우팅 직접 구현 (Redis Pub/Sub 직접 연동)
  - 바이너리 프레이밍, 버퍼링, 백프레셔 처리 직접 구현
  - Phase 1 일정에 부적합 — 안정적인 실시간 레이어를 밑바닥부터 만드는 데 2~3주
- 예상 비용: 2~3주

### Option D: Rocket.Chat 재활용

- 설명: 기존 Rocket.Chat 인스턴스를 iframe 또는 SDK로 통합
- 장점
  - 이미 운영 중인 인프라 활용
  - 채팅 기능 완성도 높음 (스레드, 검색, 파일 등)
  - SSO 설정 자산 일부 재사용 가능
- 단점
  - 탭 전환 UX 통합 어려움 — iframe 내 별도 앱으로 동작
  - 커스터마이징 부담 큼 (교육용 맥락에 맞는 UI 변경)
  - Rocket.Chat SDK의 타입 지원 빈약
  - 우리 디자인 시스템(Tailwind + shadcn/ui)과 일관성 유지 불가
  - 두 개 독립 시스템의 상태 동기화 복잡도
- 예상 비용: 2~3주 (통합 + 커스터마이징)

### Option E: Matrix 프로토콜 (Synapse)

- 설명: Matrix 오픈 프로토콜 + Synapse 서버로 채팅 구현
- 장점
  - E2E 암호화 내장
  - 연합(Federation) 지원 — 외부 서버와 통신 가능
  - 풍부한 기능 (스레드, 리액션, 파일, 검색)
- 단점
  - 내부 교육 플랫폼에 연합(federation) 불필요 — 오버스펙
  - Synapse 서버 리소스 요구량 높음 (Python 기반, 메모리 집약적)
  - Matrix SDK 학습 곡선 높음
  - 우리 스택(TypeScript/Next.js)과의 통합이 자연스럽지 않음
  - Phase 1 일정에 부적합
- 예상 비용: 3~4주

## Decision

**Option A (Socket.io 4.x + Redis Adapter)** 채택.

이유:

1. **Phase 1 속도**: 룸·네임스페이스·재연결·ack가 내장되어 채팅 코어를 Week 2에 완성 가능
2. **수평 확장**: Redis Adapter 한 줄 설정으로 다중 인스턴스 브로드캐스트 해결
3. **타입 안전**: 서버·클라이언트 이벤트 계약을 `packages/shared`에서 공유 — CONVENTIONS 6절과 일관
4. **비용**: 셀프호스팅, Redis는 이미 인프라에 포함 (Docker Compose)
5. **팀 경험**: 검증된 기술, 디버깅 역량 보유
6. **규모 적정**: 800 CCU는 Socket.io + Redis Adapter로 충분히 대응 가능

## Consequences

### Positive

- 채팅·Presence 기본 기능을 Week 2 내 구현 가능
- Redis를 통한 수평 확장으로 Phase 2 규모 증가에도 대응
- 이벤트 계약 타입 공유로 프론트·백엔드 불일치 방지
- Acknowledgement 패턴으로 낙관적 업데이트 + 실패 롤백 자연스러움

### Negative

- Socket.io 프로토콜 오버헤드 (순수 WebSocket 대비 ~20% 추가 페이로드)
- Socket.io 전용 클라이언트 라이브러리 필수 — 향후 모바일 네이티브 앱에서도 Socket.io 클라이언트 필요
- Redis 단일 장애 지점 — Phase 2에서 Redis Sentinel/Cluster 검토 필요

### Neutral

- Presence 로직은 Socket.io 이벤트 + Redis 기반으로 구현 (별도 Presence 서비스 아님)
- Phase 2 채팅 고도화(스레드, 파일, 검색)는 Socket.io 위에 추가 구현

## Implementation Notes

### 서버 구조

```
apps/api/src/
├── socket/
│   ├── index.ts          # Socket.io 서버 초기화 + Redis Adapter
│   ├── middleware/
│   │   └── auth.ts       # JWT 검증 미들웨어
│   ├── handlers/
│   │   ├── chat.ts       # 채팅 이벤트 핸들러
│   │   └── presence.ts   # Presence 이벤트 핸들러
│   └── namespaces.ts     # 네임스페이스 정의
```

### 이벤트 계약 (CONVENTIONS 6절 준수)

```typescript
// packages/shared/src/events/chat.ts
export interface ServerToClientEvents {
  'chat:message:received': (payload: Message) => void;
  'chat:message:updated': (payload: Message) => void;
  'chat:message:deleted': (payload: { messageId: string }) => void;
}

export interface ClientToServerEvents {
  'chat:message:send': (
    payload: SendMessageInput,
    ack: (result: Result<{ messageId: string }>) => void
  ) => void;
}
```

### Redis Adapter 설정

```typescript
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'redis';

const pubClient = createClient({ url: config.redis.url });
const subClient = pubClient.duplicate();
io.adapter(createAdapter(pubClient, subClient));
```

### 연결 인증 (ADR-002 연계)

- Socket.io handshake 시 `auth.token`으로 JWT 전달
- 서버 미들웨어에서 JWT 검증 후 `socket.data.user`에 사용자 정보 저장
- 토큰 만료 시 클라이언트에 `auth:token:expired` 이벤트 발송 → 클라이언트가 refresh 후 재연결

### 룸 전략

- 채널별 룸: `channel:{channelId}`
- 클래스별 룸: `class:{classId}` (공지 등 클래스 단위 브로드캐스트)
- 사용자별 룸: `user:{userId}` (DM, 개인 알림)

## Revisit Triggers

- 동시접속 1,000명 초과 시 — Redis Cluster 또는 전용 메시지 브로커(NATS, Kafka) 검토
- 메시지 p95 지연 200ms 초과 시 — 프로토콜 오버헤드 분석, 순수 WebSocket 전환 검토
- 모바일 네이티브 앱 개발 시 — Socket.io 클라이언트 호환성 재확인
- Phase 2 채팅 고도화에서 Socket.io 추상화가 제약이 될 경우

## References

- [Socket.io v4 Documentation](https://socket.io/docs/v4/)
- [Socket.io Redis Adapter](https://socket.io/docs/v4/redis-adapter/)
- [Socket.io TypeScript Support](https://socket.io/docs/v4/typescript/)
- PROJECT_CONTEXT.md Section 4.1, 4.2
