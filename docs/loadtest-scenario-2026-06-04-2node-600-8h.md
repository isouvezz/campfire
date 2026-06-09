# 부하 테스트 시나리오 — 2노드 강의 교실 600명(전원 캠) 8시간 유지(soak)

> 작성 2026-06-04 / 목적: **LiveKit 2노드 분산 상태에서 강의 교실 600명 장시간 안정성(메모리 누수·노드 stale·분산 균형) 검증**
> 전제: 핸드오프(`HANDOFF-livekit-node-scaling.md`) 기준 **분산 완성** — livekit-1·2 둘 다 redis db1 클러스터, nginx 50/50.
> 녹화(egress)는 **이번 범위 밖** (별도 테스트). 이번엔 **강의 유지 테스트만**.

## 한눈에

| 항목 | 값 |
|------|-----|
| 워크로드 | **강의 교실(전원 카메라 ON)** — 방당 인원 N=50 → publisher 50 + subscriber 49(mesh) = **sim 99/방**, grid(5×5) 레이아웃 (`jobs/route.ts:72` 모델) |
| 규모 | **12방 × 50명 = 600명** = **sim 클라이언트 1,188개** (= 12 × 99) |
| 노드 | livekit-1(`140.238.4.244`/priv `10.0.1.188`) + livekit-2(`161.118.137.15`/priv `10.0.1.157`) |
| 분산 기대 | room(코스) 단위 분산(ADR-005) → 12방이 **노드당 ~6방**으로 갈라짐 |
| 지속 | 램프 ~1분 → **8시간 고정 유지** → 정리 |
| 녹화 | **OFF** |
| 생성기 | loadtest 봇 agent 4대, 방당 부하 99 → 총 **1,188** (봇 `CAPACITY_MAX` 700/대 = fleet 2,800 → **최소 2대**, 4대면 3방/봇=297) |
| 드라이버 | `infra/loadtest/soak-lecture-8h.mjs` (봇에 12방 분배 + 5분 워치독 재투입) |

> ⚠️ **핵심**: "600명"은 사람 수다. 실제 SFU 부하는 전원 캠 + mesh 구독이라 **방당 99 sim(50 pub + 49 sub)**, 총 **1,188 sim 클라이언트**다. 봇 capacity·서버 부하는 1,188 기준으로 본다. (순수 600 publisher가 아님)

## 왜 12방인가 (분산 핵심)

LiveKit 분산은 **방 단위**다. 600명을 한 방에 넣으면 **한 노드에만 쏠려 분산이 안 된다.** 12방으로 쪼개면 LiveKit이 redis db1을 통해 방을 두 노드에 나눠 배치한다. 노드당 정확히 6/6은 보장되지 않으므로 **실제 분배 편차를 관찰**하는 것이 이 시나리오의 한 축이다.

---

## STEP 0 — 사전 점검 (테스트 시작 전, 필수)

### 0-1. 봇 생존 + 총 capacity
```bash
# 각 봇 (BOT_IP는 enabled 봇 목록)
curl -s -H "Authorization: Bearer $LOADTEST_AGENT_SECRET" http://<BOT_IP>:8080/status | jq
# → remainingCapacity 합이 1,188 이상이어야 함. (700×2=1,400 ≥ 1,188 OK, 4대면 넉넉)
```
드라이버 dry-run으로 계획 확인:
```bash
node infra/loadtest/soak-lecture-8h.mjs --bots <봇IP들,콤마> --dry-run
```

### 0-2. 노드 2개가 같은 db1 클러스터에 등록됐는지
```bash
# web-1 redis db1 nodes — 2개(livekit-1, livekit-2) 보여야 함
ssh ubuntu@152.70.246.166 \
  "docker exec \$(docker ps -qf name=redis) redis-cli -n 1 hkeys nodes"
```
→ **노드 2개**가 안 보이면 분산이 깨진 상태. 핸드오프 STEP 1.5부터 복구 후 시작.

### 0-3. nginx upstream 2개 + 앱 `.env` IP
```bash
ssh ubuntu@152.70.246.166 "grep -A4 'upstream livekit' /etc/nginx/...  # upstream에 2개 노드"
# 앱 .env: LIVEKIT_PRIVATE_IPS=10.0.1.188,10.0.1.157
```

### 0-4. 강의방 시각 확인용 seed (선택)
방 이름 `lecture-soak-1..12`. 운영 UI(`/c/<slug>/video`)로 눈으로 보려면 해당 Class+Enrollment seed 필요(`prisma/seed-loadtest-classes.ts` 패턴). 시각 확인이 불필요하면 생략 — `lk perf`는 seed 없이도 방을 만든다.

### 0-5. 베이스라인 스냅샷 기록
부하 0 상태에서 아래 "모니터링 지표"를 1회 기록(특히 노드별 `process_resident_memory_bytes` 시작값 — 누수 판정 기준선).

---

## STEP 1 — 실행

> ⚠️ 봇 agent 포트 8080은 OCI 보안목록상 **외부(로컬 Mac)에서 차단**됨(`http_code=000`). 봇끼리는 같은 VCN이라 **사설 IP로 서로 닿는다.** → 드라이버를 **봇 안(loadtest-1)에서 tmux로** 돌리고, 나머지 봇은 **사설 IP**로 때린다. (8080이 외부 허용된 환경이면 Mac에서 public IP로 그대로 실행 가능.)

봇 사설 IP(seed 기준): loadtest-1 `10.0.1.171` · 2 `10.0.1.214` · 3 `10.0.1.212` · 4 `10.0.1.254`

```bash
# (Mac) 드라이버 + lib + 시크릿을 loadtest-1로 복사
cd /Users/likelion/Desktop/campfire/infra/loadtest
B1=130.162.141.243
ssh ubuntu@$B1 'mkdir -p ~/soak/lib'
scp soak-lecture-8h.mjs ubuntu@$B1:~/soak/
scp lib/ramp-plan.mjs  ubuntu@$B1:~/soak/lib/
ssh ubuntu@$B1 'cd ~/soak && echo "LOADTEST_AGENT_SECRET=$(grep -oP "(?<=AGENT_SECRET=)\S+" ~/loadtest/.env.loadtest-agent)" > .env.loadtest'

# (봇 안) tmux에서 8h 실행
ssh ubuntu@$B1
tmux new -s soak
cd ~/soak
node soak-lecture-8h.mjs --bots 10.0.1.171,10.0.1.214,10.0.1.212,10.0.1.254 --dry-run   # 계획 확인
node soak-lecture-8h.mjs \
  --bots 10.0.1.171,10.0.1.214,10.0.1.212,10.0.1.254 \
  --rooms 12 --people 50 --hours 8 --watch 300 --stagger 30 \
  2>&1 | tee soak-lecture-8h.log
# 빠져나오기(계속 돌게): Ctrl-b 그다음 d  /  다시 붙기: ssh ubuntu@$B1 -t 'tmux attach -t soak'
```
- `--bots`에 **사설 IP**를 직접 넘기므로 DB·`--use-private-ip` 불필요.
- 드라이버는 12방을 잔여 capacity 최대 봇에 분배 발사(방당 sim 99) → 8h 유지 → 5분마다 `/status` 점검, **유실된 방 자동 재투입**.
- 시작 시 `봇 4대 중 online N대, 총 잔여 capacity ... (필요 1188 = 600명 mesh)` 출력 → capacity 부족하면 자동 중단.

### 노드 분산이 한쪽에 몰릴 때 (`--stagger`)
LiveKit는 방 생성 시점의 노드 부하(sysload)로 배치 노드를 고른다. 12방을 너무 빨리 띄우면 직전 방 부하가 메트릭에 잡히기 전에 다음 방이 배치돼 **한 노드에 쏠린다**(예: 10/2). `--stagger 30`(기본)은 방 사이 30초 텀을 줘 부하가 등록될 시간을 확보 → 노드 선택기가 번갈아 고르게 한다. 12방 × 30초 = **램프 ~6분**. 여전히 치우치면 `--stagger 45~60`으로 키운다.
> 결정적(deterministic) 균등 분산이 필요하면 서버측 `livekit.yaml`의 `node_selector: { kind: hash }`(룸명 해시 분배)가 타이밍 무관하게 갈라준다 — 단 두 노드 재시작 필요(세션 끊김)라 soak 중엔 비권장, 다음 윈도우에 적용.
- 종료/정리: `kill -INT <pid>` (또는 8h 도달 시 자동 정리).

---

## STEP 2 — 분산 검증 (램프 완료 직후 1회)

```bash
# (a) 노드별 방/참여자 수 — 두 노드에 갈라졌는지
ssh ubuntu@152.70.246.166 "docker exec \$(docker ps -qf name=redis) redis-cli -n 1 hgetall nodes"
```
- Grafana `d/livekit-cluster` 노드별 Stat 카드: **livekit-1·2 둘 다 room/participant > 0**.
- 기대: 노드당 6방 ± 편차. **한 노드만 12방이면 분산 실패** → 원인(redis db 불일치/nginx) 조사 후 재시작.

> ⚠️ Grafana에 livekit-2 부하가 안 보이면: Prometheus `targets/*.json`에 livekit-2(`10.0.1.157`) 추가 + reload가 안 된 것(핸드오프 §"운영 적용 남음"). 분산 자체는 redis `hgetall nodes`로 직접 확인.

---

## STEP 3 — 모니터링 (15분 cadence × 8h ≈ 32회 스냅샷)

각 스냅샷마다 기록:

| 지표 | 소스 | 누수/이상 신호 |
|------|------|------|
| **노드별 RSS** `process_resident_memory_bytes{job="livekit"}` | Prometheus | **8h 우상향 추세 = 메모리 누수(핵심 판정)** |
| 노드별 `node_load1`, CPU | Grafana/admin | 코어수 초과 지속 = 포화 |
| `livekit_room_total`, participant 수 | Prometheus | 12방·**참여자 ~1,188**(50pub+49sub/방) 유지(감소 = 방 유실/세션 끊김) |
| packet loss / latency | Grafana LiveKit | > 1% 지속 = 품질 저하 |
| redis db1 `hkeys nodes` | web-1 redis | **항상 2개**(1개로 떨어지면 노드 stale/분산 붕괴) |
| 봇 `/status` runningJobs | 드라이버 로그 | 방 유실 = 봇 CPU 포화(서버 아님) |
| 앱 티어 web/api CPU·load | admin/monitoring | 토큰발급·시그널 트래픽 누적 영향 |

관찰 위치:
- `https://152.70.246.166/admin/monitoring` — 호스트별 카드
- `https://152.70.246.166/grafana/d/livekit-cluster` — 노드별 부하
- `https://152.70.246.166/prometheus/` — 시계열 query

---

## STEP 4 — 합격 기준 (soak)

8시간 동안 **모두** 만족해야 통과:

1. **메모리 누수 0** — 노드별 RSS가 우상향 추세 없이 평탄(초반 워밍업 후 안정).
2. **노드 drop 0** — redis db1 `nodes` 항상 2개, 노드 재시작/crash 없음.
3. **세션 유지** — participant 수 ~1,188 근처 유지(워치독 재투입 포함), 방 영구 유실 없음.
4. **packet loss < 1%** 유지, latency 안정.
5. **봇 job 유실 0** — 드라이버 로그에 지속 유실(봇 포화) 없음.
6. **분산 균형** — 노드당 방 수 6 ± 2 범위 유지(코스 단위라 정확히 6/6은 비보장, 편차만 기록).
7. **앱 티어 비포화** — load < 코어 수.

## STEP 5 — 비상 중단 기준

다음 중 하나라도 지속되면 **즉시 중단**(`kill -INT <pid>`):
- 노드 CPU > 95% 또는 packet loss > 5%
- redis db1 `nodes`가 1개로 떨어짐(분산 붕괴) → 원인 조사
- 봇 전체 포화로 방 절반 이상 유실 지속

> RSS가 시간당 뚜렷이 증가(누수 의심)하면 — **중단하지 말고** 8h 끝까지 추세를 남긴 뒤 결과에 기록(누수율 산출용). 단 OOM 임박이면 중단.

자동 정리: LiveKit `room.empty_timeout: 30s` — 드라이버 종료 후 30초 내 룸 정리.

---

## STEP 6 — 결과 기록

`docs/loadtest-results-2026-06-04.md` 신규 작성:
- STEP 0 베이스라인 vs 8h 종료 시점 RSS(노드별, 누수율 %/h)
- 노드 분배 편차 시계열(6/6 유지 여부)
- packet loss·latency p95 추이
- 봇 job 유실 횟수, 워치독 재투입 횟수
- 판정(합격/불합격) + 후속(녹화 egress soak는 별도 시나리오)

---

## 참고 — 드라이버 동작 요약 (`soak-lecture-8h.mjs`)

- 봇 목록: `--bots ip,ip,...`로 직접 주거나(권장, DB 불필요) 생략 시 Prisma `loadtestBot`에서 로드 → 총 잔여 capacity ≥ **1,188**(= 600명 mesh) 사전 검증.
- 12방을 잔여 capacity 최대 봇에 분배: 방당 `publisherCount:1, subscriberCount:49, videoEnabled:true, durationSec≈8h+10m`.
- 5분 워치독: `/status`에서 사라진 방 자동 재투입(서버 분산은 LiveKit이 재배치).
- Ctrl-C 또는 8h 도달 → 전 방 DELETE 정리.
- 방당 발사: `publisherCount: N(=people), subscriberCount: N-1, videoEnabled: true, durationSec≈8h+10m` (grid 레이아웃은 봇 agent `spawn-lk.mjs` 고정).
- 옵션: `--rooms`/`--people`/`--hours`/`--watch`/`--stagger`/`--bots`/`--use-private-ip`, `--dry-run`.
