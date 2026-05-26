# 부하 테스트 결과 — 2026-05-27 (DB 분리 후 web/socket.io 1000 동접)

> 목적: managed PG cutover 직후, **앱 티어(2 vCPU 단일 호스트)** 의 1000 동접 capacity 확인.
> 도구: `k6 v2.0.0`, 스크립트 `infra/loadtest/k6-web-1000ccu.js`(socket.io WS connect + ping/pong).
> 대상: 운영 `https://campfire.likelion.net` (저트래픽 윈도우 KST 00:3X).
> 생성기: **로컬 Mac 단일 소스**(주의 — 분산 아님, 아래 caveat).

## 시나리오
30s→100 / 1m→500 / 2m→1000 / 1m hold / 30s→0 (총 5분). connect + engine.io ping/pong만(인증 메시지 전송 제외).

## 결과 (k6)

| 지표 | 값 | 판정 |
|------|-----|------|
| ws_connecting p95 | **314ms** (threshold <1000ms) | ✓ |
| ws_session_duration p95 | 5.31s | ✓ |
| checks 성공률 | **89.92%** (36581/40678) | ⚠ |
| **connect 실패** | **10.07%** (4097/40678) | ⚠ |
| vus_max | 1000 | — |
| data_received | 171 MB (562 kB/s) | — |

## 서버 (1000 동접 부하 중, 메인 호스트 2 vCPU)

| 지표 | 피크 |
|------|------|
| api(Node) CPU | **~49.7%** (단일 프로세스 = 1코어의 ~50%) |
| web CPU | ~39.7% |
| **호스트 load(1m)** | **2.48** (2코어 → 100% 초과, 큐잉 발생) |

100 동접 예비 런: api CPU 7.3%, load 0.1 (무난).

## 해석

- **호스트가 1000 동접에서 포화**: load 2.48(2코어 초과)로 web+api+모니터링이 2코어를 다 소진. **"2 vCPU 경합" 가설 실측 확인.**
- api 단일 프로세스는 연결 자체엔 ~0.5코어로 여유 → **병목은 단일 프로세스가 아니라 호스트 전체 코어 부족**(web·api·모니터링 7종 경합). → 스케일업(코어 증설)이 직접적 레버. 모니터링 off-host 분리도 유효.
- **connect 10% 실패**: 호스트 포화와 시점 상관. 단 아래 caveat로 절대 수치는 보류.

## ⚠️ Caveat (수치 해석 주의)

- **단일 소스(Mac)에서 1000 WS 생성** → 실패 10%에 **클라이언트측 한계(fd/ephemeral port)** 가 섞였을 수 있음. nginx엔 per-IP 연결 제한 없음(서버측 인위 제한은 배제).
- **connect + ping/pong만** 측정 — 실제 사용(인증·메시지 송수신·presence·DB 쿼리)은 훨씬 무거움 → **실 capacity는 이 수치보다 낮음**(보수적 하한).
- 정확한 수치는 **loadtest 생성기 VM(분산 소스) + 인증 메시지 시나리오**로 재측정 권장(`infra/terraform/loadtest_generator.tf`, `docs/runbook/loadtest-generator-vm.md`).

## 결론 / 권고

1. **2 vCPU 호스트는 1000 동접에서 포화** — 스케일업 필요 확인. Ampere A1.Flex라 OCPU 증설 용이.
2. 단일 Node 특성상 **스케일업 + web/api 인스턴스 증설(수평)** 을 함께. 앞단 LB 검토.
3. 정밀 capacity는 **VM 기반 분산 + 메시지 시나리오**로 후속 측정.
4. 부수: 모니터링 스택 off-host 분리(코어 확보), redis HA(SPOF).

테스트 후 서버 정상 복귀(load 0.55, web 307). 실사용자 영향 보고 없음(저트래픽 윈도우).

---

## 스케일업 후 재측정 (같은 날, 8 OCPU/48GB + web×2)

앱 티어 스케일업(`docs/superpowers/specs/2026-05-27-app-tier-scaleup-design.md`) 적용 후 동일 k6 1000 동접 재측정:

| 지표 | 2 OCPU(이전) | **8 OCPU + web×2(현재)** |
|------|------|------|
| connect p95 | 314ms | **77ms** |
| connect 실패율 | 10.07% | **0.00%** (37119/37119 성공) |
| 호스트 load 피크 | 2.48 / 2코어(포화) | **1.49 / 8코어 (~19%)** |
| api CPU 피크 | ~50% | ~33% (1코어) |

**결론**: 스케일업으로 1000 동접 연결 부하를 **0% 실패·대여유(load 19%)** 로 처리. 부하결과가 "2코어 포화" 가설을 정확히 검증했고, 8코어+web 복제로 해소됨. api는 ×1 유지(in-memory 스케줄러 싱글톤 제약)했으나 33%로 여유. 단 connect-only(단일 Mac) caveat 동일 — 메시지 부하 정밀 측정은 loadtest VM 분산으로 후속.
