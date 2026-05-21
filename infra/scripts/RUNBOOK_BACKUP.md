# DB Backup & Restore Runbook

PostgreSQL 일일 자동 백업 → OCI Object Storage. 30일 보관 후 자동 DELETE.

## 자동 실행

운영 호스트 root cron에 등록:

```cron
0 18 * * * /opt/campfire/infra/scripts/backup-to-oci.sh >> /var/log/campfire-backup.log 2>&1 # campfire-backup
```

매일 UTC 18:00 (KST 03:00) 실행. `cleanup-old-logs.sh` (KST 03:30) 직전.

## 저장 위치

```
s3://campfire-uploads/campfire/db/YYYY/MM/DD/db-backup-YYYYMMDDTHHMMSSZ.sql.gz
```

- 압축: gzip
- 형식: `pg_dump` plain SQL
- 보관: 30일 (`oci_objectstorage_object_lifecycle_policy` `postgres-backups-30day-retention`, `infra/terraform/main.tf`)

## 백업 목록 조회

```bash
ssh ubuntu@152.70.246.166 'set -a; source /opt/campfire/infra/docker/.env; set +a; \
  AWS_ACCESS_KEY_ID="$OCI_STORAGE_ACCESS_KEY" \
  AWS_SECRET_ACCESS_KEY="$OCI_STORAGE_SECRET_KEY" \
  aws s3 ls "s3://${OCI_STORAGE_BUCKET}/campfire/db/" --recursive \
    --endpoint-url "https://${OCI_STORAGE_NAMESPACE}.compat.objectstorage.${OCI_STORAGE_REGION}.oraclecloud.com" \
    --region "$OCI_STORAGE_REGION"'
```

## 수동 백업

```bash
ssh ubuntu@152.70.246.166 'sudo /opt/campfire/infra/scripts/backup-to-oci.sh'
```

## 복구 (Disaster Recovery)

> **위험**: 복구 시 기존 DB 데이터가 대체됨. 운영 중에는 절대 금지. 점검 시간 또는 신규 인스턴스에서만.

### 1. 백업 다운로드

```bash
ssh ubuntu@152.70.246.166 'set -a; source /opt/campfire/infra/docker/.env; set +a; \
  AWS_ACCESS_KEY_ID="$OCI_STORAGE_ACCESS_KEY" \
  AWS_SECRET_ACCESS_KEY="$OCI_STORAGE_SECRET_KEY" \
  aws s3 cp "s3://${OCI_STORAGE_BUCKET}/campfire/db/2026/05/21/db-backup-20260521T180001Z.sql.gz" /tmp/restore.sql.gz \
    --endpoint-url "https://${OCI_STORAGE_NAMESPACE}.compat.objectstorage.${OCI_STORAGE_REGION}.oraclecloud.com" \
    --region "$OCI_STORAGE_REGION"'
```

### 2. 복구 (운영 중지 후)

```bash
ssh ubuntu@152.70.246.166 <<'EOF'
cd /opt/campfire/infra/docker
# 의존 서비스 중지 (web/api/admin) — postgres만 유지
docker compose -f docker-compose.prod.yml stop web api admin
# DROP + restore
gunzip -c /tmp/restore.sql.gz | docker exec -i campfire-postgres psql -U campfire -d campfire
# 서비스 재시작
docker compose -f docker-compose.prod.yml start web api admin
EOF
```

`pg_dump`는 `--clean --if-exists` 옵션을 안 썼으므로 (현재 backup-to-oci.sh 기본) **빈 DB에만 복구** 권장. 부분 복구 시 schema/table 단위로 grep + 분리 필요.

## 검증 절차

복구 후 sanity check:

```bash
ssh ubuntu@152.70.246.166 'docker exec campfire-postgres psql -U campfire -d campfire -c "\
  SELECT (SELECT COUNT(*) FROM users) AS users, \
         (SELECT COUNT(*) FROM messages) AS messages, \
         (SELECT COUNT(*) FROM channels) AS channels;"'
```

## 모니터링

- 로그: `/var/log/campfire-backup.log`
- 실패 시 stderr가 root mail로 (cron default). 별도 알림 미구현 — 도입 시 webhook 추가.
- 누적 size 확인: `aws s3 ls s3://campfire-uploads/campfire/db/ --recursive --summarize | tail -3`

## 인프라 보강 항목 (별도)

- Block Volume snapshot은 OCI Bronze policy 자동 (`oci_core_volume_backup_policy_assignment.boot_volume`, terraform main.tf). daily 7일 + weekly 4주 + monthly 1년 보관.
- 따라서 disaster recovery 옵션 2개: (a) DB-only 빠른 복구 = OCI bucket sql.gz, (b) 인스턴스 전체 = Block Volume snapshot.
