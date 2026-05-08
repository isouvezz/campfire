# SFU(LiveKit) 호스트 분리 (ADR-005 Phase 2.0 + ADR-007 Phase 1 후속) — Design

- **작성일**: 2026-05-08
- **상태**: Approved
- **Tier**: 1 (인프라 + downtime 발생, Review Gate)
- **Related**: ADR-005 LiveKit Multi-Node, ADR-007 Egress Scaling, spec 2026-05-08-egress-separation (Sprint 1)

## 1. 문제

Sprint 1 완료로 egress는 별 호스트로 격리됨. 그러나 LiveKit SFU는 여전히 메인 web-1 호스트에 동거:
- web 배포 / 컨테이너 재기동이 진행 중 강의에 영향
- web-1 (2 OCPU)이 SFU + web stack + postgres + redis 모두 처리 — 동접 1000명 + 강의 5~10건 동시 운영에 부족
- web-1 다운 = 모든 강의 즉시 끊김 (단일 점)

목표: **LiveKit을 별 호스트 (16 OCPU / 64 GB)로 분리. 강의 동시성 안정화 + web 배포 격리.**

## 2. 정책 (사용자 결정)

| 항목 | 결정 |
|---|---|
| **호스트 사양** | OCI A1.Flex 16 OCPU / 64 GB / 50 GB |
| **컨테이너 구성** | livekit-server 단일 컨테이너 + node-exporter + cadvisor |
| **호스트 이름** | `instance-prod-campfire-livekit-1` |
| **TLS/signaling 라우팅** | nginx(web-1) reverse proxy 유지 — `wss://campfire.lionverse.io/livekit/` → `ws://<livekit-1-private>:7880`. 클라이언트 코드/도메인 변경 0 |
| **redis 위치** | web-1에 그대로 (Sprint 1과 동일). livekit-1이 web-1 private IP의 6379 접근 |
| **강의 시간 인원** | 단일 강의 최대 200명, 평균 50~100명, 일 5~8시간 강의 (주중) |
| **port range** | UDP 50000-60000 (단일 7882 → 표준 범위로 확장 — 1000 동접 대비) |
| **마이그레이션 downtime** | 1~3분 수용 (off-hours 권장). LiveKit SDK 자동 reconnect로 클라이언트 복구 5~10초 |
| **HA / cold standby** | Phase 4 검토 (별 spec) |

## 3. 토폴로지 변경

```
[Sprint 1 후 현재]
campfire-server (web-1, 2/12)
├─ web/api/admin/nginx
├─ postgres + redis
├─ observability
└─ livekit (분리 대상)

campfire-egress-1 (24/32)
└─ egress

           ↓ Sprint 2

[Sprint 2 적용 후]
campfire-server (web-1, 2/12) — 그대로
├─ web/api/admin/nginx (livekit upstream만 변경)
├─ postgres + redis
└─ observability

instance-prod-campfire-livekit-1 (16 OCPU / 64 GB) — 신규
├─ livekit-server
├─ node-exporter + cadvisor
└─ public IP for media (UDP 50000-60000)

campfire-egress-1 (24/32) — 그대로
└─ egress (livekit-1 redis 대신 web-1 redis 그대로)
```

## 4. 네트워크 정책

### 4-1. Security List 추가 룰 (livekit-1)

| 방향 | source | port | protocol | 사유 |
|---|---|---|---|---|
| inbound | 0.0.0.0/0 | 22 | TCP | SSH 관리 |
| inbound | 10.0.1.0/24 (subnet) | 7880 | TCP | nginx → signaling (clients are not direct) |
| inbound | 0.0.0.0/0 | 7881 | TCP | TURN/WebRTC TCP fallback |
| inbound | 0.0.0.0/0 | 50000-60000 | UDP | 미디어 (clients direct) |
| inbound | 10.0.1.0/24 | 6789 | TCP | prometheus → livekit metrics |
| inbound | 10.0.1.0/24 | 9100, 8080 | TCP | prometheus → node-exporter/cadvisor |

⚠ 기존 main.tf의 security list는 web-1의 8 룰 (Sprint 1 추가 포함). 신규 livekit-1은 별 security list로 분리하거나 같은 SL 공유.

선택: **같은 security list 공유** (동일 subnet). 이미 web-1 security list에 6379 inbound from subnet이 있어 livekit-1이 redis 접근 가능. livekit-1용 inbound 룰만 추가 (7880 from subnet, 7881/UDP from public, 6789 from subnet).

⚠ 기존 main.tf에 UDP 50000-60000은 없고 7882만 있음 → 7882 룰 제거 + 50000-60000 추가. **동시에 livekit.yml의 port_range도 변경 필요.**

### 4-2. 통신 경로

```
Client (browser)
  ├─ wss://campfire.lionverse.io/livekit/          (signaling, TLS by nginx)
  │     ↓
  │   nginx (web-1) → ws://10.0.1.X:7880 (livekit-1 private)
  │
  ├─ udp://<livekit-1-public-ip>:50000-60000       (미디어, 직접 직통)
  └─ tcp://<livekit-1-public-ip>:7881              (TCP fallback)

LiveKit-1 → web-1 redis 6379 (signaling distributed mode)
LiveKit-1 → web-1 https://campfire.lionverse.io/api/v1/livekit/webhook (webhook, 외부 도메인 경유)
```

## 5. nginx upstream 변경

기존 `infra/nginx/nginx.conf`:
```nginx
location /livekit/ {
    proxy_pass http://campfire-livekit:7880/;   # compose internal
    ...
}
```

변경:
```nginx
location /livekit/ {
    proxy_pass http://<LIVEKIT_PRIVATE_IP>:7880/;
    ...
}
```

`<LIVEKIT_PRIVATE_IP>` 처리 방식:
- nginx config는 env 치환 미지원 → **deploy.sh가 .env의 `LIVEKIT_PRIVATE_IP`로 sed 치환** (livekit.yml과 같은 패턴)
- placeholder: `__LIVEKIT_PRIVATE_IP__`

## 6. LiveKit 컨테이너 설정 (livekit-1)

```yaml
# /opt/livekit/docker-compose.yml (cloud-init이 작성)
services:
  livekit:
    image: livekit/livekit-server:v1.11.0
    container_name: campfire-livekit
    restart: always
    network_mode: host
    volumes:
      - /opt/livekit/livekit.yml:/etc/livekit.yaml:ro
    command: --config /etc/livekit.yaml
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"

  node-exporter: { ... }   # 동일 패턴 (egress와 같음)
  cadvisor: { ... }
```

`/opt/livekit/livekit.yml`:
```yaml
port: 7880
prometheus_port: 6789
rtc:
  tcp_port: 7881
  port_range_start: 50000
  port_range_end: 60000
  use_external_ip: false
  node_ip: <livekit-1 public IP>     # 클라이언트가 ICE candidate로 받는 IP
redis:
  address: <web-1 private IP>:6379
room:
  empty_timeout: 30
  max_participants: 200              # 단일 강의 한도
keys:
  <LIVEKIT_API_KEY>: <LIVEKIT_API_SECRET>
webhook:
  api_key: <LIVEKIT_API_KEY>
  urls:
    - https://campfire.lionverse.io/api/v1/livekit/webhook
```

## 7. web-1 변경 사항

### 7-1. docker-compose.prod.yml
- `livekit` 서비스 블록 삭제 (egress와 같은 패턴)
- 기존 `livekit.yml` placeholder 치환 로직은 deploy.sh에 그대로 — livekit-1 호스트로 옮겨가야 함 (cloud-init에서 처리)

### 7-2. .env 추가
```
LIVEKIT_PRIVATE_IP=10.0.1.X        # terraform output에서 가져와 추가
LIVEKIT_HOST=http://10.0.1.X:7880  # 기존 http://livekit:7880 대체
```

기존 `LIVEKIT_URL=wss://152.70.246.166/livekit/` 또는 `wss://campfire.lionverse.io/livekit/`은 변경 없음 (nginx가 같은 endpoint 유지).

### 7-3. nginx config + deploy.sh
- nginx.conf의 `campfire-livekit:7880` → `__LIVEKIT_PRIVATE_IP__:7880` placeholder
- deploy.sh가 `.env`의 `LIVEKIT_PRIVATE_IP`로 sed 치환

## 8. 마이그레이션 절차 (downtime 1~3분)

**사전 점검**:
- 진행 중 강의·녹화 0건 확인 (admin /recordings status=ACTIVE 0)
- 사용자 사전 공지 (예: "X시 X분~X시 X분 화상 시스템 점검")

**Step 1 — livekit-1 prov + 가동 (downtime 0)**
- terraform apply -var=livekit_host_count=1
- cloud-init 자동 실행 (Docker + livekit + node-exporter + cadvisor)
- livekit-1에서 livekit-server가 redis pubsub로 web-1에 가입 (분산 모드)
- **이 시점에 LiveKit 노드 2대 (web-1 + livekit-1) 동시 가동 — 새 Room은 둘 중 분배**

**Step 2 — web-1 livekit 서비스 정지 (downtime 시작)**
- web-1의 nginx config 갱신 (LIVEKIT_PRIVATE_IP 추가)
- web-1의 .env에 LIVEKIT_PRIVATE_IP, LIVEKIT_HOST 추가
- `docker compose stop livekit && docker compose rm -f livekit`
- nginx restart (새 upstream 적용)
- web/api/admin 재기동 (새 LIVEKIT_HOST 적용)

**Step 3 — 클라이언트 재연결 (downtime 5~10초)**
- 진행 중 클라이언트는 wss disconnect 감지 → LiveKit SDK 자동 reconnect
- nginx가 새 livekit-1로 라우팅
- 기존 Room은 web-1 livekit에 있었지만 stop으로 사라짐 → 새 Room 생성

**Step 4 — 검증 (5~10분)**
- prometheus targets에 livekit-1 추가 (file_sd json)
- admin /monitoring에 livekit 카드 노출
- 테스트 강의 1건 시작 → 음성/영상 정상 + 녹화 자동 시작 (egress-1로 분배)

## 9. 모니터링 변경

### 9-1. Prometheus targets
file_sd_configs로 livekit-1 추가 (Sprint 1 패턴 그대로):
- `/opt/campfire/infra/prometheus/targets/node-exporter-livekit.json`
- `/opt/campfire/infra/prometheus/targets/cadvisor-livekit.json`
- `/opt/campfire/infra/prometheus/targets/livekit-metrics.json` (port 6789 신규 job)

### 9-2. prometheus.yml — livekit job
기존:
```yaml
- job_name: 'livekit'
  static_configs:
    - targets: ['livekit:6789']    # compose internal
```

변경:
```yaml
- job_name: 'livekit'
  static_configs:
    - targets: []     # compose 내부 livekit 없음
  file_sd_configs:
    - files: ['/etc/prometheus/targets/livekit-*.json']
      refresh_interval: 30s
```

### 9-3. admin /monitoring
- Sprint 1의 멀티호스트 view가 자동으로 livekit role 카드 추가 (이미 ROLE_LABEL/OCPUS에 livekit 등록됨)
- ROLE_OCPUS livekit: 16 (이미 적용)

## 10. 운영 가드레일

### 10-1. LiveKit 호스트 다운 alert
```yaml
- alert: LiveKitHostDown
  expr: up{job="node-exporter", role="livekit"} == 0
  for: 2m
  labels: { severity: critical, component: livekit }
  annotations:
    summary: "LiveKit 호스트 다운 — 모든 강의 중단 가능"
```

### 10-2. LiveKit Room/Participant 한도
- `room.max_participants: 200` 설정 — 200명 강의 1건은 한계 임박
- Sprint 3 부하 테스트로 200명 강의 안정성 검증 후 정책 확정

## 11. 롤백 절차

문제 발생 시:
1. nginx config의 LIVEKIT_PRIVATE_IP 자리를 다시 `campfire-livekit:7880`으로 변경 (또는 git revert)
2. web-1 .env에서 LIVEKIT_HOST 다시 `http://livekit:7880`로
3. web-1에 livekit 서비스 다시 활성 (compose에서 블록 복구)
4. `docker compose up -d livekit` + nginx restart + web/api/admin 재기동
5. livekit-1 인스턴스는 정지 또는 destroy

진행 중 강의는 livekit-1에서 끊김 → 클라이언트 재연결로 web-1 livekit에 다시 붙음.

## 12. 비용 추정

OCI A1.Flex paid 시간당:
- livekit-1 (16/64): ~$170/월
- 누적: web-1 (Always Free) + egress-1 (~$210) + livekit-1 (~$170) = **~$380/월**

(정확 가격은 OCI 콘솔 + region + outbound 대역폭으로 변동)

## 13. 검증 항목

### 13-1. terraform apply 검증
- [ ] livekit-1 인스턴스 RUNNING
- [ ] cloud-init 완료
- [ ] 3 컨테이너 healthy

### 13-2. LiveKit redis 분산 검증
- [ ] livekit-1 livekit-server log에 redis connect 성공
- [ ] redis pubsub 채널에 livekit-1 노드 가입 (`Signal|ND_*`, `RoomManager|*` 등)
- [ ] LiveKit cluster id 확인 (livekit-1과 web-1이 같은 cluster로)

### 13-3. nginx 라우팅 검증
- [ ] curl `wss://campfire.lionverse.io/livekit/` → 7880 정상 응답
- [ ] 테스트 강의 1건 시작 → 음성/영상 정상

### 13-4. 자동 녹화 검증
- [ ] 강의 시작 → egress-1에서 녹화 시작 (livekit이 redis로 RPC, egress-1이 받음)
- [ ] 강의 종료 → S3 객체 + DB Recording row COMPLETED

### 13-5. 부하 (Sprint 3에서)
- 5강의 × 100명 동시 → livekit-1 CPU < 60%
- 200명 강의 1건 → simulcast 정상, 패킷 loss 없음

## 14. Out of Scope (별 spec)

- **Sprint 3 부하 테스트**: k6 + livekit-cli load-test
- **HA / cold standby**: Phase 4
- **Web HA + Redis 분리**: Phase 4
- **Multi-region**: Phase 5+
