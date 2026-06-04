# 핸드오프: 화면공유 녹화(egress) capacity 측정

> 작성 2026-06-04. **다른 세션/에이전트가 이어받아 "화면공유 녹화를 실제로 몇 건까지 버티는지" 측정**하기 위한 자기완결 문서.
> 이 작업의 본질 = **egress 호스트의 동시 녹화 한계 실측 + 증설(호스트 추가) vs config 튜닝 판단.**

## 0. 배경 (꼭 먼저 읽기)

- 녹화 = **RoomComposite egress**. `apps/web/src/lib/recording-egress.ts:91` → `startRoomCompositeEgress(roomName, output, { layout: 'speaker' })`.
  - headless Chrome가 녹화 전용 참가자로 방 입장 → **speaker 레이아웃**(화면공유/활성화자 크게 + 나머지 썸네일) 합성 → mp4 인코딩 → OCI 버킷.
  - 트리거: webhook `track_published`(CAMERA 또는 SCREEN_SHARE) + 룸명 `class-{classId}` + 그 Class `lectureOpen=true` + `recording.enabled` ON.
- **"8건 capacity"는 하드 cap이 아님.** 어드민 표시용 상수(`RECORDING_CAPACITY_PER_EGRESS_HOST=8`) + 안내 문구일 뿐. 큐/5분 timeout 로직은 **미구현**(ADR 계획만). 진짜 게이트는 **egress의 CPU 기반 admission**:
  - `infra/terraform/cloud-init-egress.yml`: `max_cpu_utilization: 0.5`, `room_composite_cpu_cost: 1.5` → 산출 `24 OCPU × 0.5 / 1.5 = 8`.
  - egress 호스트 CPU가 50% 넘으면 새 녹화 요청 **거부 → 즉시 FAILED**(우아한 큐 없음).
- **녹화는 CPU 바운드** (라이브 SFU의 대역폭 바운드와 반대 — `docs/livekit-capacity-bottleneck.md` §4). RoomComposite 1건 = 2~6 CPU(LiveKit 공식).
- egress 호스트: `instance-prod-campfire-egress-1`, A1.Flex **24 OCPU/32GB**, pub `146.56.163.144` / priv `10.0.1.136`.

## 1. 핵심 제약 — 화면공유 소스는 사람이 틀어야 함

`lk perf load-test`는 **카메라 소스만** publish함 — `screen_share` 소스로는 못 띄움. 그래서:
- **녹화 1건의 진짜 무게(화면공유 합성)는 실제 브라우저로 화면공유해야 정확**. 봇으로는 카메라 합성까지만.
- 단 **트리거·CPU 부하 자체는 카메라로도 충분** → capacity 램프엔 봇 카메라 룸으로 OK. 화면공유 인코딩 비용은 1건을 실브라우저로 따로 가늠해 보정.

## 2. 준비물 (이미 만들어둠, 같은 폴더)

- `gen-media.sh` — 봇 학생 시뮬 영상 생성(ffmpeg, 색 다른 .ivf + talker.ogg). `brew install ffmpeg` 필요.
- `ab-students.sh` — `class-{CLASS}` 룸에 학생 N명 투입(`--talker`로 말하는 학생). 강사는 실브라우저.
- `README.md` — A/B(강사 포커스 정확성) 절차. **이 핸드오프는 그 다음 단계인 capacity 측정.**
- `.env.loadtest`(상위 폴더) — `LIVEKIT_URL=wss://campfire.likelion.net/livekit/`, `LIVEKIT_API_KEY/SECRET` 채워져 있음.
- loadtest 클래스 seed: `prisma/seed-loadtest-classes.ts` (`loadtest-1..N`). 강의 열기는 `/c/loadtest-N/video` 접속 후 수동.

## 3. 측정 절차

### STEP A — 단일 녹화 1건의 실제 무게 (화면공유 포함)
1. `recording.enabled` ON 확인(admin 설정).
2. `/c/loadtest-1/video` 접속 → 강의 열기 + **실제 화면공유 ON**.
3. (선택) `./ab-students.sh --duration 180`로 학생 썸네일 추가.
4. egress 호스트 CPU 관측:
   ```bash
   ssh ubuntu@146.56.163.144 'docker stats --no-stream campfire-egress'
   # 또는 Grafana / prometheus 'rate(container_cpu_usage...)' egress-1
   ```
5. **기록**: 녹화 1건(화면공유)이 egress CPU 몇 %를 먹나 → 이게 진짜 `room_composite_cpu_cost`의 실측 근사.

### STEP B — 동시 녹화 램프 (한계 탐색)
화면공유를 8~16개 방에 사람이 동시에 틀 순 없으니, **봇 카메라 룸으로 동시 녹화 N건 생성**:
1. `loadtest-1..N` 클래스 전부 `lectureOpen=true`로(각 `/c/loadtest-k/video` 접속 or seed 확장).
2. 각 `class-loadtest-k`에 publisher 투입(기존 `infra/loadtest/livekit-load-d-8recording.sh` 패턴, 단 publisher를 현실값으로 — STEP A에서 잰 무게에 맞춰 카메라 여러 명).
3. 동시 녹화 **8 → 10 → 12 → 14 → 16** 램프.
4. 각 단계에서 측정:
   - egress 호스트 CPU% (50% admission 컷에 닿나)
   - 신규 녹화가 **FAILED 뜨기 시작하는 건수** = 실제 admission 천장
   - mp4 정상 생성(깨짐 없음) 여부, 메모리 추세
   - 라이브 SFU(livekit) 영향 — 녹화가 SFU CPU/손실에 영향 주나
5. **FAILED 시작 건수 = 현 설정 capacity.** 8과 비교(같나/적나/많나).

### STEP C — config 튜닝으로 증설 회피 가능한지
1. `max_cpu_utilization` 0.5 → 0.7로 (egress-1 `/opt/livekit/egress-config.yaml` 라이브 수정 + 재시작, 소스 `cloud-init-egress.yml`도).
2. STEP B 재측정 → 같은 24 OCPU 호스트로 **12~16 가능한지**.
3. 결론:
   - config만으로 충분 → **증설 불필요, 튜닝으로 해결.**
   - 튜닝해도 CPU 진짜 포화 → **egress 호스트 추가(Phase 2, ADR-007)** — LiveKit redis로 자동 분산.

## 4. 합격/판정 기준
- 녹화 mp4 전부 정상 생성(깨짐·중단 없음), 화면공유가 메인으로 잡힘.
- egress CPU가 admission 한도 안에서 안정, 메모리 정상.
- 라이브 SFU 영향 없음(녹화가 강의 품질 안 깎음).
- FAILED 시작 건수 기록 = capacity 수치.

## 5. 정리 (필수)
- admin `/recordings`에서 `loadtest-*` 녹화 row 삭제 + OCI 버킷 mp4 삭제.
- 강의 닫기(`lectureOpen=false`).
- STEP C에서 config 바꿨으면 원복 여부 결정(0.7 유지할지).

## 6. 결과 보고
- `docs/loadtest-results-2026-06-XX-egress.md` 신규: STEP A 단건 무게, STEP B FAILED 천장, STEP C 튜닝 후 천장, 증설 vs 튜닝 권고.
- ADR-007 액션아이템 갱신(큐/timeout 미구현 갭, max_concurrent 명시 등).

## 참고 파일
- `apps/web/src/lib/recording-egress.ts` (녹화 시작), `apps/web/src/app/api/v1/livekit/webhook/route.ts` (트리거)
- `infra/terraform/cloud-init-egress.yml` (egress config: max_cpu_utilization, cpu_cost)
- `docs/adr/007-egress-scaling.md`, `docs/RUNBOOK_EGRESS_SCALING.md`
- `docs/livekit-capacity-bottleneck.md` (CPU vs 대역폭 — 녹화는 CPU 바운드)
