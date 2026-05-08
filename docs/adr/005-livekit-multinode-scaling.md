# ADR-005: LiveKit Multi-Node Scaling Strategy

- **Status**: **Phase 2.0 진입 (2026-05-08)** — instance-prod-campfire-livekit-1 분리, redis 분산 모드 활성. 다중 SFU 노드는 Phase 3 (별 spec)에서.
- **Date**: 2026-04-24 (초안), 2026-05-08 (Phase 2.0 적용)
- **Deciders**: 재헌
- **Related**: ADR-004 (LiveKit 선택), ROADMAP Phase 2, PROJECT_CONTEXT §2.2 규모, spec 2026-05-08-sfu-separation

## Context

Campfire는 내부 교육 플랫폼으로, Phase 2 이후 다음과 같은 규모로 운영될 것으로 예상됩니다.

- 클래스당 50~100명 규모
- 월 1개 이상 신규 클래스 개설
- 동시 진행 피크: 3~4개 클래스 (라이브 수업 시간대 중첩)
- 피크 동접 목표: 300~400명 (여유치 포함 800명 대응 설계)

현재(Phase 1 POC) 구성은 **단일 LiveKit 인스턴스**입니다.

```
campfire-server (OCI A1.Flex 2 OCPU / 12GB)
  └─ campfire-livekit (단일 인스턴스, Redis 미연결)
```

이 구성은 POC에는 충분하지만, 위 규모를 감당하지 못합니다. Phase 2 진입 전 확장 전략을 확정해야 합니다.

### LiveKit 확장의 핵심 제약

LiveKit은 **하나의 Room이 반드시 하나의 노드에서만 처리**됩니다. 여러 노드를 띄워도:

- ✅ 가능: 여러 Room을 여러 노드에 분산
- ❌ 불가능: 단일 Room의 참가자를 여러 노드로 분산

따라서 "100명 강의실 1개"는 노드 1대의 물리 한계 안에 들어가야 하고, 확장은 **여러 강의실을 여러 노드에 분배**하는 방식으로 이루어집니다.

### 해결해야 할 문제

1. 동시 진행 3~4개 클래스를 어떻게 여러 노드에 분산시킬 것인가
2. 새 Room 생성 시 어느 노드에 배정할 것인가 (자동 vs 수동)
3. 클라이언트가 어떻게 올바른 노드에 연결되는가
4. 노드 장애 시 진행 중인 수업을 어떻게 보호할 것인가
5. 언제 노드를 추가하고 언제 줄일 것인가 (스케일링 정책)
6. 전체 구성의 운영 복잡도를 감당 가능한 수준으로 유지할 것

## Options Considered

### Option A: Redis 기반 분산 클러스터 (공식 권장 방식)

**구성도**

```
              [Client Browser]
                    │
         ┌──────────┴──────────┐
         │                     │
    ① Signaling           ③ Media (UDP)
    (WebSocket)            (직접 연결)
         │                     │
         ▼                     ▼
    ┌─────────┐
    │   LB    │  OCI Load Balancer / nginx
    │ (TCP)   │  least-connections + source IP sticky
    └────┬────┘
         │
   ┌─────┼─────┬─────┐
   ▼     ▼     ▼     ▼
 [LK-1][LK-2][LK-3][LK-4]  ← LiveKit 노드들 (각자 Public IP)
   │     │     │     │
   └─────┴──┬──┴─────┘
            │ ② State/RPC
            ▼
      ┌───────────┐
      │   Redis   │  Room 배정·노드 상태·시그널링 브릿지
      │ (Sentinel)│
      └───────────┘
            │
      ┌─────▼─────┐
      │  coturn   │  NAT 우회
      └───────────┘
```

- **Redis**: Room ↔ Node 매핑, 노드 상태 집계, 노드 간 시그널링 중계
- **LB**: WebSocket 진입점 분산
- **각 LiveKit 노드**: 자체 Public IP + UDP 포트 보유 (미디어 직통 연결)
- **coturn**: NAT 우회용 TURN 서버 (별도 운영)

**장점**
- LiveKit 공식 권장 방식, 검증된 패턴
- 노드 추가가 "Redis 연결만 하면 자동 합류" 수준으로 단순
- Room 배정이 부하 기반으로 자동 수행됨
- Signaling Bridge로 클라이언트가 어느 노드에 붙어도 자동 라우팅

**단점**
- 구성 요소 증가 (Redis, LB, TURN, 다중 LiveKit)
- Redis가 단일 실패점이 될 수 있음 → Sentinel 또는 관리형 Redis 필요
- 운영 모니터링 대상이 늘어남

**예상 비용 (OCI 기준, 월)**
- LiveKit 노드 3대 (A1.Flex 4 OCPU / 24GB): 무료 티어 한도 내 or 저비용
- Redis: 관리형 또는 소형 VM 1대
- LB: OCI Load Balancer Small
- coturn: 4 OCPU / 8GB × 1~2대
- 대역폭 비용 별도

### Option B: 단일 대형 노드 스케일 업

서버 하나를 최대 스펙까지 키워서 대응.

**장점**
- 운영 복잡도 최소 (현재 구성 그대로)
- Redis·LB·다중 노드 관리 불필요
- 디버깅 쉬움

**단점**
- 단일 실패점 (노드 1대 장애 = 전체 서비스 중단)
- 수직 확장 한계 명확 (OCI A1.Flex 최대 80 OCPU까지 가능하나 단일 룸은 여전히 한 노드에 종속)
- **여러 강의 동시 진행 시** 한 서버의 CPU·대역폭 포화로 전 강의 품질 저하 위험 (장애 격리 불가)
- 비용 대비 효율 나쁨 (코어 수 증가 시 선형 효율 아님)

**기각 사유**: 단일 노드는 장애 격리가 불가능합니다. Phase 2 목표인 "동시 3~4개 강의 안정 운영"에 부적합.

### Option C: Kubernetes 기반 오토스케일링

OCI Container Engine for Kubernetes(OKE) + LiveKit Helm Chart로 Pod 단위 운영.

**장점**
- Pod 자동 재시작, 헬스체크, 롤링 업데이트 기본 지원
- 리소스 기반 자동 스케일링(HPA) 가능
- 설정 재현성 높음

**단점**
- LiveKit은 `hostNetwork: true` 필수 → Pod당 노드 1개 제약 (사실상 VM과 차이 적음)
- K8s 운영 학습 곡선 가파름
- 진행 중인 Room이 있는 Pod는 함부로 종료 불가 → graceful shutdown 복잡
- Campfire 현재 팀 규모·Phase 2 일정에 과도함

**기각 사유**: 2026 4월 시점 팀 규모와 Phase 2 일정에 오버엔지니어링. Phase 3 이후 재검토 대상.

### Option D: LiveKit Cloud 매니지드

LiveKit 공식 클라우드 서비스로 이전.

**장점**
- 스케일링·업그레이드·모니터링 전면 위임
- 엔지니어링 공수 최소
- 글로벌 엣지 네트워크 자동 활용

**단점**
- 월 운영 비용 (사용량 기반, 수백만 원 단위 가능)
- 데이터 주권 이슈 (내부 교육 데이터 외부 경유)
- 기존 OCI 인프라 자산 활용 불가
- 커스텀 TURN·네트워크 정책 제약

**기각 사유**: PROJECT_CONTEXT §1.3 "명시적으로 목표로 하지 않는 것"에서 외부 의존 최소화 방향과 충돌. 다만 **장애 시 임시 fallback 옵션**으로 가치 있음 → 별도 ADR에서 재검토 권장.

## Decision

**Option A (Redis 기반 분산 클러스터) 채택.**

선택 이유:

1. LiveKit 공식 권장 아키텍처로 장기 유지보수 부담 최소
2. 장애 격리 가능 (한 노드 다운 ≠ 전체 서비스 다운)
3. 점진적 확장 가능 (노드 1대 → 2대 → N대)
4. Campfire 규모(피크 400명, 동시 3~4 클래스)에 적정
5. 기존 OCI 자산 활용 가능
6. Phase 1 구성(단일 LiveKit + 미연결 Redis)에서 "Redis 연결 활성화 + 노드 추가"로 자연스러운 전환 경로 확보

## Consequences

### Positive

- **장애 격리**: 한 노드 장애가 다른 강의실에 영향 없음
- **점진적 확장**: 피크 예상에 맞춰 노드 사전 추가 가능
- **관리형 Redis 선택지**: OCI Redis 서비스 또는 자체 Sentinel 중 선택
- **운영 가시성**: 각 노드별 CPU·대역폭·Room 수 독립 관측 가능
- **다중 강의 병렬 운영**: NodeSelector로 강의실별 노드 고정 가능
- **Phase 1 → Phase 2 전환 부드러움**: 기존 단일 노드 구성에서 설정 추가 수준으로 확장

### Negative

- **인프라 구성 요소 증가**: Redis, LB, coturn, 다중 LiveKit 노드 → 모니터링 대상 확대
- **Redis 의존성**: Redis 장애 시 Room 배정 불가 → Sentinel 또는 관리형 필수
- **네트워크 설정 복잡도**: 각 노드 Public IP + UDP 포트 범위 개방 필요
- **운영 비용 증가**: 노드 수에 비례해 컴퓨트·대역폭 비용 상승
- **TURN 서버 필수**: 사내망·모바일 환경 대응 위해 별도 운영 불가피

### Neutral

- **하나의 Room은 하나의 노드** 제약은 유지됨 (Option A의 특성이 아니라 LiveKit 본질)
- **진짜 자동 스케일링은 아님**: 진행 중 Room이 있는 노드는 종료 불가, graceful shutdown 절차 필요

## Implementation Notes

### 단계별 전환 로드맵

**Phase 1 (현재, POC)**: 단일 노드, Redis 미연결
```
[Client] → nginx → [LiveKit 단일]
```

**Phase 2.0 (베타 초기)**: Redis 연결, 노드 2대 구성
```
[Client] → LB → [LiveKit-1][LiveKit-2]
                      ↓
                   [Redis]
                      ↓
                  [coturn]
```

**Phase 2.5 (베타 중기)**: 노드 3~4대, NodeSelector 적용
- 강의실 → 노드 매핑 규칙 적용
- Prometheus 메트릭 기반 부하 모니터링

**Phase 3 (프로덕션)**: Redis Sentinel, coturn 이중화, 다중 가용 영역
- Redis HA 구성
- coturn 2대 이중화
- OCI 멀티 AZ 배치

### 필수 설정 항목

**1. LiveKit config (모든 노드 공통)**

```yaml
# livekit.yaml
port: 7880
rtc:
  tcp_port: 7881
  port_range_start: 50000
  port_range_end: 60000
  use_external_ip: true   # Public IP 자동 감지

redis:
  address: redis.campfire.internal:6379
  # Sentinel 구성 시
  # sentinel_master_name: mymaster
  # sentinel_addresses:
  #   - sentinel-1:26379
  #   - sentinel-2:26379

turn:
  enabled: true
  domain: turn.campfire.likelion.net
  # 프로덕션은 외부 coturn 권장

node_ip: auto  # Public IP 자동 감지
```

**2. 각 노드 방화벽 / Security List**

- TCP 7880 (WebSocket, LB에서만 수신)
- TCP 7881 (WebRTC over TCP, 전 세계 개방)
- UDP 50000-60000 (WebRTC 미디어, 전 세계 개방)
- TCP/UDP 3478 (TURN, coturn 서버에)
- TCP 5349 (TURN over TLS)

**3. Load Balancer 설정**

- 프로토콜: TCP (WebSocket pass-through)
- 알고리즘: `least_connections`
- Sticky Session: Source IP 기반 (권장, 필수는 아님)
- Health Check: `GET /` on port 7880, 5초 간격
- **중요**: LB는 시그널링(WebSocket)만 라우팅. 미디어(UDP)는 클라이언트가 노드에 직접 연결

**4. Redis 구성**

- Phase 2.0: 단일 Redis (현재 Campfire Redis 재활용 가능)
- Phase 3: Redis Sentinel 또는 OCI Cache with Redis 관리형
- maxmemory-policy: `noeviction` (Room 상태 손실 방지)
- 백업: RDB 스냅샷 활성화

**5. coturn 구성**

```conf
# coturn.conf (요약)
listening-port=3478
tls-listening-port=5349
listening-ip=<public_ip>
external-ip=<public_ip>
realm=turn.campfire.likelion.net
use-auth-secret
static-auth-secret=<long_random_secret>
total-quota=1000
```

LiveKit config에 TURN 정보 등록:
```yaml
turn_servers:
  - host: turn.campfire.likelion.net
    port: 3478
    protocol: udp
    username: <dynamic>
    credential: <dynamic>
```

### Room 배정 전략

**기본 전략: 자동 (CPU 부하 기반)**

LiveKit 기본 NodeSelector(`CpuLoadLimit`)가 각 노드 CPU 부하를 보고 최저 부하 노드에 Room 배정.

**고급 전략: 수동 고정 (교육용 특화)**

특정 강의실을 특정 노드에 고정하고 싶을 때:

```typescript
// apps/api/src/livekit/room.service.ts
const roomService = new RoomServiceClient(url, key, secret);
await roomService.createRoom({
  name: `class-${classId}-session-${sessionId}`,
  nodeId: 'livekit-node-2',  // 수동 지정
  emptyTimeout: 10 * 60,
  maxParticipants: 150,
});
```

용도:
- VIP 강의를 고성능 노드에 고정
- 특정 강의의 녹화 품질 보장
- 디버깅 시 노드 격리

### 스케일링 정책

**스케일 아웃 (노드 추가)**

트리거:
- 기존 노드 평균 CPU > 60% 5분 지속
- 피크 시간대 30분 전 (수동 사전 확장)
- 동시 Room 수가 노드 수 × 2 초과

절차:
1. 새 VM 프로비저닝 (Terraform)
2. LiveKit 배포, Redis 연결
3. LB에 노드 추가
4. Redis에 자동 등록 → 새 Room부터 배정 시작

**스케일 인 (노드 제거)**

원칙: 진행 중인 Room이 있는 노드는 절대 종료 금지.

절차:
1. 노드를 드레인 모드로 전환 (신규 Room 배정 중단)
   ```bash
   curl -X POST http://<node>:7880/twirp/livekit.NodeService/Drain
   ```
2. 기존 Room 자연 종료 대기 (최대 3시간)
3. Room 0개 확인 후 LB에서 제거
4. VM 종료

**자동화 여부**: Phase 2에선 **수동 스케일링**. 자동화는 Phase 3 이후 검토.

### 관측 필수 항목

Prometheus 메트릭으로 노드별 수집:

- `livekit_room_total` - 현재 Room 수
- `livekit_participant_total` - 현재 참가자 수
- `livekit_node_cpu_load` - CPU 부하
- `livekit_packets_sent_total` / `livekit_packets_received_total` - 패킷 처리량
- `livekit_connection_quality` - 연결 품질 분포

Grafana 대시보드 구성:
- 노드별 CPU·메모리·대역폭
- Room 분포 (어느 Room이 어느 노드에)
- 참가자 수 시계열
- 연결 실패율

### Webhook 활용

LiveKit Webhook으로 Room 이벤트를 Campfire API가 수신:

```typescript
// apps/api/src/livekit/webhook.handler.ts
router.post('/livekit/webhook', async (req, res) => {
  const event = await receiver.receive(req.body, req.headers.authorization);
  switch (event.event) {
    case 'room_started':
      await attendanceService.markSessionStart(event.room);
      break;
    case 'participant_joined':
      await attendanceService.markAttendance(event.room, event.participant);
      break;
    case 'participant_left':
      await attendanceService.markLeave(event.room, event.participant);
      break;
    case 'room_finished':
      await recordingService.finalize(event.room);
      break;
  }
});
```

이 방식은 노드가 분산되어도 Campfire API 관점에선 투명하게 동작합니다.

### Review Gate

CONSTITUTION §1.2에 따라 다음 경로는 Review Gate 영역으로 추가:

```
infra/livekit/**
infra/redis/**
infra/coturn/**
infra/terraform/livekit-*.tf
apps/api/src/livekit/node-selector.ts
```

## Revisit Triggers

다음 조건 발생 시 이 ADR을 재검토합니다:

- **동접 피크 800명 초과** → 노드 수 증설 또는 Redis HA 전환 검토
- **단일 강의 참가자 200명 초과 요구** → LiveKit 단일 Room 한계 확인 후 구조 변경 검토
- **Redis 장애로 전체 서비스 중단 발생** → Sentinel 또는 관리형 Redis 전환
- **자동 스케일링 필요성 부각** → Kubernetes(OKE) 기반 재설계 검토 (Option C 재검토)
- **운영 인력 부족으로 셀프호스팅 부담 과도** → LiveKit Cloud 부분 도입 검토 (Option D 재검토)
- **멀티 리전(일본·동남아) 수강생 요구 발생** → 리전별 노드 배치 + 지오 라우팅 설계

## References

### 공식 문서
- [LiveKit Distributed Multi-Region](https://docs.livekit.io/transport/self-hosting/distributed/)
- [LiveKit Deployment Guide](https://docs.livekit.io/transport/self-hosting/deployment/)
- [LiveKit Kubernetes Helm Chart](https://docs.livekit.io/transport/self-hosting/kubernetes/)
- [LiveKit Benchmarks](https://docs.livekit.io/transport/self-hosting/benchmark/)

### 아키텍처 심화
- [LiveKit System Architecture (DeepWiki)](https://deepwiki.com/livekit/livekit/1.1-system-architecture-overview)
- [LiveKit Client Connection Flow (DeepWiki)](https://deepwiki.com/livekit/livekit/4.1-client-connection-flow)

### 관련 ADR
- ADR-001: Monorepo Structure (Turborepo)
- ADR-002: Authentication Strategy (NextAuth + JWT) *(예정)*
- ADR-003: Realtime Communication Stack (Socket.io + Redis) *(예정)*
- ADR-004: Video Media Server (LiveKit) *(예정)*

## Update History

- 2026-04-24: 초안 작성
