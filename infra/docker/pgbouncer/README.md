# PgBouncer (DB 분리 cutover)

`docker-compose.prod.yml`의 `pgbouncer` 서비스가 이 디렉터리의 CA 인증서를 마운트한다.
설계: `docs/superpowers/specs/2026-05-26-db-separation-design.md`.

## cutover 전 준비

1. **`dbsystem.pub`** (managed PG CA 인증서)를 이 디렉터리에 배치:
   - OCI 콘솔 → Database with PostgreSQL → 해당 DB 시스템 → 접속 상세 → CA 인증서 다운로드.
   - 경로: `infra/docker/pgbouncer/dbsystem.pub` (서버 `/opt/campfire/infra/docker/pgbouncer/dbsystem.pub`).
   - **커밋 금지** — `.gitignore`에 등록됨. 배포 시 서버에 직접 배치(또는 deploy.sh의 소스 전송으로 올라가되 git 미추적).

2. 서버 `.env`에 다음 설정 (plan Phase 3):
   - `PG_HOST` = managed PG private endpoint FQDN
   - `DATABASE_URL` = `postgresql://<user>:<pw>@pgbouncer:5432/<db>?schema=public&pgbouncer=true` (앱→풀러; compose가 주입하므로 .env엔 DB_USER/DB_PASSWORD/DB_NAME만 있어도 됨)
   - `DIRECT_URL` = `postgresql://<user>:<pw>@<endpoint_fqdn>:5432/<db>?sslmode=verify-full&sslrootcert=/opt/campfire/infra/docker/pgbouncer/dbsystem.pub` (마이그레이션 직결)

## 동작

- 앱(web/api/admin) → `pgbouncer:5432`(컨테이너 내부) → transaction 풀링 → managed PG `:5432`(TLS verify-full).
- 마이그레이션(`deploy.sh [6/9]`)은 풀러를 **우회**하고 `DIRECT_URL`로 managed PG 직결(DDL 충돌 방지).

## ⚠️ cutover 시 최종 확인

- edoburu/pgbouncer 이미지의 env 변수명(특히 `SERVER_TLS_SSLMODE`/`SERVER_TLS_CA_FILE`)을 사용 이미지 버전 README로 확인. 다르면 compose env 조정.
- `pg_isready` healthcheck가 풀러 listen 포트(컨테이너 5432)에 맞는지 확인.
