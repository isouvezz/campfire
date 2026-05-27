# 알림 연동 — Alertmanager → Slack + 누락 룰 보강

> 작성일: 2026-05-27 · 상태: 설계 승인 대기
> 배경: 인프라 재검토에서 "alertmanager는 떠 있으나 receiver=null(미발송) → 1000 런칭 시 장애 무감지" 식별.

## 배경 / 현황

- **이미 구축됨**: `infra/docker/alertmanager.yml`에 severity(critical/warning/info) 라우팅 + Slack/SMTP **예시 receiver(주석)**. `infra/prometheus/rules/campfire.yml`에 알림 룰 다수(ApiDown·SocketConnectionsCollapse·ChatErrorRateHigh·ChatMessageLatencyHigh·LiveKitDown·LiveKitHostDown·EgressHostDown 등).
- **연결만 안 됨**: 모든 route가 `null` receiver → **알림 발송 0**. `/alertmanager/` UI에선 보이나 채널로 안 감.
- **기존 Slack 연동 없음**(CLAUDE.md "ESCALATION→Slack"은 미구현) → 새 webhook 필요.
- **메트릭은 수집 중**: node-exporter(호스트 CPU/load/mem/disk), cadvisor(컨테이너) → 호스트/디스크/redis 룰 추가 가능. redis는 전용 exporter 없음.

## 목표 / 비목표

**목표**: alertmanager를 Slack에 연결하고, SPOF 리스크(호스트·디스크·redis)를 덮는 누락 룰을 추가해 **장애를 실시간 감지**.

**결정사항(브레인스토밍 확정)**:
1. 채널 = **Slack Incoming Webhook**.
2. 라우팅 = **critical + warning → Slack 1채널(`#campfire-alerts`)**, info → null(소음 방지).
3. 룰 = 기존 연결 + **HostDown·DiskSpaceLow·HostMemoryHigh·RedisDown 추가**.
4. 비밀 = alertmanager `api_url_file`(마운트 시크릿 파일, 미커밋).

**비목표(YAGNI)**: PagerDuty/온콜 에스컬레이션, SMTP, 채널 세분화(critical/warning 분리), redis_exporter 도입 — 별도.

## 컴포넌트 / 변경

### 1. Slack receiver (infra/docker/alertmanager.yml)
- `receivers`에 추가:
  ```yaml
  - name: 'slack-notifications'
    slack_configs:
      - api_url_file: /etc/alertmanager/slack_webhook_url   # 비밀은 파일에서 읽음(config에 미포함)
        channel: '#campfire-alerts'
        send_resolved: true
        title: '{{ if eq .Status "firing" }}🔥{{ else }}✅{{ end }} [{{ .Status | toUpper }}] {{ .GroupLabels.alertname }}'
        text: |
          {{ range .Alerts }}*{{ .Annotations.summary }}*
          {{ .Annotations.description }}
          {{ end }}
  ```
- `route`: critical·warning route의 `receiver: 'null'` → `'slack-notifications'`. info는 null 유지. 최상위 default receiver도 `slack-notifications`로(미분류 알림 누락 방지)하되 info는 별도 route로 null.

### 2. webhook 시크릿 파일
- `infra/docker/alertmanager/slack_webhook_url` — Slack Incoming Webhook URL 1줄. **미커밋**(.gitignore: `infra/docker/alertmanager/slack_webhook_url`). 서버 `/opt/campfire/infra/docker/alertmanager/`에 배치(CA cert `dbsystem.pub`와 동일 운영 패턴).
- compose alertmanager 서비스에 `:ro` 마운트: `./alertmanager/slack_webhook_url:/etc/alertmanager/slack_webhook_url:ro`.

### 3. 누락 룰 (infra/prometheus/rules/campfire.yml)
- **HostDown**: `up{job="node-exporter"} == 0` for 2m → severity critical. (메인 호스트 down. 분리 호스트는 file_sd target.)
- **DiskSpaceLow**: 루트(`/`) 가용률 — `node_filesystem_avail_bytes{mountpoint="/"} / node_filesystem_size_bytes{mountpoint="/"} < 0.15` for 5m → warning; `< 0.07` → critical(별도 alert).
- **HostMemoryHigh**: `node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes < 0.10` for 5m → warning.
- **RedisDown**: redis 메트릭 엔드포인트 없음 → **cadvisor로 컨테이너 부재 감지**: `absent(container_last_seen{name="campfire-redis"})` 또는 `time() - container_last_seen{name="campfire-redis"} > 60` for 2m → critical. (redis_exporter 미도입.)
- 각 룰에 `summary`/`description` annotation(Slack 메시지에 표시).

### 4. 배포 / reload
- alertmanager 설정 변경 → 배포 시 컨테이너 재생성(`up -d`). prometheus 룰 변경 → prometheus reload(설정 마운트라 재생성 또는 `/-/reload`).
- webhook 파일은 deploy.sh `[2/9]` 소스 rsync로 서버에 전달되지만 **gitignored이므로 로컬 작업트리에 있어야 전달됨** → 운영자가 서버에 직접 배치(권장) 또는 로컬 배치 후 배포.

## 데이터 흐름

prometheus가 룰 평가 → 조건 충족 시 alertmanager로 알림 push → alertmanager가 severity로 그룹핑/라우팅 → critical·warning은 slack-notifications receiver → `api_url_file`의 webhook으로 Slack POST → `#campfire-alerts`. resolved 시에도 ✅ 발송(send_resolved).

## 에러 처리

| 상황 | 대응 |
|------|------|
| webhook 파일 없음 | alertmanager 시작/reload 실패 → 배포 health 단계 전 감지. 운영자가 파일 배치. |
| webhook URL 무효 | alertmanager 로그에 발송 실패. amtool 테스트로 사전 확인. |
| 알림 폭주(그룹핑) | 기존 `group_by`/`repeat_interval: 4h`로 억제. |
| redis 정상인데 RedisDown 오탐 | cadvisor container_last_seen 임계 2m로 일시 누락 흡수. |

## 검증 (DoD)

1. `promtool check rules infra/prometheus/rules/campfire.yml` 통과(신규 룰 문법).
2. `amtool`(또는 일시 테스트 룰)로 더미 알림 발사 → **`#campfire-alerts`에 Slack 메시지 도착** 확인.
3. 기존 critical 룰(예: ApiDown) 라우팅이 slack-notifications로 가는지 `amtool config routes test` 확인.
4. 신규 룰 prometheus에 로드됨(`/prometheus/` rules 페이지 또는 `up` 쿼리)·alertmanager 정상.
5. resolved 알림(✅) 동작 확인.

## 리스크 / 롤백

- alertmanager.yml·prometheus 룰은 운영 관측 컴포넌트(critical 트래픽 경로 아님) → 잘못돼도 사용자 영향 없음(알림만 영향). health-check.sh에서 alertmanager는 optional.
- 롤백: receiver를 다시 null로 되돌리거나 룰 revert.

## 영향 파일

- `infra/docker/alertmanager.yml`: receiver + route.
- `infra/docker/docker-compose.prod.yml`: alertmanager webhook 파일 마운트.
- `infra/prometheus/rules/campfire.yml`: 신규 룰 4종.
- `.gitignore`: `infra/docker/alertmanager/slack_webhook_url`.
- (서버) webhook 파일 배치.

## 사전 필요 (owner)

Slack **Incoming Webhook URL** 1개 발급(워크스페이스 앱 → Incoming Webhooks → `#campfire-alerts` 대상). 이후 구현(설정·룰·배포·검증)은 AI 진행 가능.
