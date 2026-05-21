# 10. 부하테스트 — 검증 방법론 결정 근거

## TL;DR (요약)

본 문서는 Jitsi → LiveKit 전환에 따른 SFU(=Jitsi 시절의 JVB) 부하 검증을 진행함에 있어, **Selenium 기반 실 브라우저 테스트가 아닌 `lk perf load-test`(LiveKit 공식 부하 도구)를 사용하는 근거**를 정리합니다.

본 검증의 목적인 **SFU capacity 한계점 측정**과 **실 사용자 경험 검증**을 가장 효율적으로 달성할 도구 조합을 검토한 결과, 다음 구성을 제안드립니다:

1. **SFU 부하 측정**은 LiveKit 공식 도구인 `lk perf load-test`가 가장 효율적입니다. SFU는 표준 WebRTC(RTP) 위에서 동작하므로 패킷 출처(Chrome / Go SDK)에 관계없이 동일한 부하가 발생하며, 1대의 generator VM으로 1000명까지 시뮬 가능합니다.
2. **Selenium 기반 검증은 회귀 자동화 영역에서 분명한 강점을 가지며**, 500~1000명 규모의 최대 부하 시뮬에는 10~50대 Grid 구축이 필요해 본 Phase 1 검증 범위에서는 효율 측면에서 lk가 더 적합합니다.
3. **사용자 경험 검증은 운영자의 manual E2E**(부하 도중 룸 직접 입장 + 시각 확인)로 충분히 커버 가능하다고 판단됩니다.

---

## 1. 배경

기존 Jitsi 기반 서비스를 LiveKit으로 전환 중이며, 운영 capacity 검증이 필요한 상황.

- 운영 가정: 클래스당 50~100명, 피크 동시 클래스 10개, 피크 동접 500~1000명 (여유 1200)
- 운영 요구사항: 모든 사용자 카메라 강제 ON
- 기존 Jitsi 환경에서는 200명 1룸 / 300명 멀티룸까지 검증 완료 (44 시나리오 + 위험 시나리오 3건)

> **본 검증의 목표 범위**: 운영 피크 가정인 **500~1000명** 구간을 기준으로, 단계별 ramp(250 → 500 → 750 → 1000)로 **livekit-1 capacity의 한계점을 발견**하는 것이 목적입니다. "반드시 1000명을 견뎌야 한다"는 목표 검증이 아니라, **"우리 스펙에서 안정적으로 수용 가능한 최대 인원이 몇 명인지"를 측정하는 것**이 본 검증의 핵심입니다. 1000명은 운영 상한 가정일 뿐, 필수 검증 기준이 아닙니다.

---

## 2. JVB와 LiveKit SFU의 관계

| Jitsi 구성요소 | LiveKit 구성요소 | 역할 |
|---|---|---|
| **JVB** (Jitsi VideoBridge) | **livekit-server** (SFU) | WebRTC SFU — 미디어 forwarding |
| Jicofo | LiveKit Signaling | 컨퍼런스 관리 |
| Meet (frontend) | LiveKit Components | 클라이언트 UI |

→ JVB와 LiveKit의 SFU는 **동등한 개념**. 둘 다 WebRTC SFU(Selective Forwarding Unit) 구현체이며, 클라이언트로부터 RTP 패킷을 받아 다른 참여자에게 전달하는 역할.

따라서 **"JVB CPU 측정"과 "LiveKit SFU CPU 측정"은 본질적으로 동일한 측정**입니다.

### 2.1. WebRTC 서비스에서 SFU가 부하의 핵심인 이유

WebRTC 기반 화상 서비스는 여러 컴포넌트로 구성되며, 각 컴포넌트의 부하 특성이 다릅니다:

| 컴포넌트 | 역할 | 부하 특성 | 부하 테스트 필요성 |
|---|---|---|---|
| Signaling 서버 | 연결 수립, 룸 관리 | 연결 시점에만 사용. 이후 idle | 낮음 |
| STUN 서버 | NAT 탐색 | stateless, 매우 가벼움 | 낮음 |
| TURN 서버 | NAT 우회 | 미디어 트래픽의 ~20% 미만만 경유 | 중간 |
| **SFU** (livekit-server / JVB) | **모든 오디오/비디오 packet forwarding** | **publisher × subscriber × 비트레이트로 선형 증가. 미디어의 100% 통과** | **매우 높음** ⭐ |
| Recording / Egress | 녹화/스트리밍 | 활성 시에만 부하 발생. 독립된 capacity | 중간 (별도 검증) |
| API 서버 (Next.js) | 토큰 발급, 룸 생성 | 입장 시점에만 호출. 초당 수십 건 수준 | 낮음 |

**대략적인 부하 대비 계산 (피크 1000명 카메라 ON 가정)**:

- SFU 미디어 트래픽: ~500 Mbps 지속 (1000명 × 500 kbps)
- 시그널링: ~1 Mbps (연결 시점 burst, 이후 거의 0)
- API: ~10 req/s (토큰 발급, 룸 생성)
- TURN: 전체 트래픽의 ~10~20%만 경유 (나머지는 SFU 직접 연결)

→ **SFU가 미디어 트래픽의 대부분(수치적으로 95~99%)을 처리**하며, 다른 컴포넌트는 부하 분담 비중이 상대적으로 매우 작습니다. 이는 Jitsi, LiveKit, Mediasoup 등 모든 SFU 계열에서 동일하게 관찰되는 패턴입니다.

### 2.2. SFU 전용 부하 도구가 등장한 배경

일반적인 HTTP/socket 부하 도구(k6, Locust 등)로는 WebRTC SFU 부하 측정이 구조적으로 어렵습니다:

- WebRTC 미디어는 **UDP 기반 SRTP** + simulcast, NACK, RTCP feedback 등 고유 프로토콜 사용
- SFU의 입력단은 **RTCPeerConnection (UDP)**으로만 받음 — HTTP 요청으로 시뮬 불가
- 따라서 SFU 부하 측정에는 **WebRTC 클라이언트를 시뮬할 수 있는 전용 도구**가 필요합니다.

이러한 이유로 SFU 구현체들은 모두 자체 부하 도구를 개발/공개해두었습니다:

| SFU | 전용 부하 도구 |
|---|---|
| **LiveKit** | `lk perf load-test` (Go SDK 기반, 본 검증에서 사용) |
| **Jitsi** | `jvb-perf-test` (Bridge 부하 전용), `jitsi-meet-torture` (selenium 기반, 회귀 검증용) |
| **Mediasoup** | `mediasoup-loadtest` |
| **Janus** | `janus-perf` |
| **Pion** | 자체 stress test 스크립트 |

다시 말해, **모든 SFU 구현체가 자체 전용 부하 도구를 제공하는 이유 자체가 'SFU 부하가 서비스 capacity의 핵심'**이라는 업계 합의를 반영합니다.

### 2.3. 본 검증 범위 결정 근거

위 SFU 부하 비중(95~99%)을 기반으로, 본 Phase 1에서는 다음 범위로 검증을 집중합니다:

- **메인 검증 대상**: SFU (livekit-server) — 부하의 거의 전부가 집중되는 컴포넌트
- **부수 모니터링으로 갈음**: 시그널링/API/TURN — Grafana 패널로 평시 모니터링
- **별도 검증**: Recording/Egress — 동시 녹화 시나리오로 독립 검증 (Sprint 3에서 일부 완료)

다른 컴포넌트도 물론 검증 대상이지만, 부하 하중 수준이 매우 다르기 때문에 별도 전용 부하 테스트보다는 **평시 메트릭 모니터링**으로 충분히 소화 가능하다고 판단됩니다. 이는 Jitsi 운영 시절 JVB CPU를 주요 capacity 지표로 삼은 것과 같은 맥락입니다.

---

## 3. 검증 목적 분리

본 부하 테스트의 목적은 다음 2가지로 명확히 분리됩니다.

### 목적 A: SFU 서버 capacity 한계점 측정
- "livekit-1이 운영 피크(500~1000명) 카메라 ON 부하를 **어디까지** 견디는가?" — 특정 수치 검증이 아니라 **capacity 한계점 발견**
- 측정 지표: CPU, 메모리, RTT, 패킷 손실, NACK, bandwidth
- **이것이 `lk perf load-test`의 영역**

### 목적 B: 실제 사용자 경험 검증
- "부하 도중 사용자가 정상적으로 강의를 수강할 수 있는가?"
- 측정 지표: 영상 끊김, 오디오 sync, FPS, UI 반응성
- 자동화 시 Selenium/Playwright 영역. **본 Phase 1에서는 운영자의 manual E2E로 동등한 검증이 가능하다고 판단**

---

## 4. 부하 측정 도구 비교 — Selenium vs `lk perf load-test`

두 도구는 각각 다른 강점을 가지며, 본 §4에서는 본 검증의 목적(SFU capacity 한계점 측정)에 비추어 두 접근의 trade-off를 정리합니다.

### 4.1. RTP 동등성 — 어떤 클라이언트로도 동일한 부하 발생

SFU는 표준 WebRTC 프로토콜(RTP/SRTP/RTCP) 위에서 동작합니다. SFU 입장에서 처리하는 것은:

- 같은 코덱 (VP8/H264)
- 같은 비트레이트
- 같은 simulcast layer
- 같은 패킷 페이로드

이러한 패킷이 Chrome에서 왔든, Go pion에서 왔든, Node.js wrtc에서 왔든 **SFU는 구별하지 않습니다**. 즉:

> Chrome 1000개로 생성한 부하 == lk Go SDK 1000개로 생성한 부하 (SFU 입장에서 동일)

따라서 SFU CPU/메모리/대역폭 측정 목적이라면 Go SDK 기반 봇으로도 Chrome과 동일한 SFU 부하를 재현할 수 있어, 도구 선택의 유연성이 큽니다.

### 4.2. 스케일링 특성 비교 — 500~1000명 규모에서의 운영 부담

> **전제**: 본 검증에서는 부하 generator를 측정 대상(livekit-1)과 **별도 서버**에 둘 예정이므로, '같은 머신에서 측정 오염(self-contamination)이 발생한다'는 논거는 적용되지 않습니다. 본 섹션은 분리된 환경에서도 여전히 유효한 한계만 다룹니다.

Chrome은 무겁기 때문에 **1대의 별도 서버에 1000개를 띄우는 것이 물리적으로 불가능**합니다:

- Chrome 1개당 RAM 300~500 MB (≒ 1000개 = **300~500 GB RAM 필요**)
- Chrome 1개당 CPU 부분 사용 (인코딩, 렌더링)
- 단일 머신 RAM 한계로 **1대당 동시 시뮬 가능 인원: 20~50명**

→ 1000명 시뮬을 위해서는 **20~50대 머신의 Selenium Grid**가 필요하며, Grid Hub + Node 조정, 부하 분배 로직, 노드 간 동기화 복잡도가 발생합니다.

반면 `lk perf load-test`는 1 publisher당 RAM ~5~20 MB로 가벼워 **1대에 1000 publisher 시뮬이 가능**합니다 (OCI Always Free A1.Flex 4 OCPU/24 GB 단일 인스턴스로 충분).

| 항목 | Selenium (별도 grid) | lk perf load-test |
|---|---|---|
| 1대당 시뮬 가능 인원 | 20~50명 | 1000명+ |
| 1000명 시뮬 필요 머신 수 | **20~50대 Grid** | **1대** (OCI Always Free) |
| 클러스터 조정 | Selenium Grid Hub+Node | 없음 |
| 셋업 시간 | 1~2주 | 30분 |

→ Selenium은 별도 서버에 띄워도 단일 머신 한계 때문에 클러스터 구축이 필요하며, 본 검증의 시간/비용 제약 안에서는 lk 대비 효율이 낮은 측면이 있습니다.

### 4.3. 비용·시간 효율 비교

| 항목 | Chrome 1000개 | lk 1000 publisher |
|---|---|---|
| RAM | **300~500 GB** | 약 10~20 GB |
| CPU | **다수의 16-core 머신** | 4 OCPU 1대 |
| 클러스터 | Selenium Grid 또는 BrowserStack 등 | 단일 VM |
| 셋업 시간 | 1~2주 (그리드 구축) | 30분 (lk CLI 설치) |
| 비용 | BrowserStack 동시 100~200 세션 한계, 시간당 $1000+ | **OCI Always Free A1.Flex 4 OCPU/24 GB로 비용 0** |

특히 OCI Always Free A1.Flex 1대로 1000 publisher 시뮬이 충분히 가능하다는 점에서, 본 Phase 1 부하 측정에 한해서는 비용 효율 측면에서 lk가 더 적합한 것으로 판단됩니다.

---

## 5. 업계 참고 사례

WebRTC SFU 운영사들이 부하 측정에 주로 사용하는 방식을 참고로 정리했습니다:

| 회사 | 부하 측정 방식 |
|---|---|
| **LiveKit** (공식) | `lk perf load-test` (Go SDK 기반 자체 bot) |
| **Zoom** | 내부 자체 SDK 기반 simulated client |
| **Discord** | Voice infrastructure 자체 bot |
| **Whereby** | WebRTC 자체 load tester |
| **Daily.co** | 자체 SDK bot |
| **Jitsi (참고)** | jitsi-meet-torture (selenium 기반)와 jvb-perf-test (자체 bot) 병행. 후자가 capacity 측정에 권장 |

특히 LiveKit 공식 벤치마크 자료의 모든 데이터(150 publisher × 150 subscriber CPU 85% 등)는 모두 `lk perf load-test`로 측정되었습니다.

---

## 6. 그렇다면 실제 사용자 경험은 어떻게 검증하는가

본 검증에서는 **운영자 본인의 manual E2E 검증**으로 대체합니다.

### 6.1. Manual E2E 방식

부하 테스트 도중 운영자가 직접 브라우저로 룸에 입장하여 시각·청각으로 확인합니다.

**준비 (이미 완료)**:

- 운영 DB에 `loadtest-1` ~ `loadtest-10` 클래스 사전 등록 (`prisma/seed-loadtest-classes.ts`)
- 운영자 본인 계정을 10개 클래스에 MANAGER 권한으로 enrollment
- 룸 명명 규칙: `class-{classId}` → URL `/c/loadtest-N/video`

**실행 구도**:

```
[generator VM]              [livekit-1]              [운영자 본인 브라우저]
 lk perf load-test  ────→   SFU 부하         ←────   https://152.70.246.166/c/loadtest-1/video
 (1000 publisher 시뮬)       측정 대상                ~ /c/loadtest-10/video 순회
                                                       영상/오디오/UX 시각 확인
```

### 6.2. Manual E2E가 충분한 근거

1. **모든 사용자 경험은 동일** — 1000명 부하 도중 운영자가 보는 화면과 다른 사용자가 보는 화면은 기술적으로 동일. SFU 입장에서 차별 없음.
2. **사람 눈이 자동화보다 정확** — 영상 끊김, 오디오 sync, FPS 저하, UI 깨짐 등은 인간 시각 검증이 압도적으로 정확.
3. **재현 가능성 부담 없음** — 매번 부하 테스트 시 같은 방식으로 확인 가능.
4. **셋업 완료** — 위 사전 작업(클래스+enrollment)이 정확히 이 목적을 위한 것.

### 6.3. Manual E2E 체크리스트 (정량화)

부하 테스트 도중 운영자가 각 룸에서 확인할 항목:

- [ ] 50개 비디오 타일이 모두 표시되는가
- [ ] 영상 끊김 없음 (5초 이상 정지 없음)
- [ ] 본인 마이크 ON 시 다른 디바이스에서 들리는가
- [ ] 채팅 메시지 송수신 정상
- [ ] 페이지 전환/네비게이션 반응성 정상 (3초 이내)
- [ ] 부하 시점 스크린샷 (보고서 첨부용)

---

## 7. 검증 시나리오

### 7.1. 부하 ramp 단계

| 단계 | 시나리오 | 총 인원 | 지속 시간 |
|---|---|---|---|
| 1 | 5룸 × 50명 | 250 | 10분 |
| 2 | 10룸 × 50명 | 500 | 15분 |
| 3 | 15룸 × 50명 | 750 | 15분 |
| 4 | **20룸 × 50명 (본 측정)** | **1000** | **1시간** |
| 5 (선택) | 24h soak | 500~1000 | 24시간 |

각 단계 종료 후 livekit-1 CPU/RTT/loss 임계 도달 여부 확인. **70% CPU 초과 단계가 운영 권장 상한**.

### 7.2. 측정 메트릭 (Grafana)

| 메트릭 | LiveKit Prometheus | 임계 |
|---|---|---|
| SFU CPU | `process_cpu_seconds_total` | 70% 경고 |
| 메모리 | `process_resident_memory_bytes` | 8 GB 경고 |
| RTT | `livekit_rtt_ms` (histogram, p95) | 150 ms 경고 |
| Packet Loss | `livekit_packet_loss_percent` (p95) | 1% 경고 |
| NACK rate | `livekit_nack_total` | 100/s 경고 |
| Quality Score | `livekit_quality_score` (p10) | 4 미만 경고 |
| 활성 룸/참여자 | `livekit_room_total`, `livekit_participant_total` | — |
| Goroutines (누수) | `go_goroutines` | 단조 증가 시 경고 |
| Open FDs | `process_open_fds` | 50000 경고 |

대시보드: `https://152.70.246.166/grafana/d/livekit-cluster` (17개 패널, Jitsi 리포트 형식과 동등)

---

## 8. 정리

| 검증 영역 | 방법 | 도구 |
|---|---|---|
| SFU 서버 capacity (한계점 측정) | 500~1000 publisher 단계별 부하 시뮬 | `lk perf load-test` (외부 VM 1대) |
| 실제 사용자 경험 | 운영자 manual 시각 확인 | 브라우저 탭 순회 (`/c/loadtest-N/video`) |
| 시계열 메트릭 분석 | Prometheus + Grafana | 17개 패널 livekit-cluster 대시보드 |
| 1시간 결과 추출 | PromQL `_over_time` | Grafana annotation으로 구간 마킹 |

본 방식으로 **Jitsi 시절의 JVB 부하 검증 리포트와 동등한 수준의 분석**이 가능하며, lk + manual E2E 조합으로 Phase 1 capacity 검증을 충분히 수행할 수 있습니다.

---

## 9. [추가 보강 필요] 사용자별 네트워크/대역폭 상태 가시화

### 10.1. 배경

운영자 manual E2E(§6)는 **운영자 본인 환경**에서 본 사용자 경험을 검증합니다. 그러나 실제 사용자는 다음 변수를 가집니다:

- **네트워크**: 광랜 vs 모바일 셀룰러, 회사 NAT vs 가정용 라우터, 패킷 손실율
- **하드웨어**: CPU 성능 (비디오 디코딩 능력), GPU 가속 지원 여부
- **지리적 위치**: 한국 vs 해외, 모바일 캐리어별 RTT
- **백그라운드 자원**: 다른 앱 실행으로 인한 CPU/RAM 압박

→ 운영자 한 명의 시각 확인만으로는 **실 사용자의 실제 경험을 보장할 수 없습니다**. 추가적으로 각 사용자의 네트워크/대역폭 상태를 실시간 가시화하는 기능이 필요합니다.

### 10.2. LiveKit이 제공하는 기능

**LiveKit은 풍부한 per-participant 메트릭/API를 모두 제공합니다.**

#### 10.2.1. 클라이언트 측 (자기 자신의 상태)

- `Participant.connectionQuality` — 4단계 enum (Excellent / Good / Poor / Lost)
- `Room.getStats()` — WebRTC RTCStatsReport 원본 (송수신 비트레이트, 패킷 손실율, RTT, jitter, 해상도, FPS)
- `TrackPublication.bitrate` — 트랙별 송수신 비트레이트
- `@livekit/components-react` 훅: `useConnectionQualityIndicator()`, `useTrackVolume()`

#### 10.2.2. 서버 측 (모든 참가자의 상태)

```ts
import { RoomServiceClient } from 'livekit-server-sdk';
const rs = new RoomServiceClient(livekitHost, apiKey, apiSecret);
const participants = await rs.listParticipants(roomName);
// → 각 participant.connectionQuality 확인
```

LiveKit Webhooks: `participant_connection_quality_changed` 이벤트 수신 가능.

#### 10.2.3. Prometheus 집계 메트릭

- `livekit_quality_score` (histogram, p10/p50/p99)
- `livekit_rtt_ms` (histogram)
- `livekit_packet_loss_percent` (histogram)
- `livekit_jitter_us` (histogram)

### 10.3. 우리 코드의 현황 (Gap 분석)

| 영역 | 현재 상태 |
|---|---|
| `livekit-client` SDK 설치 | ✅ |
| `useConnectionQualityIndicator` 사용 | ✅ `VideoRoom.tsx`, `ParticipantsPanel.tsx` |
| 4단계 ConnectionDot UI | ✅ 구현됨 |
| Poor 상태 진입 시 toast 알림 | ✅ |
| Prometheus histogram 패널 (Grafana) | ✅ 오늘 추가 |
| **세부 stats (비트레이트/RTT/loss/FPS) UI** | ❌ **미구현** |
| **매니저용 참가자 품질 모니터링 패널** | ❌ **미구현** |
| **사용자별 stats 시계열 그래프** | ❌ **미구현** |

### 10.4. 추가해야 할 기능

#### 10.4.1. 사용자 측 — 자기 본인 상태 확인 UI

| 표시 항목 | 위치 | 데이터 소스 |
|---|---|---|
| 연결 품질 indicator | 화면 상단 (구현됨) | `useConnectionQualityIndicator()` |
| 다운로드/업로드 비트레이트 | hover 툴팁 | `Room.getStats()` (1초 폴링) |
| 패킷 손실율 (%) | 툴팁 | RTCStatsReport |
| RTT | 툴팁 | `livekit_rtt_ms` |
| FPS / 해상도 | 툴팁 | RTCStatsReport |

#### 10.4.2. 운영자 측 — 매니저 전용 모니터링 패널

- 참가자 목록 테이블 (룸 내 모든 참가자 + 연결 품질 + 비트레이트 + RTT)
- 품질 저하 알림 (Poor 진입 즉시)
- 개별 참가자 마지막 60초 stats 그래프
- 룸 전체 참가자 중 Excellent/Good/Poor/Lost 비율

#### 10.4.3. 구현 우선순위

| 우선순위 | 기능 | 작업량 |
|---|---|---|
| **P1 (즉시)** | 사용자 본인 비트레이트/RTT 툴팁 | 1일 |
| **P2 (다음 스프린트)** | 매니저용 참가자 모니터링 패널 | 2일 |
| **P3 (Phase 2)** | 품질 저하 알림 + 시계열 그래프 | 3일 |

### 10.5. 부하 테스트 검증에 미치는 영향

1. 부하 도중 운영자 시각 확인이 정량화됨 (수치 보고 가능).
2. 사용자 측 디버깅 가능 — "끊긴다" 신고 시 본인 stats 즉시 확인.
3. 운영 정책 객관화 — "참가자 30% 이상 Poor 시 노드 증설" 자동 임계 정의.
4. 다양한 사용자 환경 검증 — 실 운영 중에도 환경 다양성 추적.

### 10.6. 결론

✅ **LiveKit은 per-participant 네트워크 상태 측정을 위한 모든 API/메트릭을 제공**.

⚠️ **다만 우리 현재 코드는 4단계 ConnectionDot까지만 구현되어 있고, 세부 stats UI와 매니저용 모니터링 패널이 없음**.

→ Phase 1 부하 테스트와 병행하여 **사용자 본인 stats 툴팁 (P1)**은 즉시 추가 권장. 매니저용 전체 모니터링 패널 (P2)은 부하 테스트 결과 분석과 함께 다음 스프린트.

---

## 참고 자료

- LiveKit 공식 벤치마크: https://docs.livekit.io/transport/self-hosting/benchmark.md
- LiveKit Prometheus 메트릭: livekit-1 :6789/metrics (운영 내부)
- Sprint 3 부하 결과: `docs/loadtest-results-2026-05-08.md` (강사 1명 카메라 패턴 검증)
- 본 검증 핸드오프: `docs/loadtest-handoff-2026-05-20.md`
- 외부 generator VM 셋업: `docs/runbook/loadtest-generator-vm.md`
- LiveKit 분산 capacity 가이드: https://docs.livekit.io/transport/self-hosting/distributed.md

---

*작성: 2026-05-21 / Phase 1 부하 검증 방법론 결정*
