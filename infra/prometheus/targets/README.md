# Prometheus File Service Discovery Targets

이 디렉토리는 멀티호스트 prometheus targets json — file_sd_configs로 자동 reload.

## 사용 방법 (운영자)

`terraform apply -var="egress_worker_count=1"` 후 출력되는 private IP를
아래 형식 json으로 운영서버에 작성. prometheus 컨테이너 재시작 불필요
(file_sd refresh_interval 30초).

### 예시 — egress-1 호스트 추가

운영서버에서:

```bash
EGRESS_PRIVATE_IP=$(terraform output -json egress_private_ips | jq -r '.[0]')
ssh ubuntu@152.70.246.166 "cat > /opt/campfire/infra/prometheus/targets/node-exporter-egress.json" <<EOF
[
  {
    "targets": ["${EGRESS_PRIVATE_IP}:9100"],
    "labels": {
      "role": "egress",
      "host": "campfire-egress-1"
    }
  }
]
EOF
ssh ubuntu@152.70.246.166 "cat > /opt/campfire/infra/prometheus/targets/cadvisor-egress.json" <<EOF
[
  {
    "targets": ["${EGRESS_PRIVATE_IP}:8080"],
    "labels": {
      "role": "egress",
      "host": "campfire-egress-1"
    }
  }
]
EOF
```

이후 30초 내 prometheus가 자동 reload. UI에서 targets 확인:
`https://campfire.lionverse.io/prometheus/targets`

### Sprint 2 / Multi-node — livekit 노드 추가 시

`node-exporter-livekit.json`, `cadvisor-livekit.json`, `livekit-livekit.json` 파일을 아래 형식으로 작성.
노드가 N대면 배열에 N개 entry. `host` label은 Grafana 대시보드에서 노드별 패널 분리에 사용.

```bash
# terraform output으로 IP 확인
LIVEKIT_IPS=$(terraform -chdir=infra/terraform output -json livekit_private_ips)
LK1=$(echo "$LIVEKIT_IPS" | jq -r '.[0]')
LK2=$(echo "$LIVEKIT_IPS" | jq -r '.[1] // empty')  # 단일 노드면 empty

# node-exporter (9100)
ssh ubuntu@152.70.246.166 "cat > /opt/campfire/infra/prometheus/targets/node-exporter-livekit.json" <<EOF
[
  {"targets": ["${LK1}:9100"], "labels": {"role": "livekit", "host": "campfire-livekit-1"}}
  $([ -n "$LK2" ] && echo , '{"targets": ["'${LK2}':9100"], "labels": {"role": "livekit", "host": "campfire-livekit-2"}}')
]
EOF

# cadvisor (8080)
ssh ubuntu@152.70.246.166 "cat > /opt/campfire/infra/prometheus/targets/cadvisor-livekit.json" <<EOF
[
  {"targets": ["${LK1}:8080"], "labels": {"role": "livekit", "host": "campfire-livekit-1"}}
  $([ -n "$LK2" ] && echo , '{"targets": ["'${LK2}':8080"], "labels": {"role": "livekit", "host": "campfire-livekit-2"}}')
]
EOF

# livekit metrics (6789) — livekit prometheus_port
ssh ubuntu@152.70.246.166 "cat > /opt/campfire/infra/prometheus/targets/livekit-livekit.json" <<EOF
[
  {"targets": ["${LK1}:6789"], "labels": {"role": "livekit", "host": "campfire-livekit-1"}}
  $([ -n "$LK2" ] && echo , '{"targets": ["'${LK2}':6789"], "labels": {"role": "livekit", "host": "campfire-livekit-2"}}')
]
EOF
```

json 예시 (2-node):
```json
[
  {"targets": ["10.0.1.188:6789"], "labels": {"role": "livekit", "host": "campfire-livekit-1"}},
  {"targets": ["10.0.1.189:6789"], "labels": {"role": "livekit", "host": "campfire-livekit-2"}}
]
```

이후 30초 내 prometheus가 자동 reload. Grafana `LiveKit Cluster` 대시보드(`infra/grafana/dashboards/livekit-cluster.json`)에서 노드별 패널 확인.

## 주의

- 이 디렉토리에 운영 IP가 들어간 json 파일은 **commit 금지** (git ignore 처리됨)
- 추가/제거 시 prometheus targets UI에서 `up=1` 확인 필수
