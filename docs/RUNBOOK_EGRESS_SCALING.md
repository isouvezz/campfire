# RUNBOOK: Egress 인프라 분리 (자동 녹화 capacity 확장)

> ADR-007 Phase 1·2 실행 가이드. 코드 작업(자동 녹화 spec 2026-05-06)이 머지된 상태에서, 동시 강의 수가 늘어나 단일 호스트 capacity를 초과하기 시작할 때 본 문서를 따라 작업.

## 0. 언제 시작할 것인가 (트리거)

다음 중 하나라도 발생하면 **Phase 1 즉시 진행**:

- 동시 진행 강의 ≥ 3개 — 현 단일 호스트(2 vCPU)에서는 SFU 영향 발생 가능
- Grafana에서 `campfire-egress` 컨테이너 CPU > 80% 지속 또는 `campfire-livekit` packet loss 증가
- alertmanager의 capacity alert 발생 (Phase 1 액션 아이템에 포함)
- 본격 운영 전 사전 대비 — 사용자가 동시 10~20개 강의를 명시적으로 일정에 잡았을 때

Phase 1 완료 후 동시 5+ 강의 정기 운영 시점에 **Phase 2 진행**.

## 1. 사전 점검 (Phase 1·2 공통)

```bash
# 1-1. 현재 운영 상태 — 본 작업 전후 비교용 baseline
ssh ubuntu@152.70.246.166 'docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}" | head -15'

# 1-2. OCI 콘솔에서 Always Free 잔여 한도 확인
#  - A1.Flex: 4 OCPU / 24 GB 한도. 현재 메인 서버가 2/12 점유 중이라 잔여 2/12.
#  - 잔여로 egress-1 호스트 1대 가능 (2 OCPU / 8 GB).
#  - Phase 2의 egress-2 이상은 Always Free 초과라 paid 시간당 과금.

# 1-3. 메인 서버 SSH 키·IP 확보 (terraform 인스턴스로 prov 시 동일 keypair 사용)
ls infra/terraform/*.pem 2>&1
```

## 2. Phase 1 — Egress 1대 분리 (✅ 2026-05-08 적용 완료)

**적용 결과**:
- `instance-prod-campfire-egress-1` (OCI A1.Flex 24 OCPU / 32 GB / 50 GB) prov 완료
- public IP: 146.56.163.144, private IP: 10.0.1.136
- egress 단일 컨테이너 + node-exporter + cadvisor 가동 (LiveKit redis pubsub 정상 가입 확인 — `EgressHandler|CLAIM`)
- 메인 서버에서 egress 컨테이너 제거됨 (compose에서 블록 삭제 + stop/rm)
- prometheus 멀티호스트 monitoring 활성 (4개 target 모두 `up`)

목표: campfire-egress 컨테이너를 메인 서버에서 떼어 별 호스트 1대로 이전. LiveKit Redis 분산 패턴이라 코드 변경 없이 LiveKit이 자동 분산.

### 2-1. terraform module 작성

`infra/terraform/`에 egress 호스트 prov module 추가:

```bash
# 신규 파일
infra/terraform/egress_workers.tf       # count 변수로 N대 prov
infra/terraform/cloud-init-egress.yml   # docker pull livekit/egress + .env 주입
```

`egress_workers.tf` 골격:

```hcl
resource "oci_core_instance" "egress" {
  count = var.egress_worker_count
  availability_domain = data.oci_identity_availability_domain.ad.name
  compartment_id      = var.compartment_id
  shape               = "VM.Standard.A1.Flex"
  display_name        = "campfire-egress-${count.index + 1}"
  shape_config {
    ocpus         = 2
    memory_in_gbs = 8
  }
  # ... source_details / metadata.user_data = file("cloud-init-egress.yml") 등
  # 메인 서버와 같은 VCN/subnet, public IP 옵션
}
```

`variables.tf`에 추가:

```hcl
variable "egress_worker_count" {
  description = "Egress 전용 호스트 수 (Phase 1: 1, Phase 2: 5+)"
  type        = number
  default     = 0
}
```

### 2-2. cloud-init-egress.yml 작성

cloud-init이 새 호스트에서 수행해야 할 일:

```yaml
#cloud-config
packages:
  - docker.io
  - docker-compose-v2
write_files:
  - path: /opt/egress/.env
    permissions: '0600'
    content: |
      LIVEKIT_API_KEY=${livekit_api_key}
      LIVEKIT_API_SECRET=${livekit_api_secret}
      LIVEKIT_WS_URL=ws://<MAIN_PRIVATE_IP>:7880
      REDIS_ADDR=<MAIN_PRIVATE_IP>:6379
      OCI_STORAGE_*  # 메인 서버와 동일 자격증명
runcmd:
  - docker run -d --restart=always --name campfire-egress \
      --network host \
      --cap-add SYS_ADMIN \
      -v /opt/egress/.env:/etc/.env \
      livekit/egress:latest
```

⚠ **메인 서버 Redis가 외부에서 접근 가능해야 함** — VCN security list에 `<MAIN_PRIVATE_IP>:6379`를 egress subnet에서 허용. public exposure는 절대 금지.

### 2-3. 메인 서버에서 egress 컨테이너 제거

`infra/docker/docker-compose.prod.yml`에서 egress 서비스 블록 삭제 + commit. 다음 deploy에서 메인 서버는 egress 미실행.

```bash
ssh ubuntu@152.70.246.166 'cd /opt/campfire/infra/docker && docker compose -f docker-compose.prod.yml stop egress && docker compose -f docker-compose.prod.yml rm -f egress'
```

### 2-4. terraform apply

```bash
cd infra/terraform
terraform plan -var="egress_worker_count=1"
terraform apply -var="egress_worker_count=1"
# → egress-1 호스트 prov 완료. cloud-init이 자동으로 docker run 실행.
```

### 2-5. 검증

```bash
# egress-1 호스트에 SSH
ssh ubuntu@<egress-1-public-ip> 'docker ps --format "{{.Names}}\t{{.Status}}"'
# → campfire-egress가 Up 상태

# LiveKit이 워커 인식 확인 — 메인 서버 livekit log에 'egress worker registered' 라인
ssh ubuntu@152.70.246.166 'docker logs campfire-livekit --tail 50 | grep -i egress'

# 강의 1건 시작 → recording 정상 트리거 → S3 객체 생성 → admin /recordings에 row
```

### 2-6. 모니터링 alert 추가

`infra/prometheus/rules.yml`에 egress capacity alert:

```yaml
- alert: EgressCapacityHigh
  expr: livekit_egress_active >= 2  # 호스트 1대당 2건이 capacity
  for: 2m
  labels: { severity: warning }
  annotations:
    summary: "Egress capacity 한계 임박 — Phase 2 추가 워커 prov 검토"
```

### 2-7. admin /monitoring 멀티 호스트 확장

현재 `apps/admin/src/app/api/v1/admin/monitoring/host-metrics/route.ts`는 단일 호스트 가정 — query에 `instance` 라벨 필터 없이 `firstValue()`로 첫 결과만 사용. Phase 1 진입으로 호스트 2대(메인 + egress-1) 시점부터 잘못된 정보 표시.

작업:
- **각 호스트에 node-exporter + cadvisor 컨테이너 추가** — `cloud-init-egress.yml`에 포함 (2-2 단계와 묶음)
- **prometheus.yml**: `node-exporter`/`cadvisor` job의 targets를 호스트 수만큼 확장. terraform output으로 자동 생성하거나 file_sd_configs로.
  ```yaml
  - job_name: 'node-exporter'
    static_configs:
      - targets:
          - 'node-exporter:9100'                 # 메인 (compose internal)
          - '<egress-1-private-ip>:9100'         # egress-1
          - '<egress-2-private-ip>:9100'         # egress-2 (Phase 2)
        labels:
          role: 'egress'  # 또는 main / livekit-N
  ```
- **host-metrics route**: `firstValue()` → `groupByInstance()`로 변경. instance label로 호스트별 그룹핑 → `HostInfo[]` 배열 반환. role 라벨 노출.
- **monitoring page**: 단일 카드 → 호스트별 카드 그리드. 합산 요약(전체 load 평균 / 진행 중 녹화 N / 전체 capacity) + 카드 드릴다운.
- **녹화 capacity 상수**: `RECORDING_CAPACITY_PER_HOST = 2` 그대로 두되 전체 capacity = 호스트 수 × 상수로 계산.

권장 UX (Phase 1 진입 시):
```
[호스트 요약]
load 평균(전체)     진행 중 녹화 N / 6 (egress 3대)

[호스트 카드 — role별]
campfire-main (SFU)        load 0.8 / CPU 30% / mem 40%
campfire-egress-1 (egress) load 1.5 / CPU 75% / mem 60% (녹화 1건)
campfire-egress-2 (egress) load 0.2 / CPU 10% / mem 20% (idle)
```

## 3. Phase 2 — Egress N대 scaling

동시 강의 5+ 정규 운영 시점. Phase 1의 terraform module을 그대로 사용해 count만 증가.

```bash
terraform apply -var="egress_worker_count=5"   # 동시 10건 capacity
terraform apply -var="egress_worker_count=10"  # 동시 20건 capacity
```

⚠ **Always Free 한도 초과** — paid 인스턴스로 전환됨. 비용 monthly estimate:
- 5대 (10 OCPU): ~$120/월
- 10대 (20 OCPU): ~$240/월

(OCI 가격·할인·region에 따라 변동)

### 3-1. capacity 한도 명시

`infra/docker/livekit.yml` 또는 egress config에 hard cap 명시 (Phase 2 진입 시점에 설정):

```yaml
egress:
  room_composite_max_concurrent: 2   # 호스트당 cap
```

초과 분은 큐 대기 → 5분 timeout 후 Recording row status=FAILED + errorReason='capacity exceeded'.

### 3-2. reconciliation cron (in-flight stale row 정리)

webhook 누락으로 STARTING/ACTIVE 영원히 남는 row 처리. `infra/scripts/reconcile-recordings.sh` 작성:

```bash
# 30분 이상 STARTING/ACTIVE 상태인 row를 LiveKit listEgress로 검증.
# LiveKit에 없으면 status=FAILED, errorReason='reconciliation: not found in livekit'로 마킹.
```

cron으로 매 10분 실행. 운영 alert에 stale count 포함.

## 4. 롤백 (Phase 1 한정)

Phase 1 도입 후 문제 발생 시 메인 서버에 egress 컨테이너 재기동:

```bash
# docker-compose.prod.yml 에서 egress 블록 다시 활성화 (git revert)
ssh ubuntu@152.70.246.166 'cd /opt/campfire/infra/docker && docker compose -f docker-compose.prod.yml up -d egress'

# egress-1 호스트는 정지 (terraform destroy or 인스턴스 stop)
terraform apply -var="egress_worker_count=0"
```

진행 중 녹화 1건은 유실 가능 — 강의 종료 시점에 강사·학생에 안내.

## 5. 작업 완료 체크리스트

### Phase 1 진입 시
- [ ] OCI 콘솔에서 Always Free 잔여 한도 확인
- [ ] terraform module(`egress_workers.tf` + `cloud-init-egress.yml`) 작성
- [ ] cloud-init-egress.yml에 node-exporter + cadvisor 컨테이너 포함 (호스트별 metric 수집)
- [ ] variables.tf에 `egress_worker_count` 추가
- [ ] VCN security list에 메인 Redis 6379 inbound 허용 (egress subnet에서만)
- [ ] VCN security list에 메인 Prometheus → egress-N의 9100/8080 outbound 허용 (host metric scrape)
- [ ] `docker-compose.prod.yml`에서 egress 블록 제거 commit
- [ ] `terraform apply -var="egress_worker_count=1"` 실행
- [ ] 메인 서버 egress 컨테이너 stop/rm
- [ ] 강의 1건 정상 동작 검증 (DB Recording row + S3 객체 생성)
- [ ] Grafana에서 메인 서버 CPU 부하 감소 확인
- [ ] **prometheus.yml node-exporter/cadvisor job targets에 egress 호스트 추가**
- [ ] **admin /monitoring host-metrics route + page를 멀티 호스트(`HostInfo[]`)로 확장** (§2-7)
- [ ] **녹화 capacity 표시: 호스트 수 × 2건으로 변경**
- [ ] alertmanager에 EgressCapacityHigh rule 추가
- [ ] WORKLOG 갱신 + ADR-007 status를 'Accepted Phase 1'로 update

### Phase 2 진입 시
- [ ] capacity hard cap 설정 (`room_composite_max_concurrent`)
- [ ] reconciliation cron 작성 + crontab 등록
- [ ] `egress_worker_count`를 N으로 증가, terraform apply
- [ ] 비용 monthly estimate 사용자 승인
- [ ] 동시 부하 테스트 (k6 또는 수동) — N건 동시 녹화 정상 동작 확인
- [ ] WORKLOG 갱신 + ADR-007 status 'Accepted Phase 2'

## 6. 관련 문서

- `docs/adr/007-egress-scaling.md` — 결정 배경 + 옵션 비교
- `docs/superpowers/specs/2026-05-06-auto-recording.md` — 자동 녹화 spec (코드 작업)
- `docs/superpowers/plans/2026-05-06-auto-recording.md` — PR α/β 계획
- `infra/terraform/main.tf` — 현 메인 서버 prov 참조

## 7. 미해결 / 결정 필요

- ansible vs terraform — 본 RUNBOOK은 terraform 가정 (현 레포 패턴). ansible 도입 시 cloud-init 대체.
- LiveKit Cloud egress 임시 활용 (자가호스팅 정책상 비채택이지만 비상 대응용) — 사용자 정책 재확인 가능.
- Always Free 잔여 vs paid 인스턴스 분배 — 비용 최적화 별 검토.
