# ADR-009: 앱 티어 스케일업 — 8 OCPU + web 복제

- 상태: 채택 (2026-05-27 적용 완료)
- 관련: spec/plan `docs/superpowers/*/2026-05-27-app-tier-scaleup*`, 부하결과 `docs/loadtest-results-2026-05-27.md`, ADR-008(DB 분리)

## 배경

DB를 managed PG(HA)로 분리한 뒤, k6 1000 동접 부하 테스트에서 **메인 호스트(2 OCPU/12GB)가 포화**(load 2.48, connect 10% 실패). web·api·admin·nginx·모니터링 7종이 2코어를 경합. 단일 Node 프로세스는 ~1코어 상한이라 코어 증설만으론 단일 프로세스 처리량이 안 늘어 **인스턴스 복제 동반** 필요.

## 결정

1. 메인 호스트 `VM.Standard.A1.Flex`를 **2→8 OCPU, 12→48GB**로 in-place 증설(reboot).
2. **web×2 레플리카**(stateless SSR) — compose `container_name` 제거 + `deploy.replicas:2`, nginx가 도커 DNS resolver+변수 proxy_pass로 라운드로빈.
3. **api는 ×1 유지** — in-memory 스케줄러 7종(AutoMessage·카메라캡쳐 트리거 등)이 무조건 실행돼 ×2면 중복 발사 + web→api sync 불일치. api 수평확장은 스케줄러 싱글톤화(별도 작업) 선행.
4. LiveKit webhook은 이미 `${app_url}`(nginx) 경유라 web 호스트포트(3000) 제거 안전.

## 근거

- 부하결과상 병목은 단일 프로세스가 아니라 **호스트 코어 부족**(경합) → 코어 증설 + web 복제가 직접 해법.
- managed DB처럼 멀티 호스트 HA는 가용성 문제(별도). 본 결정은 **용량** 해결에 집중(단일 호스트 유지).

## 결과 (검증)

| 지표 | 이전(2코어) | 현재(8코어+web×2) |
|------|------|------|
| connect 실패 | 10% | **0%** |
| connect p95 | 314ms | 77ms |
| load 피크 | 2.48/2코어(포화) | 1.49/8코어(~19%) |

health-check가 레플리카 다중 행을 오판하던 버그도 수정(모든 인스턴스 running 검사 + critical postgres→pgbouncer).

## 비목표 / 후속

- 멀티 호스트 HA + OCI LB(앱 SPOF), 모니터링 off-host, redis HA — 별도.
- api 수평확장(스케줄러 싱글톤화), loadtest VM 분산 정밀 측정.
- terraform state-drift 정리(`uploads_lifecycle`·`boot_volume` import), 구 postgres orphan 제거.

## 롤백

terraform `instance_ocpus/memory` 원복(reboot) + compose `replicas:1`/container_name 복원 + nginx upstream 복원.
