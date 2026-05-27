# 알림 연동 (Alertmanager → Slack) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development 또는 executing-plans.

**Goal:** alertmanager receiver를 Slack webhook에 연결하고 호스트/디스크/메모리/redis 누락 룰을 추가해 장애를 실시간 감지.

**Architecture:** prometheus 룰 → alertmanager(severity 라우팅) → slack-notifications receiver(`api_url_file` 마운트 시크릿) → `#campfire-alerts`. 관측 컴포넌트라 critical 트래픽 경로 아님.

**Tech Stack:** Prometheus, Alertmanager, Slack Incoming Webhook, docker compose.

근거: `docs/superpowers/specs/2026-05-27-alerting-slack-design.md`

---

### Task 1: webhook 시크릿 파일 + gitignore

**Files:** Create `infra/docker/alertmanager/slack_webhook_url`(미커밋), Modify `.gitignore`

- [ ] **Step 1: .gitignore에 추가**
```
infra/docker/alertmanager/slack_webhook_url
```
- [ ] **Step 2: webhook 파일 생성(로컬)** — URL 1줄(개행 없이). 커밋 안 됨.
- [ ] **Step 3: git status로 미추적 확인** — `git status`에 slack_webhook_url 안 보여야.

### Task 2: alertmanager Slack receiver + 라우팅

**Files:** Modify `infra/docker/alertmanager.yml`

- [ ] **Step 1: receiver 추가** (`receivers:`의 `null` 옆에)
```yaml
  - name: 'slack-notifications'
    slack_configs:
      - api_url_file: /etc/alertmanager/slack_webhook_url
        channel: '#campfire-alerts'
        send_resolved: true
        title: '{{ if eq .Status "firing" }}🔥{{ else }}✅{{ end }} [{{ .Status | toUpper }}] {{ .GroupLabels.alertname }}'
        text: |
          {{ range .Alerts }}*{{ .Annotations.summary }}*
          {{ .Annotations.description }}
          {{ end }}
```
- [ ] **Step 2: route 분기** — 최상위 `receiver: 'null'` → `'slack-notifications'`. critical/warning 하위 route의 `receiver: 'null'` → `'slack-notifications'`. info route는 `'null'` 유지.

### Task 3: compose에 webhook 파일 마운트

**Files:** Modify `infra/docker/docker-compose.prod.yml` (alertmanager 서비스 volumes)

- [ ] **Step 1: 마운트 추가**
```yaml
      - ./alertmanager/slack_webhook_url:/etc/alertmanager/slack_webhook_url:ro
```
(기존 `./alertmanager.yml:/etc/alertmanager/alertmanager.yml:ro` 옆.)
- [ ] **Step 2: compose config 검증** — `docker compose -f docker-compose.prod.yml config --quiet`(더미 env) 에러 없음.

### Task 4: 누락 prometheus 룰 4종

**Files:** Modify `infra/prometheus/rules/campfire.yml`

- [ ] **Step 1: 룰 추가** (적절한 group에)
```yaml
      - alert: HostDown
        expr: up{job="node-exporter"} == 0
        for: 2m
        labels: { severity: critical, component: host }
        annotations:
          summary: "메인 호스트 다운 (node-exporter unreachable)"
          description: "node-exporter {{ $labels.instance }} 2분간 응답 없음 — 호스트/메트릭 에이전트 점검."
      - alert: DiskSpaceLow
        expr: node_filesystem_avail_bytes{mountpoint="/"} / node_filesystem_size_bytes{mountpoint="/"} < 0.15
        for: 5m
        labels: { severity: warning, component: host }
        annotations:
          summary: "루트 디스크 가용 15% 미만"
          description: "{{ $labels.instance }} / 가용 {{ $value | humanizePercentage }} — 로그/백업/이미지 정리 필요."
      - alert: DiskSpaceCritical
        expr: node_filesystem_avail_bytes{mountpoint="/"} / node_filesystem_size_bytes{mountpoint="/"} < 0.07
        for: 5m
        labels: { severity: critical, component: host }
        annotations:
          summary: "루트 디스크 가용 7% 미만(긴급)"
          description: "{{ $labels.instance }} / 가용 {{ $value | humanizePercentage }} — 곧 쓰기 실패 위험."
      - alert: HostMemoryHigh
        expr: node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes < 0.10
        for: 5m
        labels: { severity: warning, component: host }
        annotations:
          summary: "호스트 가용 메모리 10% 미만"
          description: "{{ $labels.instance }} 가용 메모리 {{ $value | humanizePercentage }}."
      - alert: RedisDown
        expr: absent(container_last_seen{name="campfire-redis"}) or (time() - container_last_seen{name="campfire-redis"} > 60)
        for: 2m
        labels: { severity: critical, component: redis }
        annotations:
          summary: "Redis 컨테이너 다운"
          description: "campfire-redis 컨테이너가 2분간 보이지 않음 — 실시간(Socket.io)·녹화 큐 영향."
```
- [ ] **Step 2: 룰 문법 검증** — promtool(컨테이너로): `docker run --rm -v $PWD/infra/prometheus/rules:/rules prom/prometheus:latest promtool check rules /rules/campfire.yml` → `SUCCESS`.

### Task 5: 배포 + 검증

> 관측 컴포넌트 변경(critical 경로 아님). 서버에 webhook 파일 선배치 필요.

- [ ] **Step 1: 서버에 webhook 파일 배치**(미커밋이라 rsync로 안 갈 수 있음) — `scp infra/docker/alertmanager/slack_webhook_url ubuntu@<ip>:/opt/campfire/infra/docker/alertmanager/`.
- [ ] **Step 2: 커밋 + 배포** — alertmanager.yml/compose/rules/.gitignore 커밋(webhook 파일 제외), `bash infra/deploy.sh <ip>`. health 통과.
- [ ] **Step 3: 라우팅 확인** — `docker exec campfire-alertmanager amtool config routes test --config.file=/etc/alertmanager/alertmanager.yml severity=critical` → `slack-notifications`.
- [ ] **Step 4: 테스트 알림 → Slack 수신** — `docker exec campfire-alertmanager amtool alert add --alertmanager.url=http://localhost:9093/alertmanager test_alert severity=warning --annotation=summary="알림 연동 테스트"` → `#campfire-alerts`에 메시지 도착 확인.
- [ ] **Step 5: 신규 룰 로드 확인** — `/prometheus/` rules 페이지 또는 `docker exec campfire-prometheus promtool query instant http://localhost:9090/prometheus 'ALERTS'`(있으면).

---

## Self-Review

**1. Spec coverage:** Slack receiver+route(Task2)·webhook 파일(Task1)·compose 마운트(Task3)·누락 룰 4종(Task4)·배포/검증(Task5) — spec 항목 모두 매핑 ✓. (spec의 RedisDown=cadvisor, critical+warning→1채널, api_url_file 반영.)
**2. Placeholder scan:** webhook URL 값은 시크릿 파일(런타임, 미커밋)이라 plan에 미기재 — 정당. 룰 expr·receiver 모두 완전.
**3. Type consistency:** receiver명 `slack-notifications`, 채널 `#campfire-alerts`, 파일경로 `/etc/alertmanager/slack_webhook_url` 전반 일관.

**주의:** amtool/promtool 경로·서브패스(`--alertmanager.url .../alertmanager`)는 실 컨테이너에서 확인하며 조정. webhook 파일은 gitignored라 서버 직접 배치(Task5 Step1).
