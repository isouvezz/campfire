# Log Retention Cron Setup

`audit_logs` / `client_logs` 90일 retention.

## 등록

운영 호스트(`ubuntu@152.70.246.166`)에서:

```bash
crontab -e
```

다음 줄 추가:

```cron
# audit_logs / client_logs 90일 retention — 매일 새벽 3시 30분 (DB 백업 03:00 종료 후)
30 3 * * * /opt/campfire/infra/scripts/cleanup-old-logs.sh >> /var/log/campfire-cleanup.log 2>&1
```

## 검증

수동 1회 실행:
```bash
ssh ubuntu@152.70.246.166 'sudo /opt/campfire/infra/scripts/cleanup-old-logs.sh'
```

기대 출력:
```
[cleanup-old-logs] 시작 (retention=90일, batch=10000)
[cleanup-old-logs] audit_logs: <N> rows deleted
[cleanup-old-logs] client_logs: <N> rows deleted
[cleanup-old-logs] 완료
```

## 옵션 환경 변수

- `RETAIN_DAYS` (기본 90)
- `BATCH_SIZE` (기본 10000) — 한 번 DELETE row 수, lock 시간 통제
- `MAX_BATCHES` (기본 1000) — 안전장치, 1천만 row까지 cover

## 모니터링

`/var/log/campfire-cleanup.log` logrotate 권장:

```bash
sudo tee /etc/logrotate.d/campfire-cleanup <<'EOF'
/var/log/campfire-cleanup.log {
    weekly
    rotate 4
    compress
    missingok
    notifempty
}
EOF
```

## 향후

row 수가 천만 단위로 증가하면 `pg_partman` 파티셔닝 검토. 현재 DELETE batch 방식은 1000만 row까지 안전.
