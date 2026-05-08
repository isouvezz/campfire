# SFU(LiveKit) 호스트 분리 — Implementation Plan

- **Spec**: `docs/superpowers/specs/2026-05-08-sfu-separation.md`
- **Tier**: 1
- **상태**: Approved

## Sprint 2 PR 분할

### PR-1 — Terraform module + cloud-init (1.5시간)

**파일**:
- `infra/terraform/livekit_hosts.tf` (신규) — `oci_core_instance.livekit` count
- `infra/terraform/cloud-init-livekit.yml` (신규) — Docker + livekit + node-exporter + cadvisor
- `infra/terraform/variables.tf` (수정) — `livekit_host_count` (default=0), `livekit_*` 변수 추가
- `infra/terraform/outputs.tf` (수정) — livekit-1 IP 출력
- `infra/terraform/terraform.tfvars.example` (수정)

**검증**:
- `terraform validate` + `terraform plan` (count=0)

**무중단**: ✓

---

### PR-2 — Security list 룰 추가 + 7882 정리 (10분)

**파일**:
- `infra/terraform/main.tf`:
  - 기존 `udp 7882-7882` ingress 제거
  - 신규 룰: TCP 7880 from `subnet_cidr` (signaling, nginx에서만 접근), TCP 7881 from 0.0.0.0/0 (TCP fallback), UDP 50000-60000 from 0.0.0.0/0 (미디어), TCP 6789 from `subnet_cidr` (livekit prometheus metrics)

**무중단**: ✓ (web-1의 기존 livekit가 7882 사용 중이지만, 마이그레이션 후엔 livekit-1에서 50000-60000 사용. 변경 시점 동기화 필요 — Step 2)

---

### Manual Step 1 — Terraform apply (10~15분)

```bash
cd infra/terraform
terraform plan -var="livekit_host_count=1"
terraform apply -var="livekit_host_count=1"
```

cloud-init 5~10분. SSH로 컨테이너 healthy 확인 + livekit log에 redis connect 성공 확인.

---

### PR-3 — nginx + compose + .env 변경 (1.5시간)

**파일**:
- `infra/nginx/nginx.conf` — `proxy_pass http://campfire-livekit:7880/` → `http://__LIVEKIT_PRIVATE_IP__:7880/`
- `infra/deploy.sh` — nginx.conf의 `__LIVEKIT_PRIVATE_IP__` placeholder를 .env의 `LIVEKIT_PRIVATE_IP`로 sed 치환 (livekit.yml 패턴과 같음)
- `infra/docker/docker-compose.prod.yml` — livekit 서비스 블록 삭제 (안내 코멘트만)
- `infra/docker/livekit.yml` — 메인 서버용 livekit.yml은 더 이상 사용 안 함. cloud-init-livekit.yml에 인라인 (livekit-1용)

**검증**:
- nginx config syntax: `nginx -t` (운영서버에서)
- typecheck/lint 통과 (코드 변경 없으니 무관)

**무중단**: ✗ — Step 2의 마이그레이션 시점에 1~3분 downtime

---

### Manual Step 2 — 마이그레이션 (1~3분 downtime)

사전 점검:
- 진행 중 강의·녹화 0건 (admin /recordings + admin /classes)
- 사용자 사전 공지

실행:
```bash
LIVEKIT_PRIVATE_IP=$(cd infra/terraform && terraform output -json livekit_private_ips | jq -r '.[0]')

# 1. web-1 .env에 추가
ssh ubuntu@152.70.246.166 "echo 'LIVEKIT_PRIVATE_IP=$LIVEKIT_PRIVATE_IP' | sudo tee -a /opt/campfire/infra/docker/.env"
ssh ubuntu@152.70.246.166 "echo 'LIVEKIT_HOST=http://$LIVEKIT_PRIVATE_IP:7880' | sudo tee -a /opt/campfire/infra/docker/.env"

# 2. PR-3 머지 + deploy
gh pr merge <pr-num> --squash --delete-branch
git checkout main && git pull --rebase origin main
bash infra/deploy.sh 152.70.246.166
# deploy.sh가 nginx.conf placeholder sed 치환 + 새 .env로 web/api/admin 재기동

# 3. 메인 livekit 컨테이너 stop/rm (이미 deploy 단계에서 제거되지만 stale 컨테이너 가능)
ssh ubuntu@152.70.246.166 'docker stop campfire-livekit && docker rm campfire-livekit' || echo "이미 제거됨"
```

---

### PR-4 — Prometheus targets + livekit metrics job (30분)

**파일**:
- `infra/docker/prometheus.yml` — `livekit` job을 file_sd로 변경
- `infra/prometheus/targets/livekit-metrics.json` (template, README에 가이드)

**운영 적용**:
- 운영서버에 targets json 작성 (Sprint 1 패턴)
- 30초 내 자동 reload

**무중단**: ✓

---

### PR-5 — Egress capacity alert + LiveKit 호스트 alert (15분)

**파일**:
- `infra/prometheus/rules/campfire.yml` — `LiveKitHostDown` rule 추가

**무중단**: ✓

---

### PR-6 — 운영 문서 갱신 (30분)

**파일**:
- `docs/RUNBOOK_EGRESS_SCALING.md` — Sprint 2 결과 추가
- `docs/adr/005-livekit-multinode-scaling.md` — status 'Phase 2.0 진입'으로
- `docs/adr/007-egress-scaling.md` — Sprint 2 적용 내역 추가
- `WORKLOG.md` — session 16-31 entry

---

## 의존성

```
PR-1 (terraform module)
   ↓
PR-2 (security list)
   ↓
Manual 1 (apply, 인스턴스 prov)
   ↓
PR-3 (nginx + compose + env) ─── PR-4 (prometheus targets)
   ↓                                       ↓
Manual 2 (downtime 마이그레이션)         PR-5 (alert rules)
   ↓
검증 5~10분
   ↓
PR-6 (문서)
```

## 일정 estimate

- PR-1: 1.5시간
- PR-2: 10분
- Manual 1: 15분
- PR-3: 1.5시간
- Manual 2: 5분 (사전 공지 별도)
- PR-4: 30분
- PR-5: 15분
- PR-6: 30분

**합계 약 4.5시간** (검증 + 디버깅 시간 추가 가능)

## 위험 요소

1. **메인 livekit stop 시점에 진행 중 강의 손실** — LiveKit Room state 손실. 사전 공지 + off-hours 진행으로 mitigation
2. **livekit-1이 redis 분산 모드로 web-1 redis 못 붙음** — Sprint 1에서 web-1 redis가 private IP binding됨 (`10.0.1.187:6379`). livekit-1이 같은 IP 가리킴 — security list inbound는 이미 허용. 검증 필수
3. **livekit Room 두 노드 동시 가동 (Step 1 ~ Step 2 사이)** — LiveKit이 자동 분배. 일부 새 Room이 livekit-1에 가서 클라이언트가 nginx → web-1 livekit으로 가면 Room 못 찾음. **이 갭을 최소화하려면 Step 1 직후 즉시 Step 2 진행** (수 분 내)
4. **nginx upstream IP 변경 후 nginx restart 누락** — 옛 upstream으로 라우팅. deploy.sh가 자동 nginx restart하므로 OK이지만 검증 필수
5. **node_ip 잘못 설정** — livekit-1의 livekit.yml `node_ip: <livekit-1 public IP>`가 잘못되면 ICE candidate 잘못 보내 클라이언트 미디어 connect 실패. cloud-init이 자동으로 instance metadata에서 public IP 추출 — 검증
