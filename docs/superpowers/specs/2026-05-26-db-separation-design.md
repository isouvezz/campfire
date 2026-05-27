# DB 분리 — OCI managed PostgreSQL (1000 동접 실운영)

> 작성일: 2026-05-26 · 상태: 설계 승인 대기
> 선행 분석: WORKLOG 2026-05-26 "DB 동거 보안/안정성 평가". 분리 패턴 선례: ADR-007(egress), SFU 분리.

## 배경 / 문제

현재 PostgreSQL은 웹 서버와 **같은 호스트**(2 vCPU / 11GB / 49GB disk)에서 docker 컨테이너로 동거한다.
같은 호스트에 web·api·admin·redis·nginx + 모니터링 7종까지 13개 컨테이너가 함께 돈다.
POC 부하(load 0.13)에선 문제없으나, **1000 동접 실운영** 목표에선 다음이 리스크다:

- **2 vCPU 경합**: 피크에 web(Socket.io 팬아웃·Prisma 쿼리)와 postgres가 단 2코어를 다툼.
- **단일 장애점**: 호스트 다운 시 web·DB 동시 중단, 페일오버 없음.
- **보안 블래스트 반경**: 인터넷 노출된 web/api 침해 시 같은 호스트의 DB(`localhost:5432`)·평문 백업에 직접 접근.
- **리소스 격리 부재**: redis(256mb) 외 컨테이너 메모리 제한 없음 → web 누수가 postgres OOM 연쇄 가능.
- **디스크 공유**: postgres 데이터 + 로그 + 백업 + 이미지가 한 49GB 디스크.

## 목표 / 비목표

**목표:** DB를 OCI managed PostgreSQL(HA)로 분리하고, 1000 동접용 커넥션 풀러를 도입한다.

**결정사항(브레인스토밍 확정):**
1. **OCI Database with PostgreSQL** (managed) — 백업·PITR·패치·HA를 OCI가 관리.
2. **HA**: primary + standby, 자동 페일오버.
3. **커넥션 풀러 포함**: 앱과 PG 사이 transaction 풀링.
4. **Cutover**: 점검 윈도우(수분~수십분), `pg_dump`/restore.

**비목표(YAGNI):**
- web/api 자체의 수평 확장 설계(별도). 단, 풀러가 향후 확장을 막지 않도록 구성.
- 모니터링 스택 분리(별도 검토).
- 무중단 마이그레이션(논리복제) — 점검 윈도우 허용으로 불필요.

## ⚠️ 사전 검증 항목 (구현 전 OCI 현행 문서로 확정)

설계는 아래를 가정하나, **단정하지 않으며** plan 착수 전 OCI 공식 문서/콘솔로 확인한다:

- OCI "Database with PostgreSQL" 의 **HA 구성 방식·용어**(고가용성 옵션, AD/FD 배치), 자동 페일오버 RTO.
- **내장 커넥션 풀러 제공 여부/모드.** 충분하면 PgBouncer 대체 가능(아래 §커넥션 풀링 택1).
- 지원 **PostgreSQL 메이저 버전**(현 스키마는 16-alpine 기준 — 16 지원 확인).
- **shape/플렉스 OCPU·메모리·스토리지·IOPS** 옵션과 가격.
- **PITR 보존 기간**, 백업 스케줄, 수동 백업 API.
- **TLS/CA** 요구사항, 접속 문자열 형식, private endpoint 네트워킹 모델(VCN/subnet/NSG).
- terraform OCI provider의 해당 리소스 타입(`oci_psql_db_system` 등) 스키마.

확인 결과가 가정과 다르면 spec를 갱신한다.

## ✅ 사전 검증 결과 (2026-05-26, OCI 공식 문서/terraform registry 기준)

| 항목 | 결과 | 출처 |
|------|------|------|
| HA/페일오버 | `instance_count` ≥ 2 노드면 **자동 페일오버**(헬스체크/리소스고갈 트리거, 수초 내 standby 승격). **99.99% SLA, RTO < 2분, RPO 0(무손실)**. **regional data placement**로 AD 장애도 견딤 | high-availability.htm |
| PG 버전 | **14·15·16·17 지원** → 현 스키마 **16 그대로 OK**. 마이너 업글은 유지보수 윈도우에 자동 | upgrades.htm |
| 내장 풀러 | **없음.** Oracle이 **PgBouncer(transaction 모드) 사용을 직접 권장** → **A안(PgBouncer) 확정**, B안 폐기 | monitoring-troubleshooting-guide |
| 네트워킹 | **private 전용**(퍼블릭 IP 불가). 앱은 같은 VCN/subnet에서 접속. 외부(로컬 Mac)는 **bastion 포트포워딩** 필요 | connect-to-db.htm |
| TLS | **필수, `sslmode=verify-full`** + 콘솔에서 받은 **CA 인증서 `dbsystem.pub`** 필요. 포트 5432 | connect-to-db.htm |
| 백업/PITR | 자동 백업 **일/주/월** 스케줄, 보존 **최대 35일**. 백업은 OCI Object Storage 과금 | backups.htm, billing |
| terraform | **`oci_psql_db_system`**(provider oracle/oci 7.x). 필수: `shape`·`instance_count`·`db_version`·`storage_details`·`network_details`. flex로 `instance_ocpu_count`·`instance_memory_size_in_gbs` 독립 지정. 엔드포인트는 `oci_psql_db_system_connection_detail` data source | registry oracle/oci |
| shape | **flex** 예: `PostgreSQL.VM.Standard.E4.Flex` — OCPU·메모리 독립 선택 | registry, pricing |

**확정 사항:**
- 풀러 = **PgBouncer transaction 모드**(plan Task 2.2 진행, B안 분기 제거).
- 버전 = **16**.
- HA = `instance_count=2` + regional placement.
- 사이징(초기, loadtest로 확정): **4 OCPU / 32GB / storage 256GB(flex) / instance_count=2**, shape `PostgreSQL.VM.Standard.E4.Flex`.

**설계 영향 추가 항목(검증으로 새로 드러남):**
- **CA 인증서 배포**: `dbsystem.pub`를 앱 호스트에 두고 web/api/PgBouncer가 TLS `verify-full`로 검증하도록 마운트. → plan에 배포 단계 추가 필요.
- **로컬 접속은 bastion 경유**: cutover의 dump/restore·진단은 앱 호스트(VCN 내)에서 수행하면 직결 가능. 로컬 Mac에서 직접 psql은 bastion 포트포워딩.
- PgBouncer→PG는 `server_tls_sslmode=verify-full`(+CA), 앱→PgBouncer는 로컬 평문 가능.

**비용:** 메모리 단가 확인됨(≤10GB $0.0194/GB·hr, >10GB 구간 $0.0136/GB·hr 추가). **OCPU/hr·Database Optimized Storage/GB·월 단가는 Oracle 가격 페이지가 봇 차단(403)이라 미확정** → Phase 0 Step 3에서 **OCI Cost Estimator/콘솔로 확정** 후 오너 승인. HA(2노드)는 단일 대비 약 2배.

## 아키텍처

```
[현재]
  앱호스트(2vCPU/11GB) ── docker network ── postgres 컨테이너(동거)

[목표]
  앱호스트                                  OCI Database with PostgreSQL (HA)
   web/api ─┐                                ┌─ primary  ─┐ 자동
            ├─ PgBouncer ──TLS :5432────────┤            ├ 페일오버
   (Prisma) ┘  (transaction 모드)            └─ standby ──┘
                                              private subnet · 자동백업 · PITR
```

- managed PG는 private endpoint(퍼블릭 IP 없음), 앱 호스트 subnet에서만 인바운드 허용.
- postgres 컨테이너는 `docker-compose.prod.yml`에서 제거. 로컬 dev compose에는 유지(개발 영향 0).

## 컴포넌트

### 1. OCI managed PostgreSQL (HA)
- terraform 신규 모듈 `infra/terraform/db.tf`(가칭) — livekit/egress 모듈 패턴.
- HA 활성, private subnet, NSG로 앱 subnet만 :5432 허용, TLS 강제.
- 초기 사이징(채팅/교육 워크로드, OLAP 아님): **4 OCPU / 32–64GB + HA**, 스토리지·IOPS는 shape 기준. **loadtest로 확정.**

### 2. 커넥션 풀링 (택1, §사전검증 후)
- **A안(기본): PgBouncer transaction 모드 컨테이너**를 앱 호스트에 추가(`docker-compose.prod.yml`).
  앱→PgBouncer 로컬 홉(빠름) → managed PG. 다수 Prisma 커넥션을 PG 서버 커넥션 소수로 멀티플렉싱.
- **B안: OCI 내장 풀러** — transaction 풀링을 충분히 제공하면 PgBouncer 생략. 사전검증에서 판단.
- 어느 쪽이든 Prisma 런타임 연결은 `?pgbouncer=true`(prepared statement 비활성), `connection_limit` 튜닝.

### 3. Prisma 이중 URL
- `schema.prisma` datasource에 `directUrl` 추가:
  - `url = env("DATABASE_URL")` — 런타임(풀러 경유).
  - `directUrl = env("DIRECT_URL")` — 마이그레이션(PG 직결).
- 이유: transaction 풀링은 DDL/advisory lock과 충돌 → `prisma migrate deploy`는 직결 필요.
- `deploy.sh [6/9]` 마이그레이션 스텝의 `DATABASE_URL`을 **`DIRECT_URL`로 교체**.

## 데이터 흐름 — Cutover (점검 윈도우)

1. terraform로 managed PG(HA) + 네트워킹(subnet/NSG) 프로비저닝, 접속 검증(`psql`).
2. (A안 시) PgBouncer 구성 추가 + 로컬 접속 검증.
3. **점검 모드 진입**(공지 후 web/api 중단 또는 read-only 안내).
4. `pg_dump -Fc`(현 컨테이너) → managed PG로 `pg_restore`. 행수/주요 테이블 sanity 체크.
5. 호스트 `.env` 갱신: `DATABASE_URL`(풀러→PG), `DIRECT_URL`(PG 직결). deploy.sh 마이그레이션 스텝 DIRECT_URL화.
6. `prisma migrate deploy`(DIRECT_URL) → **drift 0 확인**.
7. 앱 기동 → `[9/9] health` 통과 + 스모크(로그인·채팅·영상 입장).
8. **구 postgres 컨테이너/볼륨은 롤백 윈도우(예: 수일) 보존** 후 compose에서 제거.

## 에러 처리 / 롤백

| 상황 | 대응 |
|------|------|
| Cutover 중 restore 실패 | `.env`를 구 컨테이너로 원복 후 재기동. 구 데이터 보존이라 무손실. |
| 마이그레이션 drift | 직결로 `migrate deploy` 재실행, drift 원인 조사 후 진행. |
| PgBouncer 다운(A안) | `restart: unless-stopped` + healthcheck. 장애 시 앱 DB 연결 불가 → 알림. |
| managed PG 페일오버 발생 | OCI 자동 승격. 앱은 커넥션 재시도(Prisma/PgBouncer 재연결)로 회복. loadtest에서 검증. |
| 점검 윈도우 초과 | 롤백 후 원인 분석, 재시도. |

## 검증 (Definition of Done)

1. **연결**: 앱→PgBouncer→managed PG 정상, `prisma migrate deploy`(DIRECT_URL) 성공·drift 0.
2. **보안**: managed PG 퍼블릭 IP 없음, 앱 subnet 외부에서 :5432 접속 거부 확인. TLS 강제 확인.
3. **부하(1000 동접)**: `loadtest_generator.tf`로 1000 동접 시뮬 → PG 활성 커넥션 수(풀러로 억제), 쿼리 p95 지연, 에러율 측정.
4. **HA**: primary 강제 중단 → 자동 페일오버 + 앱 자동 재연결, 다운타임 측정.
5. **백업/PITR**: 임의 시점 복원 테스트 1회 성공.
6. **기능 스모크**: 로그인·채팅·영상 입장·캡쳐 모니터링 정상.

## 영향받는 파일 (구현 시)

- `infra/terraform/db.tf`(신규), `variables.tf`/`outputs.tf`/`terraform.tfvars.example` 갱신.
- `docker-compose.prod.yml`: postgres 제거, (A안) PgBouncer 추가.
- `infra/deploy.sh`: 마이그레이션 스텝 DIRECT_URL화, postgres 의존 단계(`[5/9]` 데이터 서비스) 정리.
- `prisma/schema.prisma`: `directUrl` 추가.
- 호스트 `.env`(서버): `DATABASE_URL`/`DIRECT_URL`. `.env.example` 갱신.
- 신규 ADR: `docs/adr/00X-db-separation.md`.

`deploy.sh`·`.env`·Prisma 마이그레이션은 CONSTITUTION 금지 영역(Review Gate) → 변경 시 승인·검증 동반.

## 비용 메모

HA(standby)는 단일 노드 대비 약 2배. managed는 자가호스팅 대비 운영부담을 비용으로 치환.
정확한 월 비용은 사전검증의 shape 확정 후 산정해 ESCALATION/오너 승인에 첨부.
