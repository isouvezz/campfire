# ADR-008: DB 분리 — OCI managed PostgreSQL (HA)

- 상태: 채택 (2026-05-27 cutover 완료)
- 관련: spec/plan `docs/superpowers/*/2026-05-26-db-separation*`, ESCALATION #7, ADR-009(앱 티어 스케일업)

## 배경

PostgreSQL이 웹 서버와 동거(2 vCPU 단일 호스트, web·api·admin·redis·모니터링과 컨테이너 공유). 1000 동접 실운영 목표에서 ①2 vCPU 경합 ②단일 장애점 ③web 침해 시 DB 블래스트 반경 ④리소스 격리 부재가 리스크.

## 결정

- **OCI Database with PostgreSQL(managed, HA)** 로 분리. `campfire-db`, instance_count=2(HA), shape `PostgreSQL.VM.Standard.E5.Flex.4.32GB`(4 OCPU/32GB), PostgreSQL 16, private subnet `10.0.2.0/24`(ap-seoul-1), TLS verify-full.
- **PgBouncer(transaction)** 를 앱 호스트에 두고 앱→pgbouncer→managed PG. Prisma 이중 URL(`DATABASE_URL` 풀러 / `DIRECT_URL` 마이그레이션 직결).

## 근거

- DB는 데이터 정합성·백업·복구·페일오버가 critical → 자가호스팅보다 managed가 운영부담·사고 리스크 낮음(LiveKit/Egress의 stateless 자가호스팅과 다른 판단).
- HA: 99.99% SLA, RTO<2분, RPO 0. 단일 AD(ap-seoul-1)라 regional durability 불가 → AD-local + Fault Domain HA(`is_regionally_durable=false` + AD 지정).
- 1000 동접 커넥션 상한 대응으로 PgBouncer 동반(OCI 내장 풀러 없음).

## Cutover

점검 윈도우: managed PG에 `campfire` role+DB 생성 → 앱 중단 → `pg_dump`→restore(행수 213/9447 일치) → `.env`(PG_HOST/DIRECT_URL) → PgBouncer compose 배포. health 전부 통과(drift 없음·적용=41), 브라우저 검증 정상.

## 결과 / 후속

- 앱은 managed PG(HA)+PgBouncer로 동작. 보안 블래스트 반경 축소, 2코어 경합 해소(이후 앱 티어 스케일업 ADR-009로 이어짐).
- 구 `campfire-postgres` 컨테이너는 cutover 후 orphan으로 유지(롤백 윈도우). 안정 확인 후 stop+볼륨 정리.
- managed PG 시간당 과금. terraform state(로컬·gitignored) 유실 주의. 관리자 비번 tfvars.

## 삽질 기록 (재발 방지)

apply 시 OCI 차단 4개: `dbsystem-count` quota(증설 요청), `E4 feature 미활성`(→E5.Flex), `isRegionallyDurable` 단일 AD 미지원(→false+AD), shape `PostgreSQL.` 접두사 필요. 신규 테넌시에서 managed PG 처음 쓸 때 동일 가능.

## 롤백

서버 `.env`의 `DATABASE_URL`을 구 컨테이너(`@postgres:5432`)로 되돌리고 재시작(cutover 이후 managed PG 쓰기는 구 컨테이너에 없음).
