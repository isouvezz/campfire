# Egress 호스트 분리 (ADR-007 Phase 1) — Implementation Plan

- **Spec**: `docs/superpowers/specs/2026-05-08-egress-separation.md`
- **ADR**: `docs/adr/007-egress-scaling.md`
- **상태**: Approved
- **Tier**: 1

## Sprint 1 PR 분할

### PR-1 — Terraform module + cloud-init (1~2시간)

**파일**:
- `infra/terraform/egress_workers.tf` (신규) — `oci_core_instance.egress` count 변수
- `infra/terraform/cloud-init-egress.yml` (신규) — docker-compose 파일 작성 + docker compose up
- `infra/terraform/variables.tf` (수정) — `egress_worker_count` (default=0), `livekit_api_key`, `oci_*` 변수 추가
- `infra/terraform/outputs.tf` (수정) — egress 호스트 public/private IP 출력
- `infra/terraform/terraform.tfvars.example` (수정) — 신규 변수 예시
- `infra/docker/egress-host.yml` (신규) — egress 호스트에서 실행할 compose (cloud-init이 작성)

**검증**:
- `terraform validate` + `terraform plan -var=egress_worker_count=0` 으로 module 문법 확인 (인스턴스 생성 안 함)
- 로컬 yaml lint

**무중단**: ✓ (코드만, 인스턴스 미생성)

---

### PR-2 — Security list 룰 추가 (10분)

**파일**:
- `infra/terraform/main.tf` (수정) — `oci_core_security_list.campfire`에 inbound 룰 3건 추가:
  1. TCP 6379 from `10.0.1.0/24` (egress → web-1 redis)
  2. TCP 9100 from `10.0.1.0/24` (web-1 prometheus → node-exporter)
  3. TCP 8080 from `10.0.1.0/24` (web-1 prometheus → cadvisor)

**검증**:
- `terraform plan` 으로 룰 추가만 확인 (인스턴스 변경 없음)
- `terraform apply` 시 적용 (web-1 SL 업데이트만)

**무중단**: ✓

---

### Manual Step 1 — Terraform apply (PR이 아닌 운영 작업, 10~15분)

```bash
cd infra/terraform
terraform plan -var="egress_worker_count=1"   # 변경 사항 검토
terraform apply -var="egress_worker_count=1"  # egress-1 prov
```

cloud-init 완료까지 5~10분 대기. SSH로 들어가서 컨테이너 healthy 확인.

```bash
EGRESS_IP=$(terraform output -raw egress_public_ips | head -1)
ssh ubuntu@$EGRESS_IP 'docker ps --format "{{.Names}} {{.Status}}"'
# 기대: campfire-egress / campfire-node-exporter / campfire-cadvisor 모두 Up
```

**무중단**: ✓ (메인 서버는 그대로 동작)

---

### PR-3 — Web-1 docker-compose에서 egress 제거 (15분)

**파일**:
- `infra/docker/docker-compose.prod.yml` (수정) — `egress` 서비스 블록 + 의존성 제거

**운영 적용**:
- 머지 직후 다음 deploy로 web-1 재배포 시 egress 미기동
- 이미 egress-1에서 새 워커 가동 중이라 LiveKit이 자동 분산
- **중간 단계에서 두 egress가 잠시 동거 가능** — LiveKit이 둘 중 하나에 분산. 문제 없음

**검증**:
- web-1 `docker ps`에 egress 컨테이너 없음
- 새 강의 시작 → egress-1에서 녹화 실행 (egress-1의 docker logs 확인)

**무중단**: ✓ (이미 egress-1 가동 중)

---

### PR-4 — Prometheus targets 확장 (10분)

**파일**:
- `infra/prometheus/prometheus.yml` (수정) — node-exporter/cadvisor job에 egress-1 IP target 추가, role 라벨 부여

**운영 적용**:
- web-1 재배포 후 prometheus 재시작 (compose-restart)
- prometheus targets UI에서 egress-1 `up=1` 확인

**무중단**: ✓ (prometheus 일시 재시작 = 모니터링만 5초 단절)

---

### PR-5 — admin /monitoring 멀티호스트 확장 (1~2시간)

**파일**:
- `apps/admin/src/app/api/v1/admin/monitoring/host-metrics/route.ts` (수정) — `firstValue()` → `groupByInstance()`로 호스트 배열 반환
- `apps/admin/src/app/monitoring/page.tsx` (수정) — 단일 카드 → 호스트별 카드 그리드 + role 그룹핑 + 합산 요약
- `apps/admin/src/app/monitoring/__tests__/host-metrics.test.ts` (신규, 가능하면) — multi-host parsing 단위 테스트

**검증**:
- 로컬 dev에서 mock 응답으로 카드 그리드 렌더 확인
- 운영에서 admin /monitoring 접속 → main + egress 카드 둘 다 노출

**무중단**: ✓ (admin 기능만, 사용자 영향 없음)

---

### Manual Step 2 — 검증 (30분)

체크리스트 (Spec §12):
- [ ] terraform output IP 기록
- [ ] egress-1 컨테이너 healthy
- [ ] livekit log에 egress worker registered
- [ ] redis에서 egress worker key 확인
- [ ] prometheus targets UI에 egress-1 up=1
- [ ] admin /monitoring에 egress-1 카드 노출
- [ ] 테스트 클래스(예: cls-frontend-7) 강의 1건 시작 → 자동 녹화 시작
- [ ] 강의 종료 → DB Recording row COMPLETED + S3 객체 생성
- [ ] 메인 livekit CPU 부하 정상 (이전 cls-backend-5 사고 패턴 없음)

---

### PR-6 — 운영 문서 갱신 (30분)

**파일**:
- `docs/RUNBOOK_EGRESS_SCALING.md` (수정) — Sprint 1 완료 표시, 실제 적용 명령 + IP 등 업데이트
- `docs/adr/007-egress-scaling.md` (수정) — status 'Proposed' → 'Accepted Phase 1'
- `WORKLOG.md` (수정) — 본 세션 기록

**무중단**: ✓ (문서만)

---

## 의존성

```
PR-1 (terraform module)
   ↓
PR-2 (security list)
   ↓
Manual Step 1 (apply, 인스턴스 prov)
   ↓
PR-3 (compose에서 egress 제거)  ─── PR-4 (prometheus targets)
                                              ↓
                                       PR-5 (admin monitoring 확장)
                                              ↓
                                       Manual Step 2 (검증)
                                              ↓
                                       PR-6 (문서)
```

## 일정 estimate

- PR-1: 2시간 (terraform module 정착)
- PR-2: 10분
- Manual Step 1: 15분 (대기 시간 포함)
- PR-3: 15분
- PR-4: 10분
- PR-5: 2시간 (admin UI 변경)
- Manual Step 2: 30분
- PR-6: 30분

**합계 약 6시간** (실제는 검증 + 디버깅 시간 추가 가능).

## 위험 요소

1. **OCI quota 한도 도달**: Always Free + paid 한도가 회사 계정에 설정되어 있는지 사용자 확인 필요. 한도 초과 시 terraform apply 실패.
2. **egress 컨테이너가 redis에 못 붙음**: security list 룰 누락 또는 잘못된 IP. 사전에 web-1 → 6379 테스트.
3. **egress 컨테이너가 LiveKit RPC 못 받음**: redis 분산 모드 활성 필요 — web-1의 livekit이 redis 사용 중인지 확인. 현재는 standalone일 가능성 → livekit.yml에 `redis: { address: redis:6379 }` 명시 필요할 수 있음.
4. **cloud-init 실패**: docker pull 실패 또는 환경변수 누락. SSH 접속 후 `/var/log/cloud-init-output.log` 확인.
5. **OCI Object Storage 키 노출**: cloud-init에 access key를 평문 주입하면 OCI 콘솔에서 user_data 디코드해 볼 수 있음. **base64 인코딩만으로 보안 안 됨** — 실제 OCI에서는 user_data가 인스턴스 메타데이터 API로 노출. 검토 후 OCI Vault 또는 Instance Principal 권장 (Sprint 1에서는 secrets-as-cloud-init 수용, follow-up).

## Sprint 2 / Sprint 3 (별 spec)

- **Sprint 2 (SFU 분리)**: livekit-1 호스트 (16/64) + nginx reverse proxy 또는 별 도메인. **downtime 1~3분** 발생. 별 spec.
- **Sprint 3 (부하 테스트)**: 8건 동시 녹화 + 5강의 100명 + 24h soak. 별 spec.

본 plan은 Sprint 1만 다룸.
