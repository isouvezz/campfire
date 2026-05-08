# Egress 호스트 분리 (ADR-007 Phase 1) — Design

- **작성일**: 2026-05-08
- **작성자**: Claude (재헌 결정 기반)
- **상태**: Approved (사용자 결정 완료, 5건 결정 잠정)
- **Tier**: 1 (인프라 변경, Review Gate 영역)
- **Related**: ADR-007 Egress Scaling, RUNBOOK_EGRESS_SCALING.md, ADR-005 LiveKit Multi-Node

## 1. 문제

현재 운영 서버 `instance-prod-campfire-server` (단일 호스트, 2 OCPU / 12 GB)에 모든 컨테이너가 동거. 자동 녹화 도입 후:

- egress(Chrome+ffmpeg 합성)가 SFU와 같은 vCPU pool 점유 → 동시 녹화 3+ 시 packet loss / 강의 끊김 우려
- 2026-05-07 cls-backend-5 사고: 자동 녹화 진행 중 호스트 load 6.92 도달 → DTLS timeout 다발 → 사용자 disconnect
- 동시 강의 5~10 / 1000 동접 정규 운영 불가

목표: **egress를 별도 호스트로 분리해 SFU·web stack 영향 0. 동시 녹화 8건 capacity 확보.**

## 2. 정책 (사용자 결정)

| 항목 | 결정 |
|---|---|
| **분리 범위** | egress 컨테이너만 (Sprint 1). SFU 분리는 Sprint 2 (별 spec) |
| **호스트 사양** | OCI A1.Flex 24 OCPU / 32 GB / 50 GB disk, 1대 |
| **컨테이너 구성** | egress **단일** 컨테이너 + `room_composite_max_concurrent: 8` + `cpu_cost: 1.5` |
| **호스트 이름** | `instance-prod-campfire-egress-1` |
| **redis 위치** | web-1에 그대로 (분리 안 함). egress가 web-1 private IP의 6379 접근 |
| **HA / cold standby** | 보류 (Phase 4 검토). 단일 점 장애 인지 |
| **Always Free 한도** | 24 OCPU는 한도(4) 초과 → paid 시간당 과금. 결제 등록 + 월 한도 설정 사용자 완료 가정 |

## 3. 토폴로지

```
[기존] instance-prod-campfire-server (2 OCPU / 12 GB)
└─ web/api/admin/nginx + postgres + redis + observability + livekit + egress

           ↓ Sprint 1

[변경] instance-prod-campfire-server (현재 그대로)
       ├─ web/api/admin/nginx
       ├─ postgres + redis
       ├─ observability (prom/grafana/loki/alertmanager/promtail/node-exporter/cadvisor)
       └─ livekit (그대로 — Sprint 2에서 분리)

[신규] instance-prod-campfire-egress-1 (24 OCPU / 32 GB)
       ├─ egress (livekit/egress:v1.11.0, max_concurrent=8)
       ├─ node-exporter
       └─ cadvisor
```

* Sprint 2에서 server → web-1로 분리·rename, livekit-1 별도 호스트 추가 예정.

## 4. 네트워크 정책

### 4-1. VCN 구성
- 기존 VCN `campfire-vcn` (10.0.0.0/16) + subnet `campfire-public-subnet` (10.0.1.0/24) 그대로 사용
- egress-1은 같은 subnet에 prov

### 4-2. Security List 추가 룰

| 방향 | source/dest | port | protocol | 사유 |
|---|---|---|---|---|
| inbound (web-1 SL) | 10.0.1.0/24 (subnet 내부) | 6379 | TCP | egress → redis (워커 등록 + 큐) |
| inbound (egress-1 SL) | 10.0.1.0/24 | 9100 | TCP | web-1 prometheus → node-exporter scrape |
| inbound (egress-1 SL) | 10.0.1.0/24 | 8080 | TCP | web-1 prometheus → cadvisor scrape |
| inbound (egress-1 SL) | 0.0.0.0/0 | 22 | TCP | SSH 관리 |

⚠ **6379 inbound는 subnet CIDR로만** — 0.0.0.0/0 절대 금지.
⚠ egress는 외부 inbound 7880/7881/UDP 불필요 — 워커는 redis pull로 작업 수신.

### 4-3. Egress → web-1 통신 경로
- egress 컨테이너 env: `REDIS_HOST=10.0.1.187` (web-1 private IP)
- LiveKit RPC: 메인 livekit이 redis pub/sub로 egress 시작/정지 명령 발행 → egress가 받아 처리
- Audit log: egress webhook이 `https://campfire.lionverse.io/api/v1/livekit/webhook` 호출 (외부 도메인 경유, 변경 없음)

## 5. Egress 컨테이너 설정

```yaml
# infra/docker/egress-host.yml (신규, egress-1 호스트에서 실행)
services:
  egress:
    image: livekit/egress:v1.11.0
    container_name: campfire-egress
    restart: always
    network_mode: host        # UDP 미디어 직통 위해 hostNetwork
    cap_add:
      - SYS_ADMIN             # Chrome sandbox 위해
    environment:
      EGRESS_CONFIG_BODY: |
        api_key: ${LIVEKIT_API_KEY}
        api_secret: ${LIVEKIT_API_SECRET}
        ws_url: ws://10.0.1.187:7880      # web-1의 livekit (Sprint 2 후 livekit-1로 변경)
        redis:
          address: 10.0.1.187:6379
        room_composite_cpu_cost: 1.5
        room_composite_max_concurrent: 8
        s3:
          access_key: ${OCI_ACCESS_KEY}
          secret: ${OCI_SECRET_KEY}
          region: ${OCI_REGION}
          bucket: ${OCI_BUCKET}
          endpoint: https://${OCI_NAMESPACE}.compat.objectstorage.${OCI_REGION}.oraclecloud.com
          force_path_style: true
        logging:
          json: false
          level: info

  node-exporter:
    image: prom/node-exporter:latest
    container_name: campfire-node-exporter
    restart: always
    network_mode: host
    pid: host
    volumes:
      - /:/host:ro,rslave
    command:
      - --path.rootfs=/host

  cadvisor:
    image: gcr.io/cadvisor/cadvisor:v0.50.0
    container_name: campfire-cadvisor
    restart: always
    ports:
      - "8080:8080"
    volumes:
      - /:/rootfs:ro
      - /var/run:/var/run:ro
      - /sys:/sys:ro
      - /var/lib/docker/:/var/lib/docker:ro
      - /var/run/docker.sock:/var/run/docker.sock:ro
    command:
      - --docker_only=true
      - --store_container_labels=false
      - --disable_metrics=disk,referenced_memory,resctrl,udp,tcp,advtcp,sched,hugetlb,cpu_topology,memory_numa,oom_event,perf_event,process,cpuset
```

## 6. Terraform module 신규

```
infra/terraform/
├─ main.tf              (기존, web-1 prov)
├─ egress_workers.tf    (신규, count로 N대 prov)
├─ cloud-init-egress.yml (신규, egress 호스트 부팅 시 docker run)
├─ variables.tf         (egress_worker_count 변수 추가)
└─ outputs.tf           (egress 호스트 public/private IP 출력)
```

`egress_workers.tf` 핵심:

```hcl
resource "oci_core_instance" "egress" {
  count               = var.egress_worker_count
  availability_domain = data.oci_identity_availability_domains.ads.availability_domains[0].name
  compartment_id      = var.compartment_ocid
  shape               = "VM.Standard.A1.Flex"
  display_name        = "instance-prod-campfire-egress-${count.index + 1}"

  shape_config {
    ocpus         = 24
    memory_in_gbs = 32
  }

  source_details {
    source_type             = "image"
    source_id               = data.oci_core_images.ubuntu.images[0].id
    boot_volume_size_in_gbs = 50
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.campfire.id
    assign_public_ip = true
    display_name     = "campfire-egress-${count.index + 1}-vnic"
  }

  metadata = {
    ssh_authorized_keys = file(pathexpand(var.ssh_public_key_path))
    user_data = base64encode(templatefile("${path.module}/cloud-init-egress.yml", {
      web_private_ip       = oci_core_instance.campfire.private_ip
      livekit_api_key      = var.livekit_api_key
      livekit_api_secret   = var.livekit_api_secret
      oci_namespace        = var.oci_namespace
      oci_region           = var.oci_region
      oci_bucket           = var.oci_bucket
      oci_access_key       = var.oci_access_key
      oci_secret_key       = var.oci_secret_key
    }))
  }

  freeform_tags = {
    project = "campfire"
    env     = "production"
    role    = "egress"
  }
}

resource "oci_core_security_list" "egress" {
  # egress-1 SL — node-exporter/cadvisor inbound, SSH inbound
  # (web-1 SL에 6379 inbound는 별도 추가)
  ...
}
```

## 7. 마이그레이션 절차 (무중단)

egress는 stateless → 무중단 가능.

1. **사전 점검**: 진행 중 녹화 0건 확인 (admin /recordings에서 status=ACTIVE row가 없거나 강의 종료 직후)
2. **terraform apply** → egress-1 host prov + cloud-init 자동 실행 → egress 컨테이너 기동
3. **livekit이 새 워커 인식 확인** (메인 livekit log에 'egress worker registered')
4. **메인 서버에서 egress stop**: `docker compose -f docker-compose.prod.yml stop egress && docker compose -f docker-compose.prod.yml rm -f egress`
5. **docker-compose.prod.yml 수정**: egress 블록 제거 → commit → 다음 deploy부터 메인엔 egress 미기동
6. **prometheus job targets 확장** (web-1의 prometheus.yml) → egress-1 9100/8080 추가
7. **admin /monitoring 멀티호스트 확장** (별 PR)
8. **검증**: 새 강의 1건 시작 → 녹화 자동 시작 → S3 객체 생성 + DB Recording row COMPLETED

진행 중 녹화 1건이 있으면: 강의 끝날 때까지 대기 후 마이그레이션 (egress in-flight resume 미지원).

## 8. 모니터링 변경

### 8-1. Prometheus targets

`infra/prometheus/prometheus.yml` (또는 동등 위치):

```yaml
scrape_configs:
  - job_name: 'node-exporter'
    static_configs:
      - targets:
          - 'node-exporter:9100'                # 메인 (compose internal)
        labels: { role: 'main' }
      - targets:
          - '10.0.1.NEW:9100'                   # egress-1 (terraform output 기반)
        labels: { role: 'egress', host: 'egress-1' }
  - job_name: 'cadvisor'
    static_configs:
      - targets:
          - 'cadvisor:8080'
        labels: { role: 'main' }
      - targets:
          - '10.0.1.NEW:8080'
        labels: { role: 'egress', host: 'egress-1' }
```

### 8-2. admin /monitoring host-metrics 확장

현재 `apps/admin/src/app/api/v1/admin/monitoring/host-metrics/route.ts`:
- `firstValue()`로 단일 결과만 반환
- 변경: `groupByInstance()` → `HostInfo[]` 배열 반환 (각 host의 load/cpu/mem/disk)
- response shape:
  ```ts
  { data: HostInfo[] }
  // HostInfo = { instance, role, load1, load5, load15, cpuPercent, memPercent, diskPercent }
  ```

`apps/admin/src/app/monitoring/page.tsx`:
- 단일 카드 → 호스트별 카드 그리드
- 합산 요약 (전체 load 평균 / 진행 중 녹화 N / 전체 capacity = 호스트 수 × 8)
- role별 그룹핑 (main / egress / livekit (Sprint 2))

### 8-3. 녹화 capacity 계산
- 현재 `RECORDING_CAPACITY = 2`
- 변경: `RECORDING_CAPACITY_PER_EGRESS_HOST = 8` × egress 호스트 수
- Sprint 1 = 1대 → 8건. Sprint 2 이후 N대 추가 시 자동 확장.

## 9. 운영 가드레일

### 9-1. Egress capacity alert
`infra/prometheus/rules.yml`에 추가:
```yaml
- alert: EgressCapacityHigh
  expr: livekit_egress_active >= 6  # 8건 capacity의 75%
  for: 2m
  labels: { severity: warning }
  annotations:
    summary: "Egress capacity 75% 초과 — Sprint 2 추가 워커 검토"
    
- alert: EgressHostDown
  expr: up{job="node-exporter", role="egress"} == 0
  for: 1m
  labels: { severity: critical }
  annotations:
    summary: "Egress 호스트 다운 — 진행 중 녹화 손실 가능"
```

### 9-2. Reconciliation cron (Sprint 2 이후)
- 30분 이상 STARTING/ACTIVE 상태인 Recording row를 LiveKit listEgress로 검증
- LiveKit에 없으면 status=FAILED, errorReason='reconciliation: not found' 마킹
- Sprint 1에서는 단일 워커라 reconciliation 우선순위 낮음 — Sprint 2 진입 시 작성

## 10. 롤백 절차

Sprint 1 도입 후 문제 발생 시:

1. `docker-compose.prod.yml`에 egress 블록 다시 활성화 (git revert) → web-1 deploy
2. `terraform apply -var="egress_worker_count=0"` → egress-1 인스턴스 종료
3. 진행 중 녹화 1건은 유실 가능 — 강의 종료 시점에 강사·학생에 안내

## 11. 비용 추정

OCI A1.Flex paid 시간당 ($0.012/OCPU + 메모리·스토리지):

| 항목 | OCPU | RAM | 추정 월 비용 |
|---|---|---|---|
| egress-1 (24/32) | 24 | 32 GB | ~$210 |

기존 메인 (2/12)은 Always Free 한도 내 무료. Sprint 1 추가 비용 ~$210/월.

Sprint 2 (livekit-1 16/64) 추가 시 +~$170 (메모리 비싸짐) → 누적 ~$380/월.

(정확 가격은 OCI 콘솔 + region 가격 + outbound 데이터 전송량으로 변동)

## 12. 검증 항목

### 12-1. terraform apply 검증
- [ ] egress-1 인스턴스 RUNNING
- [ ] cloud-init 완료 (`/var/log/cloud-init-output.log`에 docker compose up 성공 로그)
- [ ] `docker ps`로 campfire-egress / node-exporter / cadvisor 모두 healthy

### 12-2. egress 등록 검증
- [ ] web-1의 livekit 로그에 'egress worker registered' 라인
- [ ] redis에서 egress worker key 확인 (`docker exec campfire-redis redis-cli KEYS '*egress*'`)

### 12-3. metric 수집 검증
- [ ] prometheus targets UI에서 egress-1 node-exporter/cadvisor `up=1`
- [ ] admin /monitoring에서 egress-1 카드 노출 (load/cpu/mem)

### 12-4. 녹화 동작 검증
- [ ] 테스트 클래스 강의 1건 시작 → 강사 카메라 켜는 즉시 egress_started webhook → DB Recording row STARTING
- [ ] 강의 종료 후 egress_ended webhook → Recording row COMPLETED + S3 객체 생성
- [ ] **메인 livekit CPU 영향 없음** (Grafana에서 cls-backend-5 사고 시점과 비교)

### 12-5. 부하 검증 (Sprint 3에서)
- 5건 동시 녹화 시 egress-1 CPU < 60%
- 8건 동시 녹화 시 egress-1 CPU < 80%
- 9건 시도 시 9번째는 큐 대기 → 5분 timeout 후 status=FAILED + errorReason='capacity exceeded'

## 13. Out of Scope (별 spec)

- **Sprint 2 (SFU 분리)**: livekit-1 호스트 추가 + nginx reverse proxy + downtime maintenance window
- **Sprint 3 (부하 테스트)**: k6 + livekit-cli load-test 시나리오 + 24h soak
- **HA / cold standby**: Phase 4
- **Redis 분리**: web HA 도입 시 동시 (Phase 4)

## 14. 참고

- `docs/adr/007-egress-scaling.md` — Phase 1·2 결정 배경
- `docs/RUNBOOK_EGRESS_SCALING.md` — 단계별 실행 가이드 (본 spec의 prequel)
- `docs/superpowers/specs/2026-05-06-auto-recording.md` — 자동 녹화 spec (코드)
- `infra/terraform/main.tf` — 기존 메인 서버 prov
