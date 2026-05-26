# 앱 티어 스케일업 — 수직 증설 + 호스트 내 복제 (1000 동접)

> 작성일: 2026-05-27 · 상태: 설계 승인 대기
> 근거: 부하 테스트 `docs/loadtest-results-2026-05-27.md`(2 vCPU 호스트가 1000 동접에서 load 2.48 포화, connect 10% 실패).
> 선행: DB 분리 완료(`2026-05-26-db-separation-design.md`) — DB는 이미 별도 HA.

## 배경 / 문제

DB를 managed PG(HA)로 분리한 뒤에도 **앱 티어가 2 OCPU/12GB 단일 호스트**에 몰려 있다. 부하 테스트(k6 socket.io 1000 동접) 결과:

- 호스트 load **2.48**(2코어 초과 포화), connect **10% 실패**.
- api(Node) 단일 프로세스는 연결 자체엔 ~0.5코어 → **병목은 단일 프로세스가 아니라 호스트 코어 부족**(web·api·admin·nginx·모니터링 7종이 2코어 경합).
- 단일 Node는 1프로세스가 ~1코어 상한 → 코어만 늘려선 단일 프로세스 처리량이 안 늘어, **인스턴스 복제가 동반돼야** 함.

## 목표 / 비목표

**목표**: 메인 호스트를 **8 OCPU/48GB**로 증설하고 **web/api를 다중 레플리카**로 띄워, 1000 동접 실부하를 단일 호스트에서 여유 있게 처리.

**결정사항(브레인스토밍 확정)**:
1. 범위 = **수직 증설 + 호스트 내 복제**(멀티 호스트 HA 아님).
2. 호스트 = `VM.Standard.A1.Flex` **8 OCPU / 48GB**.
3. 레플리카 = **web×2, api×1(유지), admin×1**.
   - ⚠️ **구현 중 정정(2026-05-27)**: api는 시작 시 in-memory 스케줄러 7종(AutoMessage·카메라캡쳐 트리거·lounge/capture/upload cleanup·voice sync, `apps/api/src/server.ts`)을 무조건 실행 → **api×2면 중복 실행**(AutoMessage·트리거 이중 발사) + web→`/internal/scheduler/sync`가 round-robin으로 한 레플리카에만 도달해 in-memory 상태 불일치. 따라서 **api는 1로 유지**. 부하결과상 api는 1코어의 ~50%(연결 기준)라 단일로 1000 동접 연결 수용 가능. **api 수평확장은 스케줄러 싱글톤화(리더 선출/redis 락)가 선행돼야 하는 별도 작업.** web(stateless SSR)만 복제.

**비목표(YAGNI / 별도 spec)**:
- 멀티 호스트 HA + OCI Load Balancer(가용성·앱 SPOF 해소) — 별도.
- 모니터링 스택 off-host 분리(8코어면 당장 불필요) — 별도.
- redis HA(SPOF) — 별도.

## 아키텍처

```
[현재]  2 OCPU/12GB 호스트: web×1·api×1·admin×1·nginx·redis·pgbouncer·모니터링7
[목표]  8 OCPU/48GB 호스트:
          nginx ──(resolver+round-robin)── web×2 (:3000)
          nginx ─────────────────────────  api×1 (:3001)  ← Socket.io(redis 어댑터) + in-memory 스케줄러(싱글톤)
          admin×1 · redis · pgbouncer · 모니터링7
```

## 컴포넌트 / 변경

### 1. 수직 증설 (terraform)
- `infra/terraform/variables.tf` 기본값: `instance_ocpus 2→8`, `instance_memory_gb 12→48`. tfvars로 override 가능.
- shape `VM.Standard.A1.Flex` 유지.
- ⚠️ OCPU/memory 변경은 OCI에서 **인스턴스 재시작**(수 분 다운타임) → 점검 윈도우.

### 2. web 다중 레플리카 (docker-compose.prod.yml)
- **web** 서비스만 **`container_name` 제거** + `deploy: { replicas: 2 }` + healthcheck. 도커 임베디드 DNS가 서비스명 `web`을 레플리카 IP들로 round-robin.
- **api·admin은 container_name 유지(단일)** — api는 in-memory 스케줄러 싱글톤 제약(위 정정).
- web healthcheck: `wget -q -O- http://localhost:3000/ ` (서버 응답 확인; /는 307→login이라도 응답=정상).

### 3. nginx 내부 LB (infra/nginx/nginx.conf)
- **web upstream만** 고정 컨테이너명(`campfire-web`)에서 **서비스명 + resolver**로(레플리카 LB):
  ```
  resolver 127.0.0.11 valid=10s ipv6=off;   # 도커 임베디드 DNS
  set $web_backend web:3000;   proxy_pass http://$web_backend;   # 매 요청 재해석 → 레플리카 분산
  ```
- **api upstream은 `campfire-api:3001` 유지**(api 단일, container_name 보존).

### 4. LiveKit webhook 포트 처리 (까다로운 지점)
- 현재 web가 호스트에 `127.0.0.1:3000`(또는 `WEB_PRIVATE_BIND:3000`)을 바인딩 — 별 호스트 livekit-1이 web의 `/api/v1/livekit/webhook`을 직접 호출하기 위함.
- **레플리카 시 호스트 포트 충돌** → web의 직접 호스트 포트 바인딩 제거하고, **webhook을 nginx 경유**로 전환:
  - livekit-1 webhook 대상 URL을 `https://<도메인 또는 private>/api/v1/livekit/webhook`(nginx) 로.
  - nginx는 이미 web을 프록시하므로 해당 location이 web upstream(레플리카 LB)으로 가도록 확인/추가.
  - livekit 측 webhook 설정(livekit.yml / 분리 호스트 env)도 새 URL로 갱신 필요.

### 5. container_name 의존 제거 영향
- `deploy.sh` health check, `docker stats`, pre-deploy.sh 등에서 `campfire-web`/`campfire-api` 이름 참조 지점 → 서비스명 기반/레플리카 인지로 조정(예: `docker compose ps web`).
- 마이그레이션 단계는 이미 managed PG 직결이라 무관.

## 데이터 흐름 / 동시성

- **web(SSR)**: stateless → 레플리카 무관.
- **api(Socket.io)**: **redis 어댑터**로 멀티 인스턴스 pub/sub 동작 → 레플리카 안전. 같은 사용자의 재연결이 다른 api 레플리카로 가도 redis 통해 일관.
  - ⚠️ **plan 착수 전 필수 확인**: api 코드가 실제로 `@socket.io/redis-adapter`를 활성화하고 있는지(REDIS_URL 사용). 이 전제가 깨지면 멀티 인스턴스 시 메시지 유실 → 전체 복제 접근의 핵심 의존. (CLAUDE.md 스택엔 "Socket.io 4.x + Redis Adapter"로 명시돼 있으나 코드 확인 필요.) sticky session 없이 round-robin이므로 어댑터 필수.
- **pgbouncer/managed PG**: 레플리카가 늘어도 PgBouncer가 커넥션 멀티플렉싱 → managed PG 커넥션 폭발 없음.

## 검증 (DoD)

1. resize 후 호스트 `nproc=8`, 메모리 48GB 확인. 전 서비스 health 통과.
2. 레플리카 기동(web 2 / api 2) + nginx round-robin 분산 확인(요청이 여러 레플리카로).
3. LiveKit webhook 정상 수신(nginx 경유) — 녹화 자동 시작 등 기존 동작 회귀 없음.
4. **k6 1000 동접 재측정** → connect 실패율↓·load 여유 확인(이전 2.48 → 충분히 하회). 가능하면 loadtest VM(분산 소스)로 정밀 재측정.
5. 기능 스모크: 로그인·채팅 송수신·영상 입장.

## 리스크 / 롤백

| 리스크 | 대응 |
|--------|------|
| resize 다운타임 | 점검 윈도우. |
| webhook URL 전환 누락 → 녹화 안 됨 | 배포 후 webhook 수신 검증(검증 3). 실패 시 단일 web 임시 복귀. |
| container_name 참조 깨짐 | deploy.sh 검증 단계에서 조기 감지, 서비스명 기반으로 수정. |
| 레플리카 포트/리소스 경합 | 8코어 헤드룸 + (선택)리소스 제한. |

롤백: terraform `instance_ocpus/memory` 원복 + compose replicas 1 + nginx 원복. `deploy.sh`·nginx·compose는 Review Gate → 변경 시 승인·검증 동반.

## 영향 파일

- `infra/terraform/variables.tf`(+tfvars): OCPU/memory.
- `infra/docker/docker-compose.prod.yml`: web/api replicas, container_name 제거, healthcheck, 포트 바인딩 정리.
- `infra/nginx/nginx.conf`: resolver + 변수 업스트림(web/api), webhook location.
- `infra/deploy.sh`: container_name 의존 health/stats 조정.
- (분리 호스트) livekit webhook URL 설정.
- 신규 ADR: `docs/adr/009-app-tier-scaleup.md`.
