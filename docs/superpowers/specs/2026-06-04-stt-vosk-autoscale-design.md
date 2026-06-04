# STT Vosk 컨테이너 온디맨드 자동 증설 설계

- 작성일: 2026-06-04
- 상태: 구현 완료 (측정·검증 후 STT_AUTOSCALE_ENABLED=true 전환 대기)
- 관련 문서: `docs/stt-pipeline.md`, `docs/stt-multi-speaker.md`
- 관련 코드: `apps/web/src/lib/stt-pool.ts`, `apps/web/src/app/api/v1/stt/*`, `infra/docker/docker-compose.stt.yml`, `infra/nginx/stt.conf`, `infra/terraform-stt/cloud-init-stt.yml`

## 1. 한 줄 요약

슬롯이 부족해지면 STT 호스트에서 Vosk 컨테이너를 자동으로 한 대 더 띄워 연결하고, 한가해지면 안전하게 회수한다. 데이터 플레인(브라우저↔Vosk WSS 직결)은 건드리지 않고 **컨트롤 플레인에서만** 동작한다.

## 2. 배경 / 문제

현재 STT는 정적 구조다. 컨테이너 1개를 늘리려면 ① `docker-compose.stt.yml` 서비스 추가 ② `nginx/stt.conf` upstream/location 추가 ③ `STT_DAGLO_POOL` env 엔트리 추가를 **수동으로 동시에** 해야 한다. 동시 강의가 슬롯(현재 3개)을 넘으면 4번째 강의는 STT를 못 켠다.

목표: **슬롯 부족 시(시나리오 1) 같은 호스트에서 컨테이너를 자동 증설**한다. 노드(인스턴스) 자체의 오토스케일은 범위 밖(부팅이 분 단위라 "요청 즉시" 요구에 부적합).

핵심 제약: 현재 이 스펙(A1.Flex 4vCPU/8GB)에 컨테이너를 몇 개까지, 강의를 몇 개까지 버티는지에 대한 **기준 숫자가 없다.** 그래서 "측정 → 그 숫자로 자동화" 순서로 간다.

## 3. 핵심 결정 요약

| ID | 결정 | 이유 |
|----|------|------|
| D1 | 작업을 **1단계 측정 하니스 + 2단계 자동화**로 분리 | 기준 숫자가 없으므로 측정 후 파라미터화 |
| D2 | 트리거 방식 = **Redis 희망상태 + 호스트 리코실러** | 웹앱에 docker 권한/SSH 불필요, 인바운드 포트 불필요 |
| D3 | 리코실러는 Redis 직접 접근 대신 **Campfire API를 HMAC으로 호출** | 기존 `upload-complete` 콜백과 동일한 보안 모델, STT 호스트에 Redis 권한 불부여 |
| D4 | nginx는 `daglo-1..M`을 **정적으로 미리 등록**, 컨테이너만 lazy start | nginx reload 영구 불필요 |
| D5 | **웜 스페어**(한 컨테이너분 여유) 유지 | 컨테이너 모델 로딩(수 초) 대기를 강의 입장에서 0에 가깝게 |
| D6 | M·S·여유·쿨다운을 전부 **env로 파라미터화** | 측정 결과/운영 판단에 따라 코드수정·재배포 없이 교체 |
| D7 | `STT_AUTOSCALE_ENABLED` 안전 스위치, 초기 **false** | 측정·검증 끝나기 전엔 기존 정적 동작 유지 |

## 4. 용어

- **S = `STT_SLOTS_PER_CONTAINER`**: Vosk 컨테이너 1개가 전사 품질·지연을 깨지 않고 동시에 처리하는 강의(슬롯) 수. 측정값. 초기 3.
- **M = `STT_MAX_CONTAINERS`**: 호스트 1대(4vCPU/8GB)에 띄울 수 있는 컨테이너 수. 측정값. 초기 4.
- 이 호스트의 동시 강의 한계 = **M × S** (초기 4×3 = 12). 이를 넘으면 노드 증설 신호.

## 5. 1단계 — 용량 측정 하니스

목적: M·S의 진짜 값을 뽑는다.

- **위치**: `scripts/stt-loadtest/` (Node, 저장소 스택과 일관)
- **부하 생성기**: 대표 오디오(48kHz raw, 0.5초 청크 — STT 오디오 계약 준수)를 루프 재생하며 Vosk 컨테이너에 동시 WS 연결 N개를 열어 "강의 N개"를 시뮬레이션
- **측정 항목**: 컨테이너별 RAM/CPU(`docker stats`), 전사 응답 지연(청크 전송→결과 수신), 에러율
- **램프 프로토콜**:
  1. 컨테이너 1개에 스트림을 1→2→3…개로 늘려 품질/지연이 깨지는 지점 = **S** 확정
  2. 컨테이너를 1→2→…개로 늘려 호스트가 포화되는 지점 = **M** 확정
- **결과물**: `"4vCPU/8GB = 컨테이너 M개 × 슬롯 S개 = 동시 강의 M×S개"` 기준표 (markdown + 원시 CSV)
- **의존성**: 대표 오디오 샘플(48kHz raw). 기존 픽스처 있으면 재사용, 없으면 짧은 음성 한 토막을 루프.

## 6. 2단계 — 온디맨드 자동 증설

### 6.1 희망 컨테이너 수 계산 (순수 함수)

```
desired_count = clamp(
  ceil( (active_classes + WARM_SPARE_SLOTS) / SLOTS_PER_CONTAINER ),
  min = 1,                 // 베이스 컨테이너 daglo-1은 항상 가동
  max = MAX_CONTAINERS
)
```

- `WARM_SPARE_SLOTS` 기본 = S (한 컨테이너분 여유)
- 효과: 강의가 베이스 용량에 가까워지면 **미리** 다음 컨테이너를 띄워, 신규 강의 입장 시 슬롯이 이미 비어 있음(대기 ≈ 0초)
- 예) S=3, spare=3: 강의 0개→1대 / 강의 3개(베이스 꽉)→`ceil(6/3)`=2대
- **순수 함수로 분리**하여 테이블 기반 단위 테스트 부착

### 6.2 컨트롤 플레인 (Campfire API + Redis)

- `allocateSlot()`(또는 인접 로직)에서 슬롯 할당/회수 후 `active_classes`로 `desired_count`를 계산해 Redis에 기록 (예: `stt:desired-count`)
- 신규 엔드포인트 (둘 다 HMAC, `STT_CALLBACK_SECRET` 패턴 재사용):
  - `GET /api/v1/stt/scale-target` → 호스트가 희망상태 조회. 응답 예: `{ "running": ["daglo-1","daglo-2"] }`
  - `POST /api/v1/stt/scale-status` → 호스트가 실제상태(up/down) 보고. 기존 `stt:status:{dagloId}` 갱신
- 슬롯 배분은 **`status=up`인 컨테이너에만** (기존 health 메커니즘 그대로 활용)

### 6.3 호스트 리코실러 (systemd timer, ~15초)

```
1. GET /api/v1/stt/scale-target (HMAC)        → 희망 running 집합
2. docker ps 와 비교
3. 차이만큼 docker compose start/stop (멱등)
4. 컨테이너 WS 포트 응답 확인되면 → POST /api/v1/stt/scale-status (up/down 보고)
```

- 쿠버네티스 컨트롤러 루프와 동일한 수렴 패턴. 멱등.
- `cloud-init-stt.yml`에 systemd service+timer로 배포 (기존 uploader 타이머 패턴 재사용)

### 6.4 nginx / 포트 사전 등록

- `daglo-1..M`을 포트 `2700..2700+M-1`에 **정적 등록** (`infra/nginx/stt.conf`)
- 컨테이너만 lazy start → **nginx reload 영구 불필요**
- `docker-compose.stt.yml`에 `daglo-1..M` 서비스를 미리 정의(profiles 등으로 기본 미가동), 리코실러가 개별 start/stop

### 6.5 스케일 다운 (안전 우선)

- 여유 용량이 `SCALEDOWN_COOLDOWN_SEC`(기본 600초) 동안 지속될 때만 한 대씩 감축
- **활성 슬롯 0개인 컨테이너만** 중지 (진행 중 강의 절대 중단 없음)
- 베이스(`daglo-1`)는 절대 내리지 않음

### 6.6 천장(M) 도달

- M대 전부 만석이면 용량 소진 응답 → 클라이언트의 **기존 failover 재시도/백오프 로직**이 흡수 (신규 클라 코드 불필요)
- 운영 알림 로그 기록 → "M 상향 / 노드 증설" 신호

## 7. 설정 (신규 env)

| 키 | 기본값 | 의미 |
|----|--------|------|
| `STT_AUTOSCALE_ENABLED` | `false` | 자동 증설 마스터 스위치 (꺼지면 기존 정적 동작) |
| `STT_SLOTS_PER_CONTAINER` | `3` | S — 컨테이너당 동시 강의 |
| `STT_MAX_CONTAINERS` | `4` | M — 호스트당 최대 컨테이너 |
| `STT_WARM_SPARE_SLOTS` | `=S` | 웜 스페어(여유) 슬롯 |
| `STT_SCALEDOWN_COOLDOWN_SEC` | `600` | 스케일다운 쿨다운 |

모두 측정/운영 판단에 따라 코드수정 없이 교체. (예: 측정 결과 컨테이너가 강의 4개를 버티면 `STT_SLOTS_PER_CONTAINER=4`)

## 8. 에러 처리 / 안전성

- 리코실러 멱등 — 시작 실패 시 `status=down` 유지로 배분 대상에서 자동 제외, 다음 틱에 재시도
- scale 엔드포인트 HMAC 인증
- 천장 도달은 기존 failover로 흡수
- 데이터 플레인(브라우저↔Vosk 직결) 무수정 — 음성 트래픽 경로 변화 없음
- `STT_AUTOSCALE_ENABLED=false`면 전 구간 기존 정적 동작과 동일

## 9. 테스트

- **단위**: 6.1 희망수 계산 순수함수 테이블 테스트 (clamp / 스페어 / 경계)
- **단위**: 리코실러 수렴 로직(희망 집합 vs 실제 docker 상태 → start/stop 액션) 테스트
- **단위**: 스케일다운 쿨다운 / "활성 0 컨테이너만 중지" 가드 테스트
- **통합/부하**: 1단계 측정 하니스가 곧 통합 부하 테스트 역할

## 10. 민감 영역 / 주의

- `apps/web/src/lib/stt-pool.ts`의 `allocateSlot()`은 STT 슬롯 풀 핵심. "희망수 계산/기록"을 얹되 기존 sticky affinity·원자적 할당 로직은 보존. (사용자 사전 동의 완료)
- LiveKit 토큰/웹훅, Socket.io room/event, 데이터 플레인은 미수정.
- 인프라 변경 범위: `docker-compose.stt.yml`, `nginx/stt.conf`, `cloud-init-stt.yml`. `deploy.sh`·`.env` 미수정.

## 11. 단계 분할 (구현 순서 제안)

- **Phase 0**: 1단계 측정 하니스 → M·S 기준 숫자 확보
- **Phase 1**: 희망수 계산 순수함수 + 단위 테스트, env 추가
- **Phase 2**: API scale-target/scale-status 엔드포인트 (HMAC)
- **Phase 3**: nginx/docker-compose `daglo-1..M` 사전 등록 + 리코실러(systemd) 배포
- **Phase 4**: 스케일다운 + 천장 알림, `STT_AUTOSCALE_ENABLED` 켜고 검증
