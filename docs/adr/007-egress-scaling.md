# ADR-007: Egress Scaling Strategy

- **Status**: **Accepted Phase 1** (2026-05-08 적용 완료, instance-prod-campfire-egress-1 가동)
- **Date**: 2026-05-06 (초안), 2026-05-08 (Phase 1 적용)
- **Deciders**: 재헌
- **Related**: ADR-004 LiveKit, ADR-005 LiveKit Multi-Node Scaling, spec 2026-05-06 auto-recording, spec 2026-05-08-egress-separation

## Context

Spec `2026-05-06-auto-recording`로 화상 강의 자동 녹화를 도입. 사용자가 동시 진행 **10~20개 강의**를 상정함.

LiveKit Egress의 RoomComposite 모드는 강의 룸당 Chrome 1 인스턴스 + ffmpeg encoding 프로세스가 상시 점유. 공식 권장:

> Allocate at least **4 vCPU and 8 GB RAM per egress instance**. A single instance handles **1~2 concurrent room composite recordings** safely. ([LiveKit Egress Deployment](https://docs.livekit.io/home/self-hosting/egress/))

`room_composite_cpu_cost: 1.5` (현재 설정), `room_composite_max_concurrent` 미설정.

### 현재 인프라 (Phase 0 — 본 ADR 적용 전)

```
campfire-server (OCI A1.Flex 2 vCPU / 11 GB RAM, 단일 호스트)
  ├─ campfire-livekit  (SFU)
  ├─ campfire-egress   (녹화 워커, resource limit 없음)
  ├─ campfire-web / admin / api / nginx / postgres / redis
  ├─ campfire-grafana / prometheus / loki / promtail / alertmanager
  └─ campfire-egress 외 모든 컨테이너가 동일 vCPU pool 공유
```

이 구성에서 동시 녹화 capacity는 보수적으로 **1~2건**. 3건 시작 시 SFU CPU 경합 → 강의 자체 품질 저하 위험.

### 해결해야 할 문제

1. 동시 10~20 녹화를 어떻게 수용할 것인가
2. egress가 SFU/web stack에 영향 주지 않도록 격리
3. 워커 장애 시 진행 중 녹화 유실 최소화
4. 자가 호스팅 정책 유지 (사용자 결정)
5. 단계별 마이그레이션 — 운영 중단 최소화

## Options Considered

### Option A: 단일 호스트 vertical scale

OCI A1.Flex 2 vCPU → 16 vCPU + 32 GB로 키움.

- ✅ 인프라 분리 없음, 운영 단순
- ❌ 16 vCPU도 동시 10건은 빠듯 (egress 외 stack도 점유). 20건은 사실상 불가
- ❌ 호스트 한 대 장애 시 강의 + 녹화 동시 중단
- ❌ 비용 증가가 단계적이지 않음 (한 번에 vertical scale)

**판정**: 단기 미봉책. 채택하지 않음.

### Option B: Egress 전용 호스트 N대 + Redis 분산 (LiveKit 공식 권장)

LiveKit egress는 Redis pub/sub로 큐 기반 분산 워커 패턴 지원. 별도 호스트 N대를 띄우면 LiveKit이 자동으로 워커 부하 분산.

```
campfire-main-server (4 vCPU / 16 GB)              ← LiveKit + web/admin/api/postgres/redis/observability
campfire-egress-1 (4 vCPU / 8 GB, egress only)     ← 동시 2건
campfire-egress-2 (4 vCPU / 8 GB, egress only)     ← 동시 2건
...
campfire-egress-N (...)
```

워커 등록은 모두 같은 Redis(메인 서버의 redis)를 가리키게 하고 LiveKit URL/key/secret만 공유.

- ✅ 동시 녹화량에 따라 워커 N대 추가/제거로 단계 scaling
- ✅ egress 호스트 장애 시 다른 호스트가 신규 녹화 받음 (단, 진행 중 1건은 유실)
- ✅ SFU·web stack 영향 0
- ✅ LiveKit 공식 패턴 — 운영 사례 검증됨
- ❌ 호스트 N대 비용 (OCI A1.Flex 4 vCPU 기준 월 $X — 산정 필요)
- ❌ 신규 호스트 provisioning, ansible/terraform 등 자동화 필요

**판정**: 채택. 단계적 scaling 가능.

### Option C: LiveKit Cloud egress

자기 LiveKit는 그대로 두고 egress만 Cloud에 위임.

- ✅ 인프라 zero, 분당 과금
- ✅ 한국 리전 latency OK 가능
- ❌ 사용자가 자가 호스팅 정책 명시 → **결정 시 제외**

## Decision

**Option B 채택**: Egress 전용 호스트 N대 + LiveKit 표준 Redis 분산 패턴. 단계적 scaling.

### 호스트 사양

| 역할 | OCI Shape | vCPU | RAM | 동시 녹화 capacity |
|---|---|---|---|---|
| egress-worker | A1.Flex | 4 | 8 GB | 2건 |
| (대안) | A1.Flex | 8 | 16 GB | 4~5건 |

본 ADR은 4 vCPU / 8 GB 단위로 표준화. 동시 N건 수용 = N/2개 호스트 (보수치).

### Phase 단계

#### **Phase 0 (현재 — 본 ADR 적용 전)**
- 단일 호스트, 모든 컨테이너 함께
- 자동 녹화 도입 시 **동시 1~2건만 안정**. 그 이상은 SFU 영향 우려
- 코드 spec(`2026-05-06-auto-recording`)은 이 시점에 머지 가능. 다만 실 운영 강의 동시 진행은 1~2개로 제한 권장 (운영 정책)

#### **Phase 1 — Egress 1대 분리 (강의 동시 3+ 시점)**
- 새 OCI A1.Flex 4 vCPU / 8 GB 인스턴스 1대 추가 (`campfire-egress-1`)
- 메인 서버에서 egress 컨테이너 제거, 새 호스트에서 동일 image + 동일 Redis URL로 기동
- LiveKit URL은 메인 서버의 LiveKit 가리킴 (`http://메인-private-IP:7880`)
- 기대 capacity: 동시 2건 안정, 메인 서버 부하 감소
- terraform/ansible 또는 cloud-init 스크립트로 provisioning 자동화

#### **Phase 2 — Egress N대 (동시 5+ 시점)**
- egress-2, egress-3 등 추가. 각 4 vCPU / 8 GB
- LiveKit이 Redis로 자동 부하 분산
- 동시 10건 → 5대, 동시 20건 → 10대
- Prometheus alert: `egress_active_count / egress_total_capacity > 0.7`이면 추가 호스트 prov 트리거

#### **Phase 3 (장기, ADR-005 multi-node와 통합)**
- LiveKit 자체도 multinode → SFU도 호스트 N대
- 강의 룸 분배 + egress 워커 분배 모두 Redis 기반
- 강의 1000+ 동시도 가능

### 운영 가드레일

1. **Capacity alert** — 호스트 vCPU > 80%, RAM > 80%, egress active count > capacity * 0.7 시 Slack 알림 (현재 alertmanager에 연결)
2. **녹화 동시 hard cap** — `room_composite_max_concurrent` 명시 설정. capacity 초과 시 새 녹화는 큐 대기, 5분 timeout 후 실패 → DB Recording row status=FAILED로 기록
3. **장애 복구** — egress 호스트 다운 시 진행 중 녹화는 유실 (LiveKit egress는 in-flight resume 미지원). 운영자가 재시작은 못하고 admin /recordings에서 status=FAILED로 표시 → 강사에 강의 종료 후 알림. 향후 reconciliation cron으로 자동 마킹.
4. **Redis 장애** — 단일 Redis 인스턴스 장애 시 egress 큐 + LiveKit 신호 전체 장애. ADR-005에서 다루는 Redis HA(sentinel 또는 cluster)에 의존.

## Consequences

### 긍정
- 강의 동시성 N에 비례하여 egress 호스트 추가만으로 scaling
- SFU 안정성 영향 0
- 자가 호스팅 정책 유지

### 부정
- 호스트 N대 OCI 비용 (월 estimate 필요 — terraform 비용 모듈 또는 OCI 계산기로 별 산출)
- provisioning/배포 자동화 필요 — ansible 또는 terraform module 추가
- 호스트 1대 장애 시 진행 중 녹화 1건은 유실 (수용 가능 수준)

## 비용 추정 (러프)

OCI A1.Flex (Always Free 한도 내 약 4 OCPU / 24 GB 무료, 초과는 시간당 과금) 기준:

| Phase | 추가 호스트 | OCPU | RAM | 추정 월 비용 (USD) |
|---|---|---|---|---|
| 0 (현재) | 0 | — | — | $0 (Always Free 활용 중 가정) |
| 1 | egress-1 (1대) | 2 OCPU | 8 GB | ~$25 (Always Free 한도 절반 가량) |
| 2 (동시 10건) | egress 5대 | 10 OCPU | 40 GB | ~$120 |
| 2 (동시 20건) | egress 10대 | 20 OCPU | 80 GB | ~$240 |

※ 실제 OCI 가격·할인·Free Tier 적용에 따라 변동. terraform `infra/terraform/`에 module 추가 시점에 정밀 산정.

## Action Items

- [ ] Phase 1 진입 결정 (강의 동시 3+ 도달 시점, 또는 spec 머지 후 1차 운영에서 capacity alert 발생 시)
- [ ] `infra/terraform/`에 `egress_worker.tf` module 작성 — count 변수로 N대 prov
- [ ] `infra/scripts/provision-egress-host.sh` cloud-init용 스크립트 (docker pull livekit/egress + .env 주입 + redis 연결)
- [ ] `livekit.yml`에 `room_composite_max_concurrent` 명시 (호스트당 2)
- [ ] Prometheus alert rule 추가: egress capacity ratio
- [ ] reconciliation cron — `listEgress` API와 DB 비교, in-flight 시간 초과 row를 FAILED 처리
- [ ] Phase 2 트리거 조건 명문화 (동시 5+ or 거부율 > 5%)
- [ ] **admin /monitoring 멀티 호스트 확장** — 현재 host-metrics route는 단일 호스트 가정(firstValue로 첫 결과만). Phase 1 진입 시 호스트별 카드 + role 라벨링 + 녹화 capacity 호스트 수 비례 계산. RUNBOOK §2-7 참조.

## Open Questions

- OCI Always Free 한도(4 OCPU / 24 GB)를 메인 + egress-1로 분배할지, 새 paid instance를 쓸지 — 비용 결정
- ansible vs terraform 자동화 도구 선택 (현 레포는 terraform 사용 중 — 통일 권장)
- LiveKit Cloud egress 임시 활용 옵션 (Phase 0~1 사이 brewery period) — 자가 호스팅 정책상 비채택이지만 비상 대응용으로 검토 가치 있음
