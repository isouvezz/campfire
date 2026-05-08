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

### Sprint 2 — livekit-1 추가 시

`node-exporter-livekit.json`, `cadvisor-livekit.json` 같은 형식.

## 주의

- 이 디렉토리에 운영 IP가 들어간 json 파일은 **commit 금지** (git ignore 처리됨)
- 추가/제거 시 prometheus targets UI에서 `up=1` 확인 필수
