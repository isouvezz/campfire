# 부하 테스트 1000 CCU 검증 — 작업 핸드오프 (2026-05-20)

> **목적**: Jitsi → LiveKit 전환 검증을 위한 1000 CCU(카메라 ON) 부하 테스트 준비.
> **현재 단계**: 사전 셋업 4개 완료 (대시보드/스크립트/seed/runbook). 운영 반영 + 실제 실행이 남음.
> **다음 세션**: 운영 DB seed → OCI generator VM → ramp 테스트 → 결과 분석.

---

## 0. ⚠️ 중요 — Sprint 3 결과는 우리 운영 시나리오와 다름

내일 테스트가 **사실상 첫 측정**이라는 인식이 필요. Sprint 3 (2026-05-08) 결과는 모두 **"강사 1명만 카메라 ON + 나머지 시청"** 패턴이었음:

| Sprint 3 시나리오 | publisher (카메라 ON) | subscriber (시청) |
|---|---|---|
| A. 50명 단일 | 1명 | 49명 |
| B. 200명 단일 | 1명 | 199명 |
| C. 5×100명 | 5명 (룸당 1) | 495명 |

**우리 실제 운영 가정**: 모든 사용자 카메라 강제 ON. 위 시나리오는 한 번도 검증한 적 없음.

per-room 부하 비교 (forwarding paths):
- Sprint 3 C 패턴 (룸당 100명, 강사 1명): 1 × 99 = **99 paths**
- 내일 테스트 (룸당 50명 모두 ON): 50 × 49 = **2,450 paths**

→ **동일 인원에서도 부하 25배 차이**. Sprint 3 "500 동접 CPU 13%"는 우리 운영에 적용 불가. 내일 시나리오가 진짜 운영 capacity 기준값이 됨.

LiveKit 공식 벤치마크에서 가장 가까운 사례:
- 16-core c2-standard-16에서 **150 publisher × 150 subscriber = CPU 85%** (단일 룸 22,500 paths)
- 우리 환경 (livekit-1 16 OCPU) + 50명 풀카메라 1룸(2,450 paths) → 추정 CPU ~9%
- 10룸 = 24,500 paths ≈ 150x150 단일룸 ≈ **추정 CPU 85%/16코어**
- → **10룸 × 50명(500명) 부근이 우리 스펙 한계 예상**. 실측 필요.

---

## 1. 오늘 결정한 큰 그림

### 1.1 부하 측정 방식
- ✅ **Selenium/Playwright 불필요** — LiveKit SFU 부하 측정은 `lk perf load-test`로 충분.
  - 이유: SFU 입장에서 Chrome RTP 패킷 == Go pion RTP 패킷. 표준 WebRTC 트래픽이라 동일.
  - 업계 표준 (LiveKit/Twilio/Daily/Whereby 모두 자체 SDK 기반 load tester만 사용).
- ✅ **외부 generator VM 1대로 충분** (OCI Always Free A1.Flex 4 OCPU/24GB).
  - 1000 publisher 시뮬 가능. 운영 web-1/livekit-1과 분리해야 측정값 정확 (Sprint 3 follow-up).

### 1.2 시나리오 설계
- 운영 요구사항: **모든 사용자 카메라 강제 ON**. 단, 누가 누구를 보는지는 권한으로 제한 가능 (selective subscription).
- 단일 룸 1000명은 LiveKit 권장 한계 초과 → **50명 × 다수 룸** 구조로 진행.
- ramp: 5룸 → 10룸 → 15룸 → 20룸 단계적 측정. CPU 70% 도달 지점 = 운영 권장 상한.

### 1.3 운영자 시각 확인
- 룸 이름 = `class-${classId}` (apps/web/src/app/api/livekit/token/route.ts:49).
- 봇이 `class-loadtest-N` 룸명 사용 → 운영자가 `/c/loadtest-N/video` URL로 동일 룸 진입.
- 클래스 ID는 uuid 강제 아님(기존 `cls-backend-5` 사례 존재). `loadtest-1`~`loadtest-N` 단순 ID 사용.
- 전제: 운영자 본인 enrollment(MANAGER) 사전 등록 필요 → seed 스크립트로 한 번에 처리.

### 1.4 결과 분석
- Prometheus retention 기본 15일 → 1시간 부하 결과는 그 안에 언제든 재조회 가능.
- Grafana annotation으로 시작/종료 마킹 → 정확한 구간 항상 식별.
- PromQL `_over_time` 함수로 Jitsi 리포트 형식(avg/max/peak) 그대로 추출 가능.
- **자동 생성기는 보류** — 실제 데이터 보고 형식 결정 후 작성.

---

## 2. LiveKit 메트릭 실측 결과 (중요)

`curl http://10.0.1.188:6789/metrics`로 실제 노출 메트릭 확인 결과, **기존 대시보드의 메트릭명 4개가 틀려 있었음**. 패널 no-data 상태였을 가능성.

### 2.1 정정된 메트릭명
| 기존 (틀림) | 실제 |
|---|---|
| `livekit_rooms_total` | `livekit_room_total` (singular) |
| `livekit_participants_total` | `livekit_participant_total` (singular) |
| `livekit_node_bytes_out_total` | 미존재 → `livekit_packet_bytes` |
| `livekit_node_nack_total` | `livekit_nack_total` (node_ 없음) |
| `livekit_tracks_total` | `livekit_track_published_total` |

### 2.2 활용 가능한 LiveKit 메트릭 카탈로그
(2026-05-20 livekit-1 실측)

**참여자/룸:**
- `livekit_room_total` (gauge)
- `livekit_participant_total` (gauge)
- `livekit_participant_join_total` (counter)
- `livekit_room_duration_seconds` (histogram)
- `livekit_session_duration_ms` (histogram)
- `livekit_session_start_time_ms` (histogram)

**트랙:**
- `livekit_track_published_total` (gauge)
- `livekit_track_subscribed_total` (gauge)
- `livekit_track_publish_counter` (counter)
- `livekit_track_subscribe_counter` (counter)

**패킷/대역폭:**
- `livekit_packet_total` (counter)
- `livekit_packet_bytes` (counter)
- `livekit_packet_loss_total` (counter)
- `livekit_packet_loss_percent` (histogram) ⭐
- `livekit_packet_out_of_order_total` / `_percent` (히스토그램)
- `livekit_node_packet_total` (gauge)

**품질/지연:**
- `livekit_rtt_ms` (histogram) ⭐
- `livekit_jitter_us` (histogram)
- `livekit_forward_jitter` / `livekit_forward_latency` / `livekit_forward_latency_ns`
- `livekit_quality_score` (histogram) — Jitsi에 없는 보너스
- `livekit_quality_rating` (histogram)
- `livekit_nack_total` (counter)
- `livekit_pli_total` (counter)

⭐ = Jitsi 리포트의 RTT/Loss 항목과 직접 1:1 대응 가능.

### 2.3 Jitsi 리포트 → LiveKit 매핑 (확정)
| Jitsi 항목 | LiveKit PromQL |
|---|---|
| JVB CPU avg/max | `rate(process_cpu_seconds_total{job="livekit"}[1m])*100` |
| RTT avg / peak | `histogram_quantile(0.5, sum(rate(livekit_rtt_ms_bucket[1m])) by (le))` / `histogram_quantile(0.99, ...)` |
| Loss avg / peak | `histogram_quantile(0.5, sum(rate(livekit_packet_loss_percent_bucket[1m])) by (le))` |
| Peak participants | `max_over_time(livekit_participant_total[1h])` |
| NACK rate | `rate(livekit_nack_total[1m])` |
| TX peak (Mbps) | `sum(rate(livekit_packet_bytes[1m]))*8` |
| Tracks (SSRC 대응) | `livekit_track_published_total` |

→ **Jitsi 리포트의 모든 핵심 지표가 LiveKit에서 추출 가능**.

---

## 3. 오늘 완료한 산출물

### 3.1 Grafana 대시보드 확장 ✅
**파일**: `infra/grafana/dashboards/livekit-cluster.json`

- 기존 5개 패널 → **17개 패널**.
- 메트릭명 오류 4건 수정.
- 신규 패널: RTT (p50/p95/p99), Packet Loss (%), Jitter, Quality Score, NACK rate, PLI rate, Tracks Published/Subscribed, Participant Join Rate, Memory RSS, Open FDs, Goroutines.

**미반영**: 운영 grafana에는 아직 배포 안 됨. 내일 첫 작업.

### 3.2 부하 테스트 스크립트 ✅
**파일**: `infra/loadtest/livekit-load-e-Nx50p.sh` (chmod +x 완료)

- N룸 × 50 publisher (모두 카메라 ON, 룸 내 풀구독).
- 인수: `./livekit-load-e-Nx50p.sh <N_ROOMS> [DURATION]`
- 룸 이름: `class-loadtest-1` ~ `class-loadtest-N`.
- Grafana annotation 자동 마킹 (GRAFANA_API_TOKEN 설정 시).

### 3.3 테스트 클래스 seed ✅
**파일**: `prisma/seed-loadtest-classes.ts`

- `loadtest-1` ~ `loadtest-N` 클래스 + 운영자 MANAGER enrollment.
- 멱등 (upsert), PURGE 옵션 지원.
- 사용: `OPERATOR_EMAIL=axp12@likelion.net N_ROOMS=10 pnpm tsx prisma/seed-loadtest-classes.ts`

### 3.4 외부 generator VM 셋업 runbook ✅
**파일**: `docs/runbook/loadtest-generator-vm.md`

- OCI A1.Flex 4 OCPU/24GB Always Free 사양.
- lk CLI 설치 + 자격증명 + 사전 점검 체크리스트.
- 1000 publisher까지 1대로 충분, 그 이상이면 2대 분산.

### 3.5 기존 부하 도구 (오늘 작업 아님, 참고)
- `infra/loadtest/livekit-load-a..d.sh` — Sprint 3 기존 시나리오.
- `infra/loadtest/k6-web-1000ccu.js` — 작성됨, 미실행 (HTTP/Socket.io 부하용).
- `~/lounge-bot/bot.mjs` (운영 web-1 상주) — 라운지 봇, 실제 클래스 룸명 사용.

---

## 4. 내일 진행할 단계 (순서)

### Step 1: 대시보드 운영 반영 (5분)
```bash
# mac에서
scp /Users/likelion/Desktop/campfire/infra/grafana/dashboards/livekit-cluster.json \
    ubuntu@152.70.246.166:/opt/campfire/infra/grafana/dashboards/

ssh ubuntu@152.70.246.166 'cd /opt/campfire/infra/docker && \
  docker compose -f docker-compose.prod.yml restart grafana'
```

확인: `https://152.70.246.166/grafana/d/livekit-cluster`
- Active Rooms / Participants 패널이 숫자 표시 (이전엔 no-data였을 것)
- RTT / Loss 패널이 평소값으로 그려짐

### Step 2: 테스트 클래스 seed 실행 (운영 DB, 5분)
```bash
ssh ubuntu@152.70.246.166

cd /opt/campfire
git pull  # seed 파일 받기
OPERATOR_EMAIL=axp12@likelion.net N_ROOMS=10 \
  pnpm --filter @campfire/web exec tsx ../../prisma/seed-loadtest-classes.ts
```

또는 DB가 도커 안이면:
```bash
docker exec -i campfire-postgres psql -U campfire campfire -c \
  "SELECT id FROM classes WHERE id LIKE 'loadtest-%';"  # 확인
```

확인: `https://152.70.246.166/c/loadtest-1/video` 접속 → 비디오 페이지 정상 로드 (빈 룸).

### Step 3: 외부 generator VM 셋업 (30분~1시간)
`docs/runbook/loadtest-generator-vm.md` §1~7 그대로 수행.
- OCI Console에서 A1.Flex 4 OCPU 인스턴스 1대 생성.
- ulimit 65535, lk CLI 설치, .env.loadtest 설정.
- dry-run (1 publisher) 성공 확인.

### Step 4: 단계적 ramp 테스트 (1시간 ~ 2시간)
```bash
# generator VM에서
cd ~/loadtest

# baseline: 5룸 × 50명 = 250명, 10분
./livekit-load-e-Nx50p.sh 5 10m

# 10룸 × 50명 = 500명, 15분
./livekit-load-e-Nx50p.sh 10 15m

# 15룸 × 50명 = 750명, 15분
./livekit-load-e-Nx50p.sh 15 15m

# 20룸 × 50명 = 1000명, 1시간 (본 측정)
./livekit-load-e-Nx50p.sh 20 1h
```

각 단계 후 Grafana에서:
- CPU 어디까지 올라갔는지
- RTT/Loss p95 변화
- 1000명 도달 시 quality_score p10 변화

운영자 시각 확인:
- 부하 도중 `/c/loadtest-1/video` ~ `/c/loadtest-N/video` 탭 순회.
- 실제 50개 비디오 타일이 끊김 없이 보이는지.

### Step 5: 결과 정리 (30분)
- 시간 범위 1시간으로 zoom해서 패널 스크린샷.
- 핵심 메트릭 CSV export.
- `docs/loadtest-results-2026-05-21.md` 작성 (Sprint 3 형식 그대로).

---

## 5. 위험 / 결정 보류 항목

### 5.1 Bandwidth 패널 라벨 미확인
대시보드의 `livekit_packet_bytes` 쿼리는 direction(in/out) 라벨이 있는지 미확인. 
첫 배포 후 확인 필요:
```bash
curl -s http://10.0.1.188:6789/metrics | grep "^livekit_packet_bytes" | head -3
```
direction 라벨 있으면 `sum by (host, direction)` 추가, 없으면 합산만 표시.

### 5.2 자동 리포트 생성기 (보류)
오늘 사용자 결정: 실제 데이터 수집 형태 확인 후 형식 결정. 현 시점 PromQL은 §2.3에 모두 정리되어 있어 수동 추출 가능.

### 5.3 selective subscription 시나리오 (Phase 2)
1000명 카메라 ON + 학생은 10명만 봄 (`setSubscribed` 패턴) 시나리오는 라운지에 이미 구현됨 (`apps/web/src/features/lounge/components/NearbyVideoPanel.tsx`).
강의 영역에 동일 패턴 도입은 별도 검토 — 이번 부하 테스트 범위 밖.

### 5.4 24h soak 미수행
Sprint 3에서도 보류된 항목. 본 1시간 측정 후 메모리/goroutine 누수 단조 증가 신호 없으면 24h soak는 background로 별도 진행.

---

## 6. 참고 — 동일한 디렉토리에 있는 관련 문서

- `docs/loadtest-results-2026-05-08.md` — Sprint 3 결과 (500 동접 검증 완료)
- `docs/runbook/lounge-bot-load-test.md` — 라운지 봇 운영 (실제 클래스 룸명 사용 사례)
- `docs/runbook/loadtest-generator-vm.md` — **오늘 작성한 VM 셋업 가이드**
- `docs/runbook/livekit-add-node.md` — LiveKit 노드 추가 (스케일아웃 시)
- `docs/RUNBOOK_EGRESS_SCALING.md` — Egress 확장 (녹화 8건+ 대비)
- `infra/grafana/README.md` — Grafana 운영 가이드
- `infra/loadtest/README.md` — 부하 테스트 도구 사용법

---

## 7. 컨텍스트 — 왜 이 작업을 하는가

- 기존 Jitsi 기반 서비스를 LiveKit으로 전환 중.
- Jitsi에서는 이미 200명 1룸/300명 멀티룸까지 검증 완료 (44 시나리오 + 위험 3건).
- LiveKit 환경에서 동일 수준의 capacity 보장이 필요.
- 동시에 운영 정책 (단일 룸 200명 한도, 다중 강의 5건 동시) 갱신을 위한 데이터 수집.

운영 가정:
- 클래스당 50~100명, 월 1개 이상 신규 클래스, 피크 동시 클래스 10개, 피크 동접 500~1000명 (여유 1200).
- 모든 사용자 카메라 ON 의무 (Phase 2 selective subscription 검토).

---

*최종 갱신: 2026-05-20 작업 종료 시점*
*다음 세션 시작 시 본 문서 §4부터 진행*
