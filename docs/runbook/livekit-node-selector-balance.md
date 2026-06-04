# RUNBOOK: LiveKit 노드 분배 균등화 (node_selector)

> 문제: 12방을 동시에 띄우면 한 노드로 8:4처럼 쏠림. 원인 = LiveKit 기본 `node_selector`가 **`kind:any, sort_by:random`** — sysload_limit 미만 노드 중 **랜덤** 배치라, 가벼운 부하에선 그냥 동전던지기. **stagger(생성 텀)도, `hash` selector도 해결책 아님**(hash kind는 LiveKit에 없음). 실측 근거는 [[livekit-node-distribution]] 메모리.
>
> 해결: `sort_by: clients`(또는 `rooms`) + `algorithm: lowest` → "현재 접속자/방이 가장 적은 노드"에 신규 방 배치 → 인원 기준 자동 균형.

## 적용할 값

```yaml
node_selector:
  kind: sysload          # 과부하 노드 거름(안전망)
  sysload_limit: 0.7
  sort_by: clients       # 현재 접속자 최소 노드 선택 (운영 권장)
  algorithm: lowest
```
- `sort_by: clients` = 인원 균형(운영 권장, "100명 노드 말고 빈 노드로"가 이거).
- `sort_by: rooms` = 방 수 균형(생성 버스트에 더 강함 — 방 생성 즉시 카운트). 측정/벤치엔 이게 더 결정적.
- selector 종류는 `any/sysload/cpuload/regionaware` 4개뿐. `hash`/round-robin 없음.

## 소스 (재발 방지) — 이미 반영됨

`infra/terraform/cloud-init-livekit.yml`의 livekit.yaml 블록에 `node_selector` 추가 완료. **신규 노드는 자동 적용.** 단 기존 노드는 `lifecycle ignore_changes=[metadata]`라 cloud-init 재실행 안 됨 → 아래로 **라이브 수정** 필요.

## 라이브 노드 적용 (기존 2노드) — 측정/배포 멈춘 창에서

> ⚠️ 노드 재시작 = 그 노드가 소유한 방 세션 끊김. 활성 강의 없을 때(또는 배포 창) 실행. LiveKit은 SIGTERM 시 draining(기존 방 유지, 신규 거부)하지만 docker restart는 즉시 끊을 수 있으니 한가할 때.

두 노드 각각(livekit-1 `140.238.4.244`, livekit-2 `161.118.137.15`):
```bash
ssh -o StrictHostKeyChecking=no ubuntu@<NODE_IP> '
  # 1) 백업
  sudo cp /opt/livekit/livekit.yaml /opt/livekit/livekit.yaml.bak.$(date +%s)
  # 2) room: 블록 뒤(keys: 앞)에 node_selector 삽입 — 이미 있으면 건너뜀
  grep -q "node_selector" /opt/livekit/livekit.yaml || sudo sed -i "/^      max_participants:/a\\      node_selector:\\n        kind: sysload\\n        sysload_limit: 0.7\\n        sort_by: clients\\n        algorithm: lowest" /opt/livekit/livekit.yaml
  # 3) 확인 + 재시작
  grep -A4 node_selector /opt/livekit/livekit.yaml
  cd /opt/livekit && docker compose restart livekit && sleep 5 && docker logs --tail 8 campfire-livekit 2>&1 | tail -8
'
```
> sed 들여쓰기는 livekit.yaml의 2-space 구조 기준(`room:` 하위가 6칸). 노드의 실제 파일 들여쓰기를 먼저 `grep -n max_participants`로 확인 후 맞출 것. 안 맞으면 수동 편집이 안전.

## 검증

적용 후 다음 분배 테스트(soak 등)에서:
```bash
# 노드별 방 수 — 6:6 근처여야 함
ssh ubuntu@152.70.246.166 "docker exec \$(docker ps -qf name=redis) redis-cli -n 1 hgetall nodes"
```
- Grafana `livekit-cluster`에서 노드별 room/participant 균형 확인.
- 12방 soak 재실행 시 8:4 → ~6:6으로 개선되면 성공.

## 한계 (완전한 정원-예측 bin-packing은 아님)

`clients`/`rooms`는 **"지금"의 실측 부하** 기준이지 **"이 방의 선언된 최대 정원"** 예측이 아님. 방을 0명 상태로 연속 생성하는 버스트에선 약간 덜 정확(그땐 `rooms`가 안전). "max 100짜리니 미리 비워둬" 같은 *예측* 배치가 꼭 필요하면 앱 레이어 샤딩(노드별 URL + 정원 회계)이 필요 — 대부분 운영에선 `sort_by: clients`로 충분.
