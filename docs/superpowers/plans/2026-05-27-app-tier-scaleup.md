# 앱 티어 스케일업 (8 OCPU + web/api 복제) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> ⚠️ **운영 인프라 변경**: 인스턴스 resize(다운타임)·compose/nginx 구조 변경 포함. **사람 게이트**(terraform apply·점검 윈도우)를 명시. 단위테스트가 아니라 실 ops 검증(terraform plan·k6·webhook 수신)이 verify.

**Goal:** 메인 호스트를 8 OCPU/48GB로 증설하고 web×2/api×2 레플리카 + nginx 내부 LB로 전환해 1000 동접 실부하를 단일 호스트에서 처리.

**Architecture:** terraform로 인스턴스 shape_config(ocpus/memory) in-place 증설(reboot), compose에서 web/api `container_name` 제거 + `replicas:2`, nginx upstream을 도커 DNS resolver+변수 proxy_pass로 라운드로빈. LiveKit webhook은 web 직접 호스트포트 바인딩 대신 nginx 경유로 전환.

**Tech Stack:** OCI A1.Flex, terraform, docker compose, nginx, Socket.io(redis adapter — 활성 확인됨).

근거: `docs/superpowers/specs/2026-05-27-app-tier-scaleup-design.md`, 부하결과 `docs/loadtest-results-2026-05-27.md`.

---

## Phase 0 — 선행 확인 (게이트)

### Task 0.1: 핵심 전제 확인

- [ ] **Step 1: Socket.io redis 어댑터 활성 (확인 완료)**

`apps/api/src/server.ts:123` `io.adapter(createAdapter(pub, sub))` + `@socket.io/redis-adapter@8.3.0` 확인됨. 멀티 인스턴스 안전. (재확인: `grep -n createAdapter apps/api/src/server.ts`)

- [ ] **Step 2: 인스턴스 resize가 in-place(reboot)인지 — 데이터 소실 방지 게이트**

ocpus/memory 변경 후 `terraform plan`이 `oci_core_instance.campfire`를 **`~ update in-place`** 로 표시해야 한다. **`-/+ replace`(파괴 재생성)이면 중단** — boot/uploads 볼륨·`.env`·`.deploy` 소실.
Run: `cd infra/terraform && terraform plan -no-color | grep -A3 "oci_core_instance.campfire"`
Expected: `~ update in-place` (reboot 예고). replace면 → OCI 콘솔 수동 resize 또는 별도 계획.

- [ ] **Step 3: 현 webhook 경로 확인**

LiveKit webhook이 web 호스트포트(`WEB_PRIVATE_BIND:3000`)로 직접 오는지, livekit 측 설정(분리 호스트 env/livekit.yml) 확인. 결과를 Task 1.3에 반영.

**Verify:** redis 어댑터 OK + resize가 in-place로 확인 + webhook 현 경로 파악.

---

## Phase 1 — 코드 변경 (compose · nginx · webhook)

### Task 1.1: 인스턴스 사양 변수 증설 (terraform)

**Files:** Modify `infra/terraform/variables.tf`

- [ ] **Step 1: 기본값 8/48로**

```hcl
variable "instance_ocpus" {
  description = "OCPU 수 (A1.Flex)"
  type        = number
  default     = 8
}
variable "instance_memory_gb" {
  description = "메모리 GB (A1.Flex)"
  type        = number
  default     = 48
}
```
(주석의 "최대 4 무료/24GB 무료" 문구는 유료 영역 진입을 반영해 갱신.)

- [ ] **Step 2: fmt + plan 게이트(Task 0.1 Step2 재확인)**

Run: `cd infra/terraform && terraform fmt && terraform plan -no-color | grep -E "update in-place|replace|ocpus|memory_in_gbs"`
Expected: `~ update in-place`, ocpus 2→8, memory 12→48.

- [ ] **Step 3: 커밋**

```bash
git add infra/terraform/variables.tf
git commit -m "feat(infra): 메인 호스트 8 OCPU/48GB로 증설(변수 기본값)"
```

### Task 1.2: web/api 레플리카 (docker-compose.prod.yml)

**Files:** Modify `infra/docker/docker-compose.prod.yml`

- [ ] **Step 1: web 서비스 — container_name 제거 + replicas + 호스트포트 제거**

`web:` 서비스에서:
- `container_name: campfire-web` **삭제**
- `ports: ["${WEB_PRIVATE_BIND:-127.0.0.1}:3000:3000"]` **삭제**(webhook은 nginx 경유로 전환 — Task 1.3)
- 추가:
```yaml
    deploy:
      replicas: 2
    healthcheck:
      test: ["CMD-SHELL", "wget -q -O- http://localhost:3000/api/health >/dev/null 2>&1 || exit 1"]
      interval: 10s
      timeout: 5s
      retries: 5
```
(web의 health 경로는 Next.js. 실제 경로가 `/api/health`가 아니면 nginx health나 `/`로 조정 — Step 4 검증에서 확정.)

- [ ] **Step 2: api 서비스 — container_name 제거 + replicas**

`api:` 서비스에서 `container_name: campfire-api` 삭제, 추가:
```yaml
    deploy:
      replicas: 2
    healthcheck:
      test: ["CMD-SHELL", "wget -q -O- http://localhost:3001/health >/dev/null 2>&1 || exit 1"]
      interval: 10s
      timeout: 5s
      retries: 5
```
(api `/health`는 deploy.sh `[9/9]`가 이미 쓰는 경로.)

- [ ] **Step 3: admin은 그대로**(replicas 1, container_name 유지).

- [ ] **Step 4: compose 유효성**

Run: `cd infra/docker && PG_HOST=x DB_PASSWORD=x AUTH_SECRET=x LIVEKIT_API_SECRET=x INTERNAL_SCHEDULER_TOKEN=x LIVEKIT_URL=wss://x APP_URL=https://x GRAFANA_PASSWORD=x LOADTEST_AGENT_SECRET=x docker compose -f docker-compose.prod.yml config --quiet`
Expected: 에러 없음.

- [ ] **Step 5: 커밋**

```bash
git add infra/docker/docker-compose.prod.yml
git commit -m "feat(infra): web/api 레플리카 2 + container_name 제거(호스트 내 수평확장)"
```

### Task 1.3: nginx 내부 LB + webhook 경유 (nginx.conf)

**Files:** Modify `infra/nginx/nginx.conf` (upstream), 필요 시 `infra/nginx/campfire-locations.inc`

- [ ] **Step 1: upstream을 도커 DNS resolver+변수로 (라운드로빈)**

`nginx.conf` 상단 `upstream web {...}` / `upstream api {...}`(고정 컨테이너명) 제거하고, http 컨텍스트에 resolver 추가:
```
resolver 127.0.0.11 valid=10s ipv6=off;
```
`campfire-locations.inc`의 proxy_pass를 변수화(컨테이너 IP 변동·레플리카 재해석):
```
# location / (web)
set $web_backend web:3000;
proxy_pass http://$web_backend;
# location /socket.io/ (api)
set $api_backend api:3001;
proxy_pass http://$api_backend/socket.io/;
# location /_next/static/ → http://$web_backend 동일
```
(서비스명 `web`/`api`는 도커 임베디드 DNS가 레플리카 IP들로 응답 → 변수 proxy_pass가 매 요청 재해석해 분산. livekit upstream의 placeholder 방식과 구분: 여기선 서비스 DNS 사용.)

- [ ] **Step 2: webhook이 web upstream으로 가는지 확인/명시**

`/api/v1/livekit/webhook`은 `location /`(→ `$web_backend`)에 포함됨 → 별도 작업 불필요. 단 **livekit-1의 webhook 호출 대상 URL을 web 직접포트→nginx로 변경**(Task 3.2).

- [ ] **Step 3: nginx 문법 점검(로컬 컨테이너로)**

Run: `docker run --rm -v $PWD/infra/nginx/nginx.conf:/etc/nginx/nginx.conf:ro -v $PWD/infra/nginx/campfire-locations.inc:/etc/nginx/conf.d/campfire-locations.inc:ro nginx:alpine nginx -t 2>&1 | tail -5`
Expected: `syntax is ok` / `test is successful`. (resolver 127.0.0.11은 도커 네트워크 밖이라 -t에서 경고 가능하나 syntax는 통과.)

- [ ] **Step 4: 커밋**

```bash
git add infra/nginx/nginx.conf infra/nginx/campfire-locations.inc
git commit -m "feat(infra): nginx web/api upstream을 도커 DNS resolver+변수로(레플리카 LB)"
```

### Task 1.4: deploy.sh의 container_name 의존 조정

**Files:** Modify `infra/deploy.sh`

> Review Gate. `campfire-web`/`campfire-api` 고정 이름 참조 지점을 서비스명/레플리카 인지로.

- [ ] **Step 1: 참조 지점 탐색**

Run: `grep -nE "campfire-web|campfire-api" infra/deploy.sh`
각 지점을 `docker compose ps`/서비스명 기반으로 대체(예: health의 critical 컨테이너 카운트가 고정 이름 가정 시 레플리카 수 반영).

- [ ] **Step 2: health 컨테이너 점검 로직 조정**

`[9/9] health`의 critical 컨테이너 확인이 `campfire-web`/`campfire-api` 단수 가정이면, `docker compose -f ... ps --status running web api`로 레플리카 각각 running 확인하도록 수정(정확한 현 로직은 Step1 결과로 확정).

- [ ] **Step 3: 문법 + 커밋**

Run: `bash -n infra/deploy.sh && echo OK`
```bash
git add infra/deploy.sh
git commit -m "fix(deploy): web/api 레플리카(container_name 제거) 대응 health 조정"
```

---

## Phase 2 — 증설 적용 (terraform, 사람 게이트)

### Task 2.1: 인스턴스 resize (점검 윈도우)

- [ ] **Step 1: 점검 공지 + plan 최종 확인**

Run: `cd infra/terraform && terraform plan -no-color | grep -E "update in-place|replace"`
Expected: `update in-place`만. replace면 **중단**(콘솔 수동 resize).

- [ ] **Step 2: apply (오너 승인 후)**

Run: `terraform apply` → 인스턴스 reboot(수 분). 부팅 후 `nproc` 8, `free -h` 48GB 확인.

- [ ] **Step 3: 부팅 후 스택 자동 복구 확인**

`docker ps`로 컨테이너 기동 확인(restart:unless-stopped). 누락 시 `deploy.sh` 재실행.

**Verify:** `nproc=8`, 메모리 48GB, 전 컨테이너 running.

---

## Phase 3 — 배포 + 검증

### Task 3.1: 레플리카 배포

- [ ] **Step 1: 배포**

Run: `bash infra/deploy.sh 152.70.246.166`
Expected: web 2·api 2 레플리카 기동, `[9/9] health 통과`, `✅ 배포 완료`.

- [ ] **Step 2: 레플리카·분산 확인**

Run: `ssh ubuntu@152.70.246.166 'docker compose -f /opt/campfire/infra/docker/docker-compose.prod.yml ps web api'`
Expected: web×2, api×2 running. nginx 로그/요청으로 라운드로빈 분산 확인.

### Task 3.2: LiveKit webhook 경유 전환 + 검증

- [ ] **Step 1: livekit-1 webhook URL을 nginx 경유로**

분리 호스트 livekit 설정(webhook 대상)을 web 직접포트 → `https://<도메인>/api/v1/livekit/webhook`(nginx) 로 변경.

- [ ] **Step 2: webhook 수신 검증**

영상 강의 입장 → 녹화 자동 시작(track_published webhook) 동작 확인. recording row/egress 생성 확인.
Expected: webhook 200, 녹화 정상.

### Task 3.3: 부하 재측정

- [ ] **Step 1: k6 1000 동접 재측정**

Run: `WEB_URL=https://campfire.likelion.net k6 run infra/loadtest/k6-web-1000ccu.js`
Expected: connect 실패율 이전(10%) 대비 ↓, 호스트 load 여유(8코어 대비 충분 하회). 결과를 `docs/loadtest-results-<date>.md`에 기록.

- [ ] **Step 2: (선택) loadtest VM 분산 재측정**

`infra/terraform/loadtest_generator.tf` count=1 + `docs/runbook/loadtest-generator-vm.md`로 분산 소스 정밀 측정(단일 Mac caveat 해소).

- [ ] **Step 3: 기능 스모크**

브라우저: 로그인·채팅 송수신·영상 입장 정상.

---

## Phase 4 — 정리 / ADR

### Task 4.1: ADR + WORKLOG

**Files:** Create `docs/adr/009-app-tier-scaleup.md`

- [ ] **Step 1: ADR 작성** — 결정(8/48 + replicas), 근거(부하결과), webhook 경유 전환, 롤백.

- [ ] **Step 2: 커밋**

```bash
git add docs/adr/009-app-tier-scaleup.md
git commit -m "docs(adr): 009 앱 티어 스케일업(8 OCPU + web/api 복제)"
```

---

## Self-Review

**1. Spec coverage:**
- 수직 증설(8/48) → Task 1.1, Phase 2 ✓
- web×2/api×2 레플리카(container_name 제거) → Task 1.2 ✓
- nginx 내부 LB(resolver+변수) → Task 1.3 ✓
- webhook 포트 처리(nginx 경유) → Task 1.3 Step2, Task 3.2 ✓
- container_name 의존 조정 → Task 1.4 ✓
- redis 어댑터 전제 → Phase 0 Step1(확인됨) ✓
- 검증(k6 재측정·webhook·스모크) → Phase 3 ✓
- resize 데이터 소실 게이트 → Phase 0 Step2 / Phase 2 Step1 ✓

**2. Placeholder scan:** health 경로(`/api/health` 등)는 "검증에서 확정"으로 명시(실 경로 확인 필요) — 외부 미확정 처리. deploy.sh 조정은 "Step1 grep 결과로 확정" — 현 코드 의존이라 정당. 그 외 코드 블록 완전.

**3. Type consistency:** 서비스명 `web`/`api`, 변수 `$web_backend`/`$api_backend`, replicas 2/2/1, 사양 8/48이 전반 일관.

**핵심 게이트**: Phase 0 Step2(resize in-place 확인) → replace면 데이터 소실이므로 반드시 선확인. Phase 2 apply·점검 윈도우는 사람 게이트.
