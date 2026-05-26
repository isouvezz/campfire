# DB 분리 (OCI managed PostgreSQL, HA) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> ⚠️ **이 plan은 운영 인프라/실데이터 cutover를 포함한다.** OCI 콘솔 작업·비용 승인·점검 윈도우 일정은 **사람 게이트(오너 승인)** 가 필요하다. 자율 실행 금지 구간을 각 Phase에 명시했다. 단위테스트가 아니라 **실 ops 검증**(psql 접속·loadtest·페일오버 드릴·복원)이 verify다.

**Goal:** 동거 중인 PostgreSQL을 OCI managed PostgreSQL(HA)로 분리하고, PgBouncer 풀러 + Prisma 이중 URL로 1000 동접 운영을 견디게 한다.

**Architecture:** terraform로 managed PG(HA, private endpoint)를 프로비저닝하고, 앱 호스트에 PgBouncer(transaction 모드)를 둔다. Prisma는 런타임(`DATABASE_URL`→풀러)과 마이그레이션(`DIRECT_URL`→PG 직결)을 분리한다. 점검 윈도우에 pg_dump/restore로 cutover하고, 구 컨테이너는 롤백 윈도우 동안 보존한다.

**Tech Stack:** OCI Database with PostgreSQL, terraform(OCI provider), PgBouncer, Prisma, docker compose, bash.

설계 근거: `docs/superpowers/specs/2026-05-26-db-separation-design.md`

---

## Phase 0 — OCI 역량 검증 (게이트: 결과로 spec/이후 Task 값 확정)

> spec §사전검증. **terraform 작성 전 반드시 선행.** 가정이 틀리면 spec 갱신 후 진행.

### Task 0.1: OCI Database with PostgreSQL 사양 확정

**Files:**
- Modify: `docs/superpowers/specs/2026-05-26-db-separation-design.md` (검증 결과 반영)

- [ ] **Step 1: OCI 문서/콘솔로 아래를 조사해 표로 기록**

확인 항목과 기록 위치(spec의 "사전 검증 항목" 아래에 결과 subsection 추가):
- HA 구성 방식·용어, 자동 페일오버 RTO, AD/FD 배치.
- 내장 커넥션 풀러 제공 여부·모드(transaction 지원?). → PgBouncer A안 vs 내장 B안 결정.
- 지원 PostgreSQL 메이저 버전(16 지원?).
- shape/flex OCPU·메모리·스토리지·IOPS 옵션 + 월 비용(단일 vs HA).
- PITR 보존 기간, 백업 스케줄, 수동 백업 API.
- TLS/CA 요구, 접속 문자열 형식, private endpoint 네트워킹(VCN/subnet/NSG).
- terraform OCI provider 리소스 타입·필수 인자(`oci_psql_db_system` 등).

확인 경로: `https://docs.oracle.com/en-us/iaas/Content/postgresql/home.htm`, terraform registry `oracle/oci` provider, OCI 콘솔.

- [ ] **Step 2: 결정 기록 + 비용 산정**

spec에 ① 풀러 A/B 결정 ② 확정 shape ③ HA 월 비용을 적고 커밋.

```bash
git add docs/superpowers/specs/2026-05-26-db-separation-design.md
git commit -m "docs(infra): DB 분리 OCI 사전검증 결과 반영(shape·풀러·비용)"
```

- [ ] **Step 3: 비용/구성 오너 승인 (사람 게이트)**

ESCALATION.md에 비용·shape·HA 여부를 적고 오너 승인 받기. 승인 전 terraform `apply` 금지.

**Verify:** spec에 모든 사전검증 항목이 "확인됨/수치"로 채워져 있고, 오너 승인이 ESCALATION에 기록됨.

---

## Phase 1 — Terraform: managed PG(HA) + 네트워킹 프로비저닝

> 기존 패턴: `infra/terraform/livekit_hosts.tf`, `egress_workers.tf`를 참조 모델로.

### Task 1.1: DB terraform 모듈 작성

**Files:**
- Create: `infra/terraform/db.tf`
- Modify: `infra/terraform/variables.tf`, `infra/terraform/outputs.tf`, `infra/terraform/terraform.tfvars.example`

- [ ] **Step 1: `livekit_hosts.tf`의 네트워킹/NSG 패턴 확인**

Run: `sed -n '1,80p' infra/terraform/livekit_hosts.tf`
Expected: subnet/NSG/security list 정의 방식 파악(이 패턴을 DB에 재사용).

- [ ] **Step 2: `infra/terraform/db.tf` 작성 — managed PG(HA) + private subnet + NSG**

Phase 0에서 확정한 리소스 타입/인자로 작성. 골격(확정 값으로 채움):
```hcl
# OCI Database with PostgreSQL — HA, private endpoint.
# shape/version/storage는 Phase 0 확정값 사용. NSG는 앱 호스트 subnet만 :5432 허용.
resource "oci_psql_db_system" "campfire" {
  compartment_id = var.compartment_id
  display_name   = "campfire-db"
  db_version     = var.db_pg_version           # Phase 0: 16
  shape          = var.db_shape                # Phase 0 확정
  instance_count = 2                           # HA: primary + standby
  # storage / network_details(private subnet) / credentials 등 Phase 0 스키마대로
  network_details { subnet_id = var.db_subnet_id }
}
```

- [ ] **Step 3: 변수/출력 추가**

`variables.tf`에 `db_pg_version`, `db_shape`, `db_subnet_id` 등 추가. `outputs.tf`에 `db_private_endpoint`(접속 호스트) 출력. `terraform.tfvars.example`에 예시값.

- [ ] **Step 4: plan 검증(apply 아님)**

Run: `cd infra/terraform && terraform init && terraform plan`
Expected: 신규 PG 시스템·NSG만 추가, 기존 리소스 변경 없음. 에러 없음.

- [ ] **Step 5: 커밋**

```bash
git add infra/terraform/db.tf infra/terraform/variables.tf infra/terraform/outputs.tf infra/terraform/terraform.tfvars.example
git commit -m "feat(infra): managed PostgreSQL(HA) terraform 모듈 추가"
```

### Task 1.2: 프로비저닝 + 접속 검증 (사람 게이트: apply)

- [ ] **Step 1: apply (오너 승인 후)**

Run: `cd infra/terraform && terraform apply`
Expected: PG 시스템 생성(수~수십 분), `terraform output db_private_endpoint` 값 확보.

- [ ] **Step 2: 앱 호스트에서 접속 검증**

Run(앱 호스트 ssh): `psql "postgresql://<admin>@<endpoint>:5432/postgres?sslmode=require" -c 'select version();'`
Expected: PostgreSQL 16.x 버전 출력. TLS로 접속됨.

- [ ] **Step 3: 보안 검증 — 외부 접근 거부**

Run(앱 subnet 밖, 예: 로컬 Mac): `nc -vz -w5 <endpoint> 5432`
Expected: 연결 거부/타임아웃(NSG가 앱 subnet만 허용).

**Verify:** 앱 호스트에서 TLS 접속 OK, 외부에서 차단 OK.

---

## Phase 2 — 풀러 + Prisma 이중 URL + deploy.sh (코드, cutover 전 준비)

### Task 2.1: Prisma directUrl 추가

**Files:**
- Modify: `prisma/schema.prisma:8-11` (datasource 블록)

- [ ] **Step 1: 현 datasource 확인**

Run: `sed -n '1,12p' prisma/schema.prisma`
Expected: `datasource db { provider = "postgresql"  url = env("DATABASE_URL") }` 형태.

- [ ] **Step 2: `directUrl` 추가**

```prisma
datasource db {
  provider  = "postgresql"
  url       = env("DATABASE_URL")   // 런타임 — PgBouncer(transaction) 경유
  directUrl = env("DIRECT_URL")     // 마이그레이션 — managed PG 직결
}
```

- [ ] **Step 3: 생성·타입 확인**

Run: `pnpm prisma generate && pnpm --filter @campfire/web typecheck`
Expected: 에러 없음(`DIRECT_URL` 미설정이어도 generate는 통과; 런타임/마이그레이션 시점에만 필요).

- [ ] **Step 4: 커밋**

```bash
git add prisma/schema.prisma
git commit -m "feat(db): Prisma directUrl 추가(마이그레이션 직결/런타임 풀러 분리)"
```

### Task 2.2: PgBouncer 컨테이너 + CA 인증서 배포

> Phase 0 검증 결과 **OCI 내장 풀러 없음 → PgBouncer 확정**(B안 폐기). managed PG는 TLS `verify-full` 강제라 **CA 인증서 `dbsystem.pub`** 를 앱 호스트에 두고 PgBouncer가 검증해야 한다.

**Files:**
- Modify: `infra/docker/docker-compose.prod.yml` (postgres 블록 제거, pgbouncer 추가)
- Create: `infra/docker/pgbouncer/pgbouncer.ini`, `infra/docker/pgbouncer/userlist.txt`(템플릿; 실값은 .env/배포 시 주입)
- 서버 배치: `/opt/campfire/infra/docker/pgbouncer/dbsystem.pub`(OCI 콘솔에서 다운로드, 미커밋 — `.gitignore`/`deploy.sh` exclude 확인)

- [ ] **Step 1: pgbouncer.ini (transaction 모드)**

```ini
[databases]
campfire = host=${PG_HOST} port=5432 dbname=campfire
[pgbouncer]
listen_addr = 0.0.0.0
listen_port = 6432
auth_type = scram-sha-256
pool_mode = transaction
max_client_conn = 1000
default_pool_size = 20
server_tls_sslmode = verify-full
server_tls_ca_file = /etc/pgbouncer/dbsystem.pub
```

- [ ] **Step 2: compose에 pgbouncer 서비스 추가 + postgres 제거**

```yaml
  pgbouncer:
    image: edoburu/pgbouncer:latest   # Phase 0에서 핀 버전 확정
    container_name: campfire-pgbouncer
    restart: unless-stopped
    environment:
      PG_HOST: ${PG_HOST:?managed PG private endpoint 필수}
    volumes:
      - ./pgbouncer/pgbouncer.ini:/etc/pgbouncer/pgbouncer.ini:ro
      - ./pgbouncer/dbsystem.pub:/etc/pgbouncer/dbsystem.pub:ro   # OCI managed PG CA (verify-full)
    ports:
      - "127.0.0.1:6432:6432"
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -p 6432 || exit 1"]
      interval: 10s
      timeout: 5s
      retries: 5
```
그리고 기존 `postgres:` 서비스 블록 삭제, web/api/admin의 `depends_on: postgres` 제거.

- [ ] **Step 3: compose 유효성**

Run: `cd infra/docker && docker compose -f docker-compose.prod.yml --env-file <(echo) config --quiet 2>&1 | head`
Expected: postgres 제거 후 누락 참조 없음(필수 env는 경고만, 문법 OK).

- [ ] **Step 4: 커밋**

```bash
git add infra/docker/docker-compose.prod.yml infra/docker/pgbouncer/
git commit -m "feat(infra): PgBouncer(transaction) 추가 + postgres 컨테이너 제거"
```

### Task 2.3: deploy.sh 마이그레이션을 DIRECT_URL로 + 데이터 서비스 단계 정리

**Files:**
- Modify: `infra/deploy.sh` (마이그레이션 스텝 `[6/9]` ~234줄, 데이터 서비스 `[5/9]`)

> ⚠️ Review Gate. 외과적 수정 + 검증 동반.

- [ ] **Step 1: 마이그레이션 DATABASE_URL → DIRECT_URL(PG 직결)**

`[6/9]`의 `docker run ... -e DATABASE_URL="postgresql://...@campfire-postgres:5432/..."` 를
`-e DATABASE_URL="$DIRECT_URL"`(.env의 DIRECT_URL = managed PG 직결, prepared statement 정상)로 교체. 네트워크 탐지(`campfire-postgres`) 로직 제거.

- [ ] **Step 2: `[5/9]` 데이터 서비스 시작에서 postgres 제외**

`up -d --wait postgres redis` → `up -d --wait redis`(postgres는 외부 managed라 기동 대상 아님). pgbouncer는 `[7/9]` 전체 기동에 포함됨.

- [ ] **Step 3: 문법 + 인자 가드**

Run: `bash -n infra/deploy.sh && bash infra/deploy.sh 2>&1 | head -1`
Expected: syntax OK, 인자 가드 메시지 정상.

- [ ] **Step 4: 커밋**

```bash
git add infra/deploy.sh
git commit -m "fix(deploy): 마이그레이션 DIRECT_URL화 + 데이터 서비스에서 postgres 제외"
```

---

## Phase 3 — Cutover (점검 윈도우, 사람 게이트)

> 오너와 점검 시각 합의 후 실행. 전 과정 백업·롤백 가능 상태 유지.

### Task 3.1: 데이터 이전 + 전환

- [ ] **Step 1: 점검 공지 + 앱 중단**

앱 호스트: `cd /opt/campfire/infra/docker && docker compose -f docker-compose.prod.yml stop web api admin`
(또는 점검 페이지). DB 쓰기 정지 확인.

- [ ] **Step 2: 현 컨테이너 → dump**

Run: `docker exec campfire-postgres pg_dump -U campfire -Fc campfire > /opt/campfire/backups/cutover-$(date +%Y%m%d%H%M).dump`
Expected: dump 파일 생성, 크기 > 0.

- [ ] **Step 3: managed PG로 restore**

Run(앱 호스트): `pg_restore --no-owner --no-privileges -d "postgresql://<admin>@<endpoint_fqdn>:5432/campfire?sslmode=verify-full&sslrootcert=/opt/campfire/infra/docker/pgbouncer/dbsystem.pub" /opt/campfire/backups/cutover-*.dump`
Expected: 에러 없음(또는 무해한 already-exists만). 주요 테이블 행수 sanity:
`psql "postgresql://<admin>@<endpoint_fqdn>:5432/campfire?sslmode=verify-full&sslrootcert=.../dbsystem.pub" -c "select count(*) from users; select count(*) from messages;"` 가 구 DB와 일치.

- [ ] **Step 4: 서버 `.env` 갱신**

`/opt/campfire/infra/docker/.env`:
```
PG_HOST=<managed PG private endpoint FQDN>
DATABASE_URL=postgresql://campfire:<pw>@127.0.0.1:6432/campfire?sslmode=disable&pgbouncer=true                          # 로컬 PgBouncer 경유(앱→풀러는 평문)
DIRECT_URL=postgresql://campfire:<pw>@<endpoint_fqdn>:5432/campfire?sslmode=verify-full&sslrootcert=/opt/campfire/infra/docker/pgbouncer/dbsystem.pub   # PG 직결(마이그레이션, TLS verify-full)
```

- [ ] **Step 5: 배포(전환 반영)**

Run: `bash infra/deploy.sh 152.70.246.166`
Expected: `prisma migrate deploy`(DIRECT_URL) drift 0, pgbouncer/web/api/admin 기동, `[9/9] health 통과`, `✅ 배포 완료!`.

**Verify:** health 통과 + 기능 스모크(로그인·채팅 전송·영상 입장·캡쳐 모니터링 진입) 정상.

---

## Phase 4 — 검증 (DoD)

### Task 4.1: 부하·HA·복원·보안 검증

- [ ] **Step 1: 1000 동접 loadtest**

`infra/terraform/loadtest_generator.tf`로 1000 동접 시뮬. 측정:
- managed PG 활성 커넥션 수(풀러로 소수 유지되는지), 쿼리 p95, 에러율.
Expected: 커넥션이 PG max 미만으로 억제, p95 허용범위, 에러율 ~0.

- [ ] **Step 2: 페일오버 드릴**

OCI 콘솔/CLI로 primary 강제 전환(또는 standby 승격). 앱 로그에서 재연결 확인, 다운타임 측정.
Expected: 자동 페일오버 + 앱 자동 재연결, 다운타임이 합의된 RTO 이내.

- [ ] **Step 3: PITR 복원 테스트**

임의 시점으로 별도 인스턴스/DB에 복원 → 행수 확인.
Expected: 복원 성공, 데이터 일관.

- [ ] **Step 4: 보안 재확인**

앱 subnet 밖에서 `nc -vz <endpoint> 5432` → 거부. TLS 강제 확인.

- [ ] **Step 5: 결과 기록**

WORKLOG + ADR에 측정치 기록.

---

## Phase 5 — 정리 + ADR

### Task 5.1: 롤백 윈도우 후 구 리소스 제거 + ADR

**Files:**
- Create: `docs/adr/008-db-separation.md`
- Modify: `infra/docker/docker-compose.prod.yml`(이미 postgres 제거됐으면 잔여 볼륨/주석 정리), 서버의 구 `postgres-data` 볼륨

- [ ] **Step 1: 롤백 윈도우(예: 운영 안정 수일) 경과 확인 후 구 데이터 정리**

앱 호스트: 구 `postgres-data` 볼륨 백업 1부 보관 후 제거. (성급한 삭제 금지 — 안정 확인 후.)

- [ ] **Step 2: ADR 작성**

`docs/adr/008-db-separation.md` — 결정(managed PG/HA/풀러), 근거, 비용, 검증 결과, 롤백 경로.

- [ ] **Step 3: 커밋**

```bash
git add docs/adr/008-db-separation.md infra/docker/docker-compose.prod.yml
git commit -m "docs(adr): 008 DB 분리(managed PostgreSQL HA) 기록 + 잔여 정리"
```

---

## Self-Review

**1. Spec coverage:**
- managed PG(HA) 프로비저닝 → Phase 1 ✓
- 커넥션 풀러(A/B) → Phase 0 결정 + Task 2.2 ✓
- Prisma 이중 URL + 마이그레이션 직결 → Task 2.1, 2.3 ✓
- 네트워크/보안(private, NSG, TLS) → Task 1.1/1.2, 4.1 ✓
- 점검윈도우 cutover(dump/restore/롤백 보존) → Phase 3 ✓
- 검증(loadtest 1000·페일오버·PITR·보안) → Phase 4 ✓
- 영향 파일·ADR → Phase 5 ✓
- **사전 검증 항목 → Phase 0 (게이트)** ✓

**2. Placeholder scan:** OCI 리소스 인자/shape/엔드포인트는 "Phase 0에서 확정"으로 명시 — 이는 외부 시스템 미확정값을 검증 게이트로 처리한 것(가짜 placeholder 아님). 코드가 들어가는 Task(Prisma, pgbouncer.ini, deploy.sh)는 완전한 내용 포함.

**3. Type consistency:** `DATABASE_URL`/`DIRECT_URL`/`PG_HOST` 변수명, `campfire-pgbouncer`/`6432`, A안/B안 분기가 Task 전반 일관.

**주의:** Phase 1 apply·Phase 3 cutover·Phase 0 Step3은 **사람 게이트**. 자율 실행 시 이 지점에서 멈추고 오너 승인을 받을 것.
