# LiveKit 노드 추가 절차

부하 임계 도달 (SFU CPU > 70%, packet drop > 1%) 시 또는 동시 클래스 수 증가 시.

총 소요: ~30분

## 1. Terraform 노드 생성 (~5분)

```bash
cd infra/terraform
# variables.tf default 또는 terraform.tfvars에서 livekit_host_count 상향
echo 'livekit_host_count = 2' >> terraform.tfvars
terraform apply
```

## 2. cloud-init 완료 대기 (~3분)

```bash
NEW_PUBLIC_IP=$(terraform output -json livekit_public_ips | jq -r '.[-1]')
ssh ubuntu@$NEW_PUBLIC_IP 'timeout 180 bash -c "until [ -f /opt/livekit/.cloud-init-done ]; do sleep 5; done && echo done"'
```

## 3. .env 갱신

운영 web host:

```bash
ssh ubuntu@152.70.246.166
cd /opt/campfire/infra/docker
# 기존 단일 LIVEKIT_PRIVATE_IP 대신 LIVEKIT_PRIVATE_IPS (콤마 구분) 사용
# 예: 기존 10.0.1.188, 신규 노드 10.0.1.189
NEW_PRIVATE_IP=$(terraform -chdir=/local/infra/terraform output -json livekit_private_ips | jq -r '.[-1]')
# 아래 값은 실제 IP로 교체
echo 'LIVEKIT_PRIVATE_IPS=10.0.1.188,10.0.1.189' >> .env
# (기존 LIVEKIT_PRIVATE_IP는 남겨둬도 무방 — deploy.sh가 LIVEKIT_PRIVATE_IPS 우선 사용)
```

## 4. 재배포 (~3분)

```bash
# 로컬에서 — deploy worktree 사용 (feedback_worktree_for_deploy 참조)
bash infra/deploy.sh 152.70.246.166
```

deploy.sh가 nginx.conf의 upstream livekit_backend 블록을 LIVEKIT_PRIVATE_IPS 기반 multi-server 라인으로 자동 치환.

## 5. Prometheus targets 갱신

```bash
# 신규 노드 IP (terraform output에서 확인)
NEW_IP=10.0.1.189  # 실제 값으로 교체

# node-exporter-livekit.json 에 entry 추가
ssh ubuntu@152.70.246.166 "cat /opt/campfire/infra/prometheus/targets/node-exporter-livekit.json"
# 편집 후:
scp infra/prometheus/targets/node-exporter-livekit.json ubuntu@152.70.246.166:/opt/campfire/infra/prometheus/targets/
scp infra/prometheus/targets/cadvisor-livekit.json ubuntu@152.70.246.166:/opt/campfire/infra/prometheus/targets/
scp infra/prometheus/targets/livekit-livekit.json ubuntu@152.70.246.166:/opt/campfire/infra/prometheus/targets/

# Prometheus hot-reload (file_sd 30초마다 자동이지만 즉시 반영 원할 때)
ssh ubuntu@152.70.246.166 'docker exec campfire-prometheus kill -HUP 1'
```

targets json 형식 예시 (2-node):

```json
[
  {"targets": ["10.0.1.188:6789"], "labels": {"role": "livekit", "host": "campfire-livekit-1"}},
  {"targets": ["10.0.1.189:6789"], "labels": {"role": "livekit", "host": "campfire-livekit-2"}}
]
```

상세 절차는 `infra/prometheus/targets/README.md` 참조.

## 6. Grafana 확인

- 대시보드 `LiveKit Cluster` (`/grafana/d/livekit-cluster`) 접속
- 새 노드 metric 도착 확인 (1-2분 소요)
- `host` label로 노드별 패널 자동 분리됨 (campfire-livekit-1 / campfire-livekit-2)

## 7. 신규 클래스부터 새 노드로 분산 확인

- 새 클래스 생성 → 라운지 입장
- Grafana `Participants per node` 패널에서 새 노드 카운트 증가 확인
- 기존 룸은 재시작 없이 기존 노드에 유지 (LiveKit Redis가 room→node mapping 관리)

## Rollback (가동 후 문제 발생)

```bash
# terraform으로 신규 노드 destroy
echo 'livekit_host_count = 1' >> infra/terraform/terraform.tfvars
terraform -chdir=infra/terraform apply

# .env에서 LIVEKIT_PRIVATE_IPS 제거 (또는 단일 IP만 남김)
ssh ubuntu@152.70.246.166 "sed -i '/^LIVEKIT_PRIVATE_IPS=/d' /opt/campfire/infra/docker/.env"

# 재배포 — nginx upstream이 단일 노드로 복귀
bash infra/deploy.sh 152.70.246.166
```

## 트리거 기준

| 지표 | 임계값 | 조치 |
|------|--------|------|
| SFU CPU (5분 평균) | > 70% | 노드 추가 검토 |
| Packet drop rate | > 1% | 노드 추가 + 네트워크 점검 |
| 동시 활성 클래스 | > 5개 (클래스당 50~100명) | 선제적 노드 추가 |
| Participants per node | > 300명 | 노드 추가 권장 |
