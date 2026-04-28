# RUNBOOK: 배포 롤백

> 운영 중 배포 사고가 발생했을 때 즉시 사용. 5분 이내 복구가 목표.

## 자동 롤백 (deploy.sh 통합)

`./infra/deploy.sh <SERVER_IP>`은 배포 후 `health-check.sh`를 자동 실행하고, 실패 시 `rollback.sh`를 자동 호출합니다. 정상 시나리오에서는 운영자가 별도 조치할 필요 없음.

## 수동 롤백 (운영 중 사고 인지 시)

운영 중 사용자 신고·모니터링으로 사고를 인지했지만 deploy.sh가 자동 롤백 못한 상황:

```bash
ssh ubuntu@<SERVER_IP> "bash /opt/campfire/infra/scripts/rollback.sh"
```

이 스크립트가 하는 일:

1. `<project>-{web,api,admin}:rollback` 이미지가 있는지 확인 — 없으면 즉시 실패
2. 현재 `:latest`를 `:rollback-failed`로 보존(사고 분석용)
3. `:rollback`을 `:latest`로 복원
4. `docker compose up -d --force-recreate web api admin`
5. `health-check.sh` 통과 확인

## 시나리오별 대응

### 1. 코드 회귀 (DB 변경 없음)

→ `rollback.sh`만 실행. 가장 일반적인 케이스. **5분 내 복구**.

### 2. DB 마이그레이션 실패 / 데이터 손상

→ DB를 직전 스냅샷으로 복원해야 함:

```bash
ssh ubuntu@<SERVER_IP>
cd /opt/campfire
ls -lt backups/pre-deploy/db-*.sql.gz | head -5  # 사용할 스냅샷 결정

# 1. web/api/admin 정지 (DB 접근 차단)
docker compose -f infra/docker/docker-compose.prod.yml stop web api admin

# 2. 기존 DB drop & recreate
docker compose -f infra/docker/docker-compose.prod.yml exec -T postgres \
  psql -U campfire -c "DROP DATABASE campfire WITH (FORCE);"
docker compose -f infra/docker/docker-compose.prod.yml exec -T postgres \
  psql -U campfire -c "CREATE DATABASE campfire OWNER campfire;"

# 3. 스냅샷 복원
gunzip -c backups/pre-deploy/db-YYYYMMDD-HHMMSS.sql.gz | \
  docker compose -f infra/docker/docker-compose.prod.yml exec -T postgres \
    psql -U campfire campfire

# 4. 코드 롤백 + 컨테이너 재시작
bash infra/scripts/rollback.sh
```

⚠ **데이터 손실 주의**: 마지막 스냅샷 이후의 메시지·출석·녹화 기록은 사라집니다. 사용자에게 사전 공지 필요.

### 3. 인프라 설정 회귀 (nginx/livekit/compose 등)

→ `rollback.sh`로 부족함. git 레벨 롤백:

```bash
ssh ubuntu@<SERVER_IP>
cd /opt/campfire
git log --oneline -10                     # 직전 커밋 확인
git checkout <PREV_COMMIT> -- infra/      # infra/만 되돌리기
docker compose -f infra/docker/docker-compose.prod.yml up -d --force-recreate
bash infra/scripts/health-check.sh
```

또는 로컬에서 git revert 후 `deploy.sh` 재실행.

## 사후 분석

롤백 후 반드시:

1. `:rollback-failed` 태그 이미지를 보존한 상태에서 사고 원인 조사
2. ESCALATION.md에 사고 항목 추가 (날짜·증상·원인·재발 방지)
3. 재발 방지 PR 머지 후에만 다시 배포

## 한계

- **build 캐시 손실**: `docker compose build --no-cache`가 사용되어 신규 빌드는 5~10분 소요. 빠른 복구가 중요하면 `:rollback` 이미지 보존 전략(현재 구현)이 핵심.
- **3개 이상 배포 누적 시**: `:rollback`은 직전 1버전만 보존. 더 거슬러 가야 하면 git history + 재빌드.
- **OCI Object Storage**: 첨부 파일·녹화는 OCI에 저장되며 본 롤백 범위 밖. 별도 OCI 콘솔 작업 필요.

## 검증

운영 외 시간(새벽)에 1회 리허설 권장:

```bash
# 1. 의도적 실패 코드 추가 (예: web의 /api/health에 throw new Error)
# 2. deploy.sh 실행
# 3. health 실패 → 자동 롤백 동작 확인
# 4. 사이트 정상 동작 확인 후 fix 커밋 → 재배포
```
