# Sprint 3 — 부하 테스트 + 운영 capacity 확정 — Design

- **작성일**: 2026-05-08
- **상태**: Approved
- **Tier**: 2 (코드/문서, 운영 데이터 변경 없음. 다만 운영 인프라에 부하)
- **Related**: ADR-005 LiveKit, ADR-007 Egress, spec 2026-05-08-egress-separation, spec 2026-05-08-sfu-separation

## 1. 문제

Sprint 1·2로 web/livekit/egress 3대 호스트 분리 완료. 그러나 실 capacity 검증 안 됨:
- LiveKit-1 (16/64) — 200명 단일 강의 안전한지 (LiveKit 단일 Room 한계 임박)
- 5강의 × 100명 동시 처리 가능한지 — 1000 동접 SFU 안정성
- Egress-1 (24/32) — 8건 동시 녹화 시 CPU 임계 / 자동 admission 동작
- 24h 연속 운영 시 메모리 leak 없는지 (LiveKit, egress 모두)

목표: **실 강의 시작 전 capacity 한계 + alert 임계값 확정**.

## 2. 정책 (사용자 결정)

| 항목 | 결정 |
|---|---|
| **테스트 환경** | 운영 서버 직접 부하 (실 강의 0건 가정) — 별 staging 없음 |
| **부하 generator** | 로컬 dev 머신 (한국 → 한국 OCI region 직접) — 임시 추가 호스트 없음 |
| **시간대** | 즉시 진행 가능 (실 사용자 영향 없음) |
| **롤백 기준** | LiveKit-1 / Egress-1 CPU > 95% 또는 packet loss > 5% — 즉시 중단 |

## 3. 도구

| 도구 | 용도 | 설치 |
|---|---|---|
| **livekit-cli load-test** | SFU 부하 (publisher + subscriber 시뮬, simulcast/dynacast 포함) | `brew install livekit-cli` |
| **k6** | web/socket.io 부하 (채팅 메시지, 동접) | `brew install k6` |
| **자동 녹화 검증** | LiveKit createRoom egress 옵션이 자동 트리거 — 클라이언트 connect만 시뮬 | livekit-cli + REST |

운영 서버에 직접 실행 X — 부하 generator는 outbound traffic만 생성, 운영 서버 자원 잡지 않음.

## 4. 시나리오

### 시나리오 A — SFU 단일 룸 50명 (baseline)
- 1 강의 룸 `loadtest-classroom-a`
- 1 publisher (video + audio, simulcast)
- 50 subscriber
- 5분 지속
- **목표**: livekit-1 안정 동작 baseline (CPU/mem/network 측정)

### 시나리오 B — SFU 단일 룸 200명 (한계 검증)
- 1 강의 룸 `loadtest-classroom-b`
- 1 publisher (video + audio, simulcast 3 layers)
- 199 subscriber
- 10분 지속
- **목표**: 단일 강의 한도 200명 안정성 + simulcast 동작 확인
- **기준**: livekit-1 CPU < 80%, packet loss < 1%, subscriber connection success > 95%

### 시나리오 C — SFU 5룸 × 100명 (멀티 강의 분산)
- 5 강의 룸 (`loadtest-room-1` ~ `loadtest-room-5`)
- 각 룸: 1 publisher + 99 subscriber = 100명 × 5 = 500 participants
- 10분 지속
- **목표**: livekit 1대로 500 동접 + 5강의 동시 분산 처리
- **기준**: livekit-1 CPU < 80%, mem < 50%, 모든 룸 정상

### 시나리오 D — Egress 8건 동시 녹화
- 8 강의 룸 (`loadtest-recording-1` ~ `loadtest-recording-8`)
- 각 룸: 1 publisher (video) — egress가 자동 시작 (LiveKit createRoom egress 옵션)
- 5분 지속 → 강의 종료 → S3 업로드 확인
- **목표**: egress-1에서 8건 admission 정상 + 9번째는 큐 대기/실패
- **기준**: 8건 모두 ACTIVE → COMPLETED, 9번째 시작 시 capacity 검증

### 시나리오 E — 24h soak (메모리 leak)
- 시나리오 A (50명 1강의) 24시간 연속
- prometheus에서 livekit-1, egress-1 mem RSS 시계열 관찰
- **목표**: 메모리 누적 증가 없음 (시작/종료 차이 < 200MB)
- **백그라운드**: 본 시나리오는 24h라 별 세션 또는 cron으로 진행

### 시나리오 F — Web 동접 1000 (부수)
- k6: socket.io connect 1000 클라이언트 + 메시지 5 msg/min 평균
- 5분 지속
- **목표**: web-1 (4 OCPU) socket.io adapter + redis 안정성
- **기준**: web-1 CPU < 70%, 메시지 latency p95 < 500ms

## 5. 측정 지표 (prometheus + grafana)

각 시나리오 동안 5초 간격 수집:
- **호스트**: load1/5/15, CPU%, mem%, disk%, network in/out
- **컨테이너**: cpu%, mem RSS (cadvisor)
- **LiveKit**: `livekit_room_total`, `livekit_participant_total`, `livekit_node_packet_loss_total`
- **Egress**: 동시 녹화 수 (livekit_egress_active), egress 컨테이너 CPU
- **Web**: socket.io connections, 메시지 latency (campfire_chat_message_latency_ms)

결과 분석은 admin /monitoring + grafana dashboard.

## 6. 출력물

### 6-1. 결과 보고서
- `docs/loadtest-results-2026-05-08.md` — 각 시나리오 결과 + 발견된 임계값 + 권장 운영 정책

### 6-2. 튜닝 PR (있으면)
- `livekit.yml` `room.max_participants`: 현 200 → 검증 결과에 따라 조정
- `egress-config.yaml` `max_cpu_utilization`: 0.5 → 검증 결과
- `prometheus/rules/campfire.yml` alert 임계 fine-tune
- `docs/RUNBOOK_*` 운영 한도 명시

### 6-3. 운영 정책 문서
- `docs/RUNBOOK_LOAD_LIMITS.md` (신규) — 운영 시 강의 동시성/단일 강의 인원/녹화 동시성 한도

## 7. 부하 generator 코드 (`infra/loadtest/`)

```
infra/loadtest/
├── README.md                       # 실행 가이드
├── livekit-load-a-50p.sh           # 시나리오 A
├── livekit-load-b-200p.sh          # 시나리오 B
├── livekit-load-c-5x100p.sh        # 시나리오 C
├── livekit-load-d-8recording.sh    # 시나리오 D
├── k6-web-1000ccu.js               # 시나리오 F
└── soak-24h.sh                     # 시나리오 E
```

각 스크립트는 livekit-cli 또는 k6 cmd wrapper. token은 운영 LIVEKIT_API_KEY로 자동 생성.

## 8. 마이그레이션 / 롤백

운영 인프라는 변경 없음. 시나리오 종료 후:
- 부하 generator 종료
- LiveKit 룸 자동 정리 (empty_timeout 30s)
- 녹화 mp4 파일 OCI bucket에 8건 (정리는 cutoff 스크립트로 별도)

비상 중단:
- generator script Ctrl+C
- LiveKit-1 / Egress-1 CPU > 95% 시 즉시 중단

## 9. 검증 항목

각 시나리오별:
- [ ] 시작/종료 시점 prometheus screenshot
- [ ] 발견된 한계 (어느 시점부터 packet loss / CPU spike 등)
- [ ] 권장 운영 한도 명시 (예: "200명 강의 단일 가능, 동시 5강의 안전")

## 10. Out of Scope

- 별 staging 환경 — 운영 직접 부하로 갈음
- LiveKit Cloud 비교 — 자가 호스팅 정책
- 다중 region/CDN 부하 — Phase 5+
