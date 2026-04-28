# RUNBOOK: 백업 자동화 (OCI Object Storage)

> 운영 DB를 매일 OCI Object Storage(S3 호환)에 자동 업로드.
> 사고 시 RUNBOOK_ROLLBACK §"DB 마이그레이션 실패"와 묶어서 사용.

## 1. OCI 자격증명 프로비저닝 (한 번만)

운영자가 OCI 콘솔에서 직접 수행:

### 1.1 Object Storage 버킷 생성

- OCI 콘솔 → Object Storage & Archive Storage → Buckets → Create Bucket
- 이름: `campfire-backups` (또는 기존 `campfire-uploads`와 별도 권장)
- Region: `ap-chuncheon-1` (또는 운영 인스턴스와 동일 region)
- Storage Tier: Standard
- 보관 정책: 30일 이후 Archive Storage로 자동 이동 (비용 절감) — Lifecycle Rule로 설정

### 1.2 Customer Secret Key 발급 (S3 호환 API용)

- Identity → Users → 본인 계정 클릭 → Customer Secret Keys → Generate Secret Key
- 표시되는 **Access Key**와 **Secret Key**를 안전하게 보관 (Secret Key는 다시 못 봄)

### 1.3 Namespace 확인

- OCI 콘솔 우상단 프로필 → Tenancy: <name> → Object Storage Namespace 확인

### 1.4 .env.production 갱신 (운영 서버)

```bash
ssh ubuntu@<SERVER_IP>
cd /opt/campfire/infra/docker
sudo nano .env.production
```

다음 변수 추가/갱신:

```env
OCI_STORAGE_NAMESPACE=<위에서 확인한 namespace>
OCI_STORAGE_BUCKET=campfire-backups
OCI_STORAGE_REGION=ap-chuncheon-1
OCI_STORAGE_ACCESS_KEY=<Customer Secret Key의 Access Key>
OCI_STORAGE_SECRET_KEY=<Customer Secret Key의 Secret Key>
```

> ⚠ docker-compose의 egress 서비스도 동일 변수를 사용함. 기존 OCI_STORAGE_* 값이 있으면 백업 버킷 변경만 신경쓰면 됨.

## 2. 첫 실행 (수동 검증)

```bash
ssh ubuntu@<SERVER_IP>
sudo bash /opt/campfire/infra/scripts/backup-to-oci.sh
```

성공 시 출력:

```
[backup-to-oci] pg_dump → /opt/campfire/backups/oci-staging/db-backup-...sql.gz
  ✓ 생성 완료 (XX MB)
[backup-to-oci] 업로드 → s3://campfire-backups/campfire/db/YYYY/MM/DD/db-backup-....sql.gz
  ✓ 업로드 완료
[backup-to-oci] 완료
```

OCI 콘솔에서 객체 존재 확인.

## 3. cron 등록 (매일 03:00 KST = 18:00 UTC)

```bash
ssh ubuntu@<SERVER_IP>
sudo crontab -e
```

추가:

```
# Campfire daily DB backup → OCI
0 18 * * * /opt/campfire/infra/scripts/backup-to-oci.sh >> /var/log/campfire-backup.log 2>&1
```

검증:

```bash
sudo crontab -l | grep campfire-backup
sudo tail -f /var/log/campfire-backup.log  # 다음 실행 결과 확인
```

## 4. 복구 절차

### 4.1 OCI에서 백업 다운로드

```bash
ssh ubuntu@<SERVER_IP>
cd /opt/campfire/infra/docker
set -a; . .env.production; set +a

# 사용 가능한 백업 목록 (최근)
docker run --rm \
  -e AWS_ACCESS_KEY_ID="$OCI_STORAGE_ACCESS_KEY" \
  -e AWS_SECRET_ACCESS_KEY="$OCI_STORAGE_SECRET_KEY" \
  amazon/aws-cli:latest \
  s3 ls "s3://${OCI_STORAGE_BUCKET}/campfire/db/" --recursive \
  --endpoint-url "https://${OCI_STORAGE_NAMESPACE}.compat.objectstorage.${OCI_STORAGE_REGION}.oraclecloud.com" \
  | tail -10

# 특정 백업 다운로드
# OCI Object Storage 호환을 위해 AWS_REQUEST_CHECKSUM_CALCULATION 환경변수 필수.
RESTORE_KEY="campfire/db/YYYY/MM/DD/db-backup-...sql.gz"
docker run --rm \
  -e AWS_ACCESS_KEY_ID="$OCI_STORAGE_ACCESS_KEY" \
  -e AWS_SECRET_ACCESS_KEY="$OCI_STORAGE_SECRET_KEY" \
  -e AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED \
  -e AWS_RESPONSE_CHECKSUM_VALIDATION=WHEN_REQUIRED \
  -v /tmp:/out \
  amazon/aws-cli:latest \
  s3 cp "s3://${OCI_STORAGE_BUCKET}/${RESTORE_KEY}" /out/restore.sql.gz \
  --endpoint-url "https://${OCI_STORAGE_NAMESPACE}.compat.objectstorage.${OCI_STORAGE_REGION}.oraclecloud.com"
```

### 4.2 DB 복원

RUNBOOK_ROLLBACK §2 "DB 마이그레이션 실패" 절차와 동일 — `restore.sql.gz`를 사용.

```bash
docker compose -f docker-compose.prod.yml stop web api admin
docker compose -f docker-compose.prod.yml exec -T postgres psql -U campfire -c "DROP DATABASE campfire WITH (FORCE);"
docker compose -f docker-compose.prod.yml exec -T postgres psql -U campfire -c "CREATE DATABASE campfire OWNER campfire;"
gunzip -c /tmp/restore.sql.gz | docker compose -f docker-compose.prod.yml exec -T postgres psql -U campfire campfire
docker compose -f docker-compose.prod.yml up -d web api admin
bash /opt/campfire/infra/scripts/health-check.sh
```

## 5. 복구 훈련 (월 1회 권장)

운영 외 시간에 실시:

1. 최근 백업 1개 다운로드
2. 별도 컨테이너 `postgres:16-alpine`에 복원 (`docker run -d --name pg-restore-test ...`)
3. 핵심 테이블 SELECT COUNT 확인 (`User`, `Class`, `Message`)
4. 실패 시 ESCALATION.md에 기록

## 6. 보관 정책

- **OCI**: Lifecycle Rule로 30일 후 Archive Storage 이동, 1년 후 삭제 (운영자 정책 결정 필요)
- **호스트 임시 파일**: `LOCAL_KEEP=3` (스크립트 기본). 호스트 디스크 80% 사용 중이라 더 늘리면 안 됨
- **pre-deploy 스냅샷**: 별도 — `infra/scripts/pre-deploy.sh`가 관리 (`KEEP_SNAPSHOTS=10`)

## 7. 알림 연계

AlertManager에 백업 실패 알림 추가 권장 (cron이 stderr를 로그로 남기니, 로그 파일 모니터링은 추후):

```yaml
# infra/prometheus/rules/campfire.yml에 추후 추가
- alert: BackupAgeStale
  expr: time() - campfire_backup_last_success_timestamp > 86400 * 1.5  # 36h 초과
  annotations:
    summary: "마지막 백업 36시간 초과 — cron 실패 추정"
```

이를 위해선 백업 스크립트가 Prometheus에 메트릭을 push해야 함 (pushgateway). Slack/이메일 정책 결정 후 함께 진행.
