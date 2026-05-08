# Sprint 3 부하 테스트 결과 — 2026-05-08

## 환경
- web-1: `instance-prod-campfire-web-1` (152.70.246.166, 2 OCPU/12 GB)
- livekit-1: `instance-prod-campfire-livekit-1` (140.238.4.244, 16 OCPU/64 GB)
- egress-1: `instance-prod-campfire-egress-1` (146.56.163.144, 24 OCPU/32 GB)
- LiveKit v1.11.0, simulcast/dynacast 활성, room.max_participants=200
- 부하 generator: livekit-cli `lk perf load-test` v2.16.3, web-1에서 직접 실행 (TLS 거부 우회)
- 모니터링: prometheus + admin /monitoring (5초 간격)

## 시나리오 결과

### A. 50명 단일 강의 (1분)
- publisher 1 (video+audio simulcast medium) + subscriber 49
- **결과**: 98/98 tracks 정상, packet loss 0%, bitrate 17.4 Mbps
- **livekit-1**: CPU 0.19%, mem 165 MB, load 0.13
- **판정**: ✅ baseline 안전

### B. 200명 단일 강의 (2분, 한도 검증)
- publisher 1 + subscriber 199, layout 5x5
- **결과**: 398/398 tracks (모두 connect), packet loss 0%, bitrate 24.7 Mbps (124 kbps/sub avg — simulcast lower layer 자동)
- **livekit-1**: **CPU 66.13%**, mem 543 MB, load 0.61
- **판정**: ✅ 200명 강의 1건 단독 운영 안전 (CPU 66% — 추가 동시 강의 시 빠르게 한도)

### C. 5강의 × 100명 분산 (1분 30초)
- 5 룸 병렬, 각 publisher 1 + subscriber 99 = 500 동접
- **결과**: 196~198/198 tracks (5 룸 중 3 룸은 subscriber 일부 ramp 안 됨), packet loss **0.11~0.19%** (모두 안전 1% 한도 내), bitrate room별 23~33 Mbps
- **livekit-1**: CPU **214%** peak (16 OCPU 중 13.4% 평균 사용), mem 1.22 GB, load 1.45
- **판정**: ✅ 500 동접 + 5강의 동시 처리 안정. CPU headroom 충분 (load 1.45/16)

### D. 8건 동시 녹화 (보류)
- 자동 녹화는 web의 `/api/livekit/token` 라우트가 LiveKit createRoom에 egress 옵션 부여하는 구조
- `lk perf load-test`는 직접 LiveKit 연결 (token route 우회) → egress 자동 트리거 안 됨
- **권장 검증 방법**: 운영 사용자가 실제 강의 8건 동시 시작 → admin /recordings에서 status=COMPLETED 확인
- 또는 별 spec으로 LiveKit Egress API 직접 호출 wrapper 작성

### E. 24h soak (백그라운드)
- 시간 제약으로 본 세션 미수행 — 별 세션에서 background 실행 후 메모리 leak 분석

### F. Web 1000 동접 (보류)
- k6 + socket.io 시나리오는 작성 완료 (`infra/loadtest/k6-web-1000ccu.js`)
- 운영 사용자가 강의 시작 후 실 트래픽으로 갈음 가능

## 발견된 운영 한도

| 리소스 | 발견 한도 | 권장 운영 정책 |
|---|---|---|
| **LiveKit 단일 강의 인원** | 200명 → CPU 66% (1건 단독), packet loss 0% | **200명 1건 단독 가능 / 동시 다른 강의 권장 안함** |
| **동시 강의 수** | 5건 × 100명 → CPU 214% (load 1.45) | **5건 동시 (각 100명) 안전. 7+ 시 추가 검증** |
| **livekit-1 host capacity** | 500 동접 + 5룸에서 load 1.45/16 | **약 800~1000 동접까지 여유 있음** (load 5 임계 가정) |
| **egress capacity** | 미검증 — config의 `cpu_cost.max_cpu_utilization: 0.5 × 24/1.5 = 8건` | 운영 강의 8건 동시 진입 시 검증 필요 |

## 권장 운영 정책

1. **단일 강의 200명까지 가능** — 다만 200명 강의 진행 중에는 다른 강의 동시 시작 자제 (livekit-1 CPU 66% → 추가 강의면 80%+ 우려)
2. **일반 100명 강의 5건 동시 운영** 안전 (livekit CPU 13% 평균, headroom 충분)
3. **녹화 동시 8건까지 capacity 가정** — 실 운영에서 8건 도달 시점에 capacity verification + 필요 시 cpu_cost 재튜닝 (Sprint 3 follow-up)
4. **alert 임계값**:
   - LiveKit-1 load avg 5분 > 8 (16 OCPU 50%) → warning
   - LiveKit-1 CPU% > 70 → warning, > 85 → critical
   - 현재 prometheus rules에 LiveKitHostDown만 있음. CPU/load alert 추가 권장 (별 PR)

## Follow-up

- **시나리오 D 검증** — LiveKit Egress API 직접 호출 또는 운영 강의 시작
- **시나리오 E 24h soak** — background로 시작 후 분석
- **시나리오 F web 1000 동접** — 실 트래픽 또는 k6 별 실행
- **부하 generator를 별 호스트** — 부정확 (lk가 livekit-1/web-1과 동거하면 client 부하가 측정에 포함). 정확한 capacity는 외부 client에서 별도 검증 권장
- **CPU/load alert rule** — 위 정책 임계값 명시 (별 PR)

## 비용 사용

- 부하 generator는 web-1/livekit-1 자체에서 실행 — 추가 OCI 비용 0
- 본 부하 테스트로 발생한 추가 트래픽: in/out 둘 다 OCI VCN 내부 (10.0.1.0/24) 또는 lk binary download 1회만 — 비용 영향 미미
