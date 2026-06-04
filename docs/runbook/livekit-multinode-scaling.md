# LiveKit 멀티노드 분산 — 운영 런북 & 작업 기록

> 작성 2026-06-04 / 작업: 장주명(hoi@likelion.net) + Claude
> 1대 → 2대 분산 실작업의 절차·트러블슈팅·운영 가이드 종합. 다음 노드 추가/관리 시 이 문서를 기준으로.
> 관련: [ADR-005](../adr/005-livekit-multinode-scaling.md)(전략), [livekit-add-node.md](livekit-add-node.md)(원래 노드추가 런북), PR #128·#129

---

## 1. 개요

- **목표**: LiveKit SFU를 1대 → 2대로 늘려 코스(room)를 여러 노드에 분산.
- **분산 단위**: **코스(room) 단위**. 한 room은 단일 노드에 통째로 호스팅됨(LiveKit 본질). "한 코스 참가자를 여러 노드로 쪼개기"는 불가, "여러 코스를 여러 노드로 분배"는 가능.
- **분산 스위치**: 모든 노드가 **같은 Redis DB**에 연결되면 자동 분산. nginx는 단순 L4/round-robin LB면 충분(똑똑한 라우팅 불필요 — Redis가 room↔node 매핑 담당).

## 2. 최종 아키텍처 (현재 운영)

```
[클라이언트] ──WS(시그널)──> nginx(web-1) ──round-robin──> livekit-1 / livekit-2
                                                              │ (미디어는 클라이언트가 노드 Public IP로 직접 UDP)
                                  Redis db1 (room↔node, 노드상태) ← 두 노드 공유
```

| 호스트 | Public IP | Private IP | 역할 |
|--------|-----------|-----------|------|
| web-1 | 152.70.246.166 | 10.0.1.187 | 앱 + Redis + Prometheus + Grafana + nginx |
| livekit-1 | 140.238.4.244 | 10.0.1.188 | SFU (redis **db1**) |
| livekit-2 | 161.118.137.15 | 10.0.1.157 | SFU (redis **db1**) |

- **Redis DB 분리**: `db0` = 앱 공용(Socket.io adapter / egress RPC / 캐시), **`db1` = LiveKit 분산 전용**.
- LiveKit `node_id`는 **자동 생성**(`ND_xxx`) — config에 명시하지 않음.

## 3. 노드 추가 절차 (1→2, 향후 N대 동일)

> 모든 terraform 명령은 state 접근을 위해 아래 환경변수 필요(§6 참고).

1. **terraform**: `infra/terraform/terraform.tfvars`의 `livekit_host_count` 증가 → `terraform apply`
   - 새 VM이 `cloud-init-livekit.yml`로 부팅 → LiveKit이 **redis db1에 자동 합류**.
2. **state 반영 확인**: `terraform state list | grep livekit` (apply 후 state 저장 실패 시 §6.2 복구).
3. **서버 `.env`**: `web-1:/opt/campfire/infra/docker/.env`의 `LIVEKIT_PRIVATE_IPS`에 새 노드 priv IP 추가(콤마 구분). 예: `LIVEKIT_PRIVATE_IPS=10.0.1.188,10.0.1.157`
4. **Prometheus targets**: `web-1:/opt/campfire/infra/prometheus/targets/`의 3개 파일(`livekit-`/`node-exporter-`/`cadvisor-livekit.json`)에 새 노드 엔트리 추가 + `docker exec campfire-prometheus kill -HUP 1`.
5. **배포**: 로컬에서 `cd infra && ./deploy.sh 152.70.246.166` → nginx upstream을 IPS 기준으로 두 노드 치환 + Grafana 반영.
6. **검증**: §5.

> ⚠️ `livekit_hosts.tf`는 `lifecycle ignore_changes=[metadata]`라 cloud-init 변경이 **기존 노드엔 재적용되지 않음**. 기존 노드 config 수정은 SSH로 직접(아래 트러블슈팅 참고).

## 4. 발견·해결한 이슈 (트러블슈팅)

### 4.1 새 노드 LiveKit 부팅 실패 — config 파싱 에러
- **증상**: livekit 컨테이너 crash loop. 로그 `field node_id not found` / `field node_ip_autodetect not found`.
- **원인**: cloud-init이 만든 `livekit.yaml`에 LiveKit v1.11.0이 모르는 필드(`node_id`, `node_ip_autodetect`)가 있었음.
- **해결**: 두 필드 제거(`node_id`는 자동생성, `node_ip`는 정적 IP 유지). 소스 `cloud-init-livekit.yml` 수정 완료(PR #128). 기존 노드는 SSH로 직접 수정:
  ```bash
  sudo sed -i.bak '/^node_id:/d; /node_ip_autodetect:/d' /opt/livekit/livekit.yaml
  cd /opt/livekit && docker compose restart livekit
  ```

### 4.2 노드가 다른 Redis DB에 — 클러스터 분리
- **증상**: 노드를 추가했는데 분산 안 됨. `redis-cli -n 1 hkeys nodes`에 새 노드만, 기존 노드는 db0에 있음.
- **원인**: 기존 livekit-1이 `db:` 미지정(=db0, 옛 config)으로 떠 있었음. 새 노드는 db1. → 서로 다른 클러스터.
- **해결**: 모든 노드를 **db1로 통일**. 기존 노드 `livekit.yaml` redis에 `db: 1` 추가 후 재시작:
  ```bash
  sudo sed -i.bak '/address: 10.0.1.187:6379/a\  db: 1' /opt/livekit/livekit.yaml
  cd /opt/livekit && docker compose restart livekit
  ```

### 4.3 nginx upstream 노드 중복 등록
- **증상**: `nginx.conf` upstream에 각 노드가 2번씩(188,157,188,157).
- **원인**: `nginx.conf` **주석에 placeholder 문자열**(`__LIVEKIT_PRIVATE_IP__`)이 있어 `deploy.sh`의 awk가 주석 줄까지 치환.
- **해결**: 주석에서 placeholder 표기 제거(PR #129). 중복이 짝수라 비율은 50/50로 유지되어 서비스 영향은 없었음. 다음 배포 시 자동 정상화.

## 5. 검증 명령 모음

```bash
# 1) redis db1 클러스터 노드 (각 노드 IP 매핑)
ssh ubuntu@152.70.246.166 "for n in \$(docker exec \$(docker ps -qf name=redis) redis-cli -n 1 hkeys nodes); do echo -n \"\$n: \"; docker exec \$(docker ps -qf name=redis) redis-cli -n 1 hget nodes \$n | strings | grep -oE '1[0-9]{2}(\.[0-9]+){3}' | head -1; done"

# 2) Prometheus가 두 노드 scrape 중인지 (nginx 뒤라 컨테이너 내부에서)
ssh ubuntu@152.70.246.166 "docker exec campfire-prometheus promtool query instant http://localhost:9090/prometheus 'up{job=\"livekit\"}'"

# 3) nginx upstream 라인
ssh ubuntu@152.70.246.166 "sed -n '/upstream livekit_backend/,/^}/p' /opt/campfire/infra/nginx/nginx.conf"

# 4) 특정 노드 메트릭 직접 노출 확인
ssh ubuntu@152.70.246.166 "curl -s 10.0.1.157:6789/metrics | grep -c '^livekit_'"
```

## 6. Terraform State 접근 (중요)

state는 OCI Object Storage(S3 호환) `campfire-tfstate` 버킷. terraform이 접근하려면 **OCI API Key(provider)와는 별개로 OCI Customer Secret Key**가 필요.

### 6.1 자격증명 세팅
- `~/.aws/credentials`에 프로파일:
  ```ini
  [campfire-tfstate]
  aws_access_key_id = <OCI Customer Secret Key access key>
  aws_secret_access_key = <secret>
  ```
  (OCI 콘솔 → 프로필 → Customer Secret Keys, 또는 `oci iam customer-secret-key create`)
- 실행 시 항상 prefix:
  ```bash
  AWS_PROFILE=campfire-tfstate AWS_REGION=ap-seoul-1 AWS_DEFAULT_REGION=ap-seoul-1 \
  AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required \
  terraform <cmd>
  ```
  > `AWS_REQUEST/RESPONSE_CHECKSUM_*=when_required`는 필수 — 없으면 PutObject 시 `501 NotImplemented: AWS chunked encoding not supported`로 state 저장 실패.

### 6.2 apply가 VM은 만들었는데 state 저장 실패 시 복구
- 로컬 `errored.tfstate`에 최신 상태 보존됨. **`terraform apply` 재실행 금지**(state fork).
- 쓰기 권한이 있으면: `terraform state push errored.tfstate` (위 checksum env 포함).
- S3 쓰기 권한이 없고 native만 되면: `oci os object put --bucket-name campfire-tfstate --namespace cnjym6jpawby --name campfire/terraform.tfstate --file errored.tfstate --force`.
- 그 후 `terraform plan`으로 정합성 확인(예상 변경 없어야). **`tfvars`의 `livekit_host_count`도 실제 노드 수와 맞췄는지 확인**(안 맞으면 plan에 노드 destroy가 뜸).

## 7. 운영 시나리오

### 7.1 1노드로 테스트 (임시)
livekit-2만 빼고 livekit-1로 운영:
```bash
# 내리기 — heartbeat 끊겨 redis db1에서 빠짐 → room 배정 제외
ssh ubuntu@161.118.137.15 "cd /opt/livekit && docker compose stop livekit"
# 복구
ssh ubuntu@161.118.137.15 "cd /opt/livekit && docker compose start livekit"
```
- ⚠️ **redis에서 노드를 수동 삭제(hdel)하는 건 무효** — 노드가 살아있으면 heartbeat로 즉시 재등록됨. 반드시 컨테이너를 stop해야 함.
- 완전히 깔끔하게(시그널도 차단) 하려면 nginx에서도 해당 IP 라인 제거 후 `nginx -s reload`. 단 docker stop만으로도 room 배정은 1노드로 됨(nginx 남으면 새 접속 일부가 ~10초 재시도 후 살아있는 노드로).

### 7.2 노드 장애 시 동작 (failover)
- **무중단 자동 이동은 안 됨**(room이 노드에 묶임 — 진행 세션 마이그레이션 불가, LiveKit Cloud 유료 기능).
- 노드 다운 → 그 노드 room 참가자 **연결 끊김** → 클라이언트 SDK **자동 재연결** → nginx가 살아있는 노드로 라우팅 → room 재생성 → 재입장. (몇 초~수십 초 중단, 진행 중 녹화는 그 시점 종료)
- **장애 격리**: 죽은 노드의 코스만 영향, 다른 노드 코스는 무관(단일 노드 운영 대비 큰 장점).

### 7.3 노드 축소(scale-in)
- 진행 중 room이 있는 노드는 종료 금지. `redis-cli -n 1 --scan | grep room`으로 활성 확인 후 stop.
- terraform으로 영구 제거 시 `livekit_host_count` 감소 + apply, `.env`/targets/nginx에서도 해당 IP 제거.

## 8. 남은 작업 / 주의

- 🔒 **Customer Secret Key rotate**: 작업 중 노출된 키(id `31037ce438f8e6398b125c97b3be5c54d75262cb`) 폐기 권장. `oci iam customer-secret-key delete --user-id <user-ocid> --customer-secret-key-id 31037ce4... --force`. (지금 미사용이라 삭제만 해도 됨, 다음 terraform 시 재발급)
- **비용**: livekit 노드는 VM.Standard.A1.Flex 16 OCPU/64GB. 유휴 노드도 compute 과금.
- **SSH 첫 접속**: `-o StrictHostKeyChecking=no` 필요할 수 있음.

## 9. 관련 자원

- ADR-005: 분산 전략·옵션 비교
- PR #128: cloud-init config 버그 + Grafana 노드별 부하 Stat 카드
- PR #129: nginx upstream 중복 수정
- `docs/plan-grafana-livekit-load-dashboard.md`: Grafana 대시보드 설계
- Grafana 대시보드: `infra/grafana/dashboards/livekit-cluster.json` (노드별 부하 Stat + 추세 22패널)
