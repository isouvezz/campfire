# LiveKit Multi-node 사전 준비 — Implementation Plan

> 작성일: 2026-05-13 / 자율 에이전트 (재헌 검토 대기)
> 트리거: PROJECT_CONTEXT §2.2 갱신 (피크 500-1000명 / 10클래스 동시) 반영. 실 운영 부담 발생 시 즉시 multi-node 가동 위해 인프라/설정/문서 사전 정리.

## 1. 목표

- **Terraform · nginx · livekit.yaml · Prometheus · deploy.sh**를 multi-node 친화로 정리
- 노드 추가 절차를 **단일 명령 + 문서**로 단순화
- 운영 사고 시 **30분 내 노드 가동** 가능
- 단일 노드 그대로 가동 (자원 추가는 사용자 결정 후)

## 2. 현재 상태

### Terraform
- `infra/terraform/livekit_hosts.tf`: `count = var.livekit_host_count` 패턴 이미 적용 — count 변경만으로 N대 instance 생성. 현재 `livekit_host_count = 1`.
- `cloud-init-livekit.yml`: 단일 호스트 가정으로 작성. multi-node Redis 설정 미반영.

### nginx
- `infra/nginx/nginx.conf`: `proxy_pass http://__LIVEKIT_PRIVATE_IP__:7880/;` — placeholder 단일 IP만. multi-node upstream 블록 없음.
- `deploy.sh:130-138`: sed로 placeholder 치환.

### Prometheus
- `infra/prometheus/targets/livekit-livekit.json`: 단일 노드 (`10.0.1.188:8080`, `10.0.1.188:6789`)
- targets/*.json 파일 패턴 — 노드 추가 시 단순히 file에 entry 추가하면 됨.

### deploy.sh
- 단일 LIVEKIT_PRIVATE_IP .env 변수 전제.

## 3. 작업 항목

### T1. Terraform — 변수·output 정비
- `infra/terraform/variables.tf`: `livekit_host_count` 그대로. 단 description에 "현재 1, multi-node 시 2-3으로 상향" 명시
- `infra/terraform/outputs.tf`: `livekit_private_ips` (list) output 추가 — N대 IP 모두 노출
- `infra/terraform/cloud-init-livekit.yml`: Redis 공유 multi-node 설정 추가 (livekit.yaml에 `redis.address`, `node_id` 동적 주입). count.index 활용해 node_id 자동 부여.

### T2. nginx — upstream 블록
- `infra/nginx/nginx.conf`:
  - 기존 `proxy_pass http://__LIVEKIT_PRIVATE_IP__:7880/;` → upstream 블록으로 변경
  ```nginx
  upstream livekit {
      # __LIVEKIT_UPSTREAM__ placeholder — deploy.sh가 .env의 LIVEKIT_PRIVATE_IPS (콤마 구분) 모두 server 라인으로 치환.
      server __LIVEKIT_PRIVATE_IP__:7880;
  }
  location /livekit/ {
      proxy_pass http://livekit/;
      # ...
  }
  ```
- LiveKit signaling은 WebSocket → nginx upstream에서 ip_hash 또는 least_conn 사용
  - **room이 노드에 sticky 되니 client는 같은 노드로 routing 필요**. LiveKit redis가 room→node mapping을 알아 서버 측에서 redirect 처리. nginx는 단순 round-robin 또는 least_conn으로 충분 (LiveKit 자체가 client redirect 처리).

### T3. deploy.sh — multi-node IP 치환
- `.env`의 `LIVEKIT_PRIVATE_IPS` (콤마 구분 list) 또는 `LIVEKIT_PRIVATE_IP_1`, `LIVEKIT_PRIVATE_IP_2` 패턴
- deploy.sh가 nginx.conf의 `__LIVEKIT_UPSTREAM__` placeholder를 `server 10.0.1.188:7880; server 10.0.1.X:7880;` 형태로 sed 치환
- 단일 노드 시 list에 IP 1개만 있어도 OK — 기존 .env LIVEKIT_PRIVATE_IP를 그대로 단일 entry로 인식하는 backward-compat 처리

### T4. livekit.yaml — multi-node config
- cloud-init이 livekit.yaml render 시 다음 항목 추가:
  ```yaml
  rtc:
    node_id: campfire-livekit-${count.index + 1}  # 노드 고유 ID
  redis:
    address: 10.0.1.X:6379  # 같은 region web host의 Redis 공유
    use_tls: false
    db: 1  # campfire main app과 db 분리 (충돌 회피)
  ```
- 다만 운영 Redis 공유 시 보안: Redis는 내부망 only(이미 internal). password 설정 검토. 새 Redis instance 추가도 옵션.
- 단일 노드면 redis 설정은 optional (livekit이 redis 없어도 단일 노드 동작 가능)

### T5. Prometheus targets — N개 노드 추적
- `infra/prometheus/targets/livekit-livekit.json` 패턴: 배열 entry 추가만으로 N개 추적
- cloud-init이 노드 생성 후 targets file 자동 갱신 (또는 Terraform output → manual update)
- Grafana 대시보드에 `node_id` 또는 `instance` label 분리한 panel 추가:
  - SFU CPU per node
  - participants per node
  - egress bps per node

### T6. Runbook 문서
- `docs/runbook/livekit-add-node.md` (신규):
  1. Terraform `livekit_host_count` 상향 + `terraform apply`
  2. 새 노드 cloud-init 완료 대기 (마커 파일)
  3. `.env`의 `LIVEKIT_PRIVATE_IPS`에 새 IP 추가
  4. `bash infra/deploy.sh 152.70.246.166` — nginx upstream 자동 갱신
  5. Prometheus targets 파일 갱신
  6. Grafana 대시보드 확인 (새 노드 metric)
  7. 신규 클래스부터 새 노드로 자동 분산 확인
- 절차 총 ~30분

### T7. Grafana 대시보드 (별도 가벼운 작업)
- `infra/grafana/provisioning/dashboards/`에 livekit-cluster.json 추가
- panels:
  - Active rooms per node
  - Participants per node
  - SFU CPU per node
  - egress bps per node
- 같은 patrn으로 alert rule도 노드별 분리

## 4. 작업 단위

| Task | 추정 시간 |
|---|---|
| T1 Terraform variables/outputs/cloud-init | 30min |
| T2 nginx upstream 블록 | 15min |
| T3 deploy.sh multi-IP 치환 | 30min |
| T4 livekit.yaml multi-node template | 30min |
| T5 Prometheus targets 패턴 | 15min |
| T6 Runbook 문서 | 30min |
| T7 Grafana 노드별 대시보드 | 30min |
| **합계** | **~3h** |

## 5. 작업 안전성

- **현 운영 영향 X**: count=1 유지 → 추가 노드 안 띄움. Terraform/nginx/livekit.yaml 변경은 다음 배포 시 적용. 단일 노드 동작은 backward-compatible 유지.
- **Redis 공유 우려**: 운영 Redis는 main app (chat, session 등)이 사용 중. LiveKit이 같은 Redis에 추가 키 작성 시 충돌 없음 (LiveKit prefix `livekit:`). 다만 db 분리(`db: 1`)로 더 안전.
- **Rollback**: livekit_host_count=1로 되돌리고 redeploy면 single-node 즉시 복귀.

## 6. 결정 사항 (사용자 확인 필요)

### Q1. Redis 공유 vs 별도 Redis instance
- (a) 기존 운영 Redis 공유 (`db: 1`) — **간단**, 추가 비용 0, 다만 single point of failure
- (b) LiveKit 전용 Redis instance — 안전, 비용 +$X

**제안: (a)** Redis db 분리로 충돌 없음. SPoF는 main app도 동일 위치 — 라운지만 별도 분리 ROI 낮음.

### Q2. 노드 추가 시 nginx 라우팅 전략
- (a) `least_conn` — 새 룸을 부하 낮은 노드로 (LiveKit Redis가 협업해서 알아서 처리하므로 의미 약함)
- (b) `ip_hash` — 같은 client는 항상 같은 노드 (sticky session) — LiveKit signaling용
- (c) round-robin (기본)

**제안: (c) round-robin** — LiveKit Redis가 room sticky 자체 처리. nginx는 단순 round-robin OK.

### Q3. 노드 추가 자동화 수준
- (a) Terraform `count` 변경만 — manual `terraform apply` + `.env` 갱신 + `deploy.sh`
- (b) GitHub Actions로 1 명령 자동화

**제안: (a)** — 노드 추가는 1-2회/년 빈도. 자동화 ROI 낮음. Runbook 잘 만들어두면 30분.

## 7. 작업 안 함 (out of scope)
- multi-region 분산 (글로벌 latency 우려 없음, 단일 region OK)
- LiveKit Cloud 전환 (자체 호스팅 유지)
- 자동 scale-out (수동 결정 유지)
- Egress(녹화) 노드도 multi 분산 — 이건 별도 spec

## 8. 사용자 결정 요청

Q1, Q2, Q3 답변 (기본값 OK면 "ok") + 작업 시작 OK 주시면 dispatch 진행하겠습니다.
