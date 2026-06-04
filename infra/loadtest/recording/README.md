# 녹화(egress) A/B 검증 + capacity 테스트

> 목적 ①(A/B): 현재 녹화(`speaker` 레이아웃)가 **강사를 제대로 메인으로 잡는지** 확인 → "강사 고정 기능"이 실제로 필요한지 결정.
> 목적 ②(capacity): A/B로 확정한 "현실적 녹화 룸 1개"를 N개로 복제해 **egress가 동시 몇 건까지 버티는지** 측정.

## 구성

- **강사 = 사람(실제 브라우저)** — `https://campfire.likelion.net/c/loadtest-1/video` 접속. 진짜 화면공유/카메라/발화 가능(= lk로 못 하는 `screen_share` 소스까지 진짜로 검증).
- **학생 = lk room join 시뮬** — `ab-students.sh`가 색이 다른 단색 비디오로 투입. mp4에서 큰 화면이 강사(실영상)인지 학생(단색)인지 색으로 구분.

> ⚠️ lk는 `screen_share` 소스로 publish 못 함(카메라 소스만). 그래서 화면공유 녹화는 **강사 브라우저로만** 진짜 검증 가능. 학생 시뮬은 활성-화자 거동 확인용.

---

## STEP 0 — 전제 (한 번)

1. **loadtest-1 클래스 + 운영자 enrollment** (시각 확인용, 멱등):
   ```bash
   OPERATOR_EMAIL=axp12@likelion.net N_ROOMS=1 pnpm tsx prisma/seed-loadtest-classes.ts
   ```
2. **강의 열기** — 강사(axp12, loadtest-1의 MANAGER)가 `https://campfire.likelion.net/c/loadtest-1/video` 접속 후 **강의 시작/열기** (= `lectureOpen=true`). 안 열면 녹화 webhook이 무시함.
3. **recording.enabled ON** — admin 설정에서 녹화 시스템 설정 켜짐 확인.
4. **`.env.loadtest`** (이 폴더 상위 `infra/loadtest/.env.loadtest`)에 채움:
   ```
   LIVEKIT_URL=wss://campfire.likelion.net/livekit/
   LIVEKIT_API_KEY=<운영 livekit key>
   LIVEKIT_API_SECRET=<운영 livekit secret>
   ```
5. **학생 시뮬 미디어 생성** (ffmpeg):
   ```bash
   brew install ffmpeg   # 없으면
   ./gen-media.sh        # media/student{1,2,3}.ivf + talker.ogg
   ```

---

## STEP 1 — A 테스트 (정상 강의: 강사 발화/화면공유)

1. 강사: 브라우저로 `/c/loadtest-1/video` 접속 → **화면공유 ON**(또는 카메라+발화).
2. 학생 투입(전원 침묵):
   ```bash
   ./ab-students.sh --duration 120
   ```
3. ~2분 유지(강사가 화면공유/말하기 시연) → 학생 자동 정리.
4. **확인**: admin `/recordings`에서 방금 mp4 다운로드 → 재생.
   - **합격**: 강사 화면공유(또는 강사 얼굴)가 큰 화면, 학생(초/빨/주황 단색)은 작은 썸네일.
   - 화면공유가 메인으로 잘 잡히면 → **평상시 녹화 정상, 강사 고정 기능 불필요**(이 케이스).

## STEP 2 — B 테스트 (학생 소음, 화면공유 없음)

1. 강사: 카메라만 ON, **화면공유 OFF**, 잠시 침묵.
2. 말하는 학생 1명 포함 투입:
   ```bash
   ./ab-students.sh --talker --duration 120
   ```
3. **확인**: mp4에서 큰 화면이 누구인지.
   - 큰 화면이 **학생(단색)으로 튐** → 화면공유 없이 학생이 말하면 강사가 안 잡힘. 이게 거슬리고 잦으면 → **강사 고정 기능 필요**(`single-speaker` 강사 pin 또는 커스텀 템플릿).
   - 강사 유지 → 기능 불필요.

> 판단 기준: 실제 강의가 거의 항상 화면공유 동반이면 A만으로 충분(B는 드문 케이스). 카메라-only 강의가 흔하고 학생 발화가 잦으면 B가 실문제.

---

## STEP 3 — 정리 (필수)

A/B는 실제 녹화 mp4 + DB Recording row를 만든다:
- admin `/recordings`에서 loadtest-1 녹화 row 삭제 + OCI 버킷 mp4 삭제.
- 강의 닫기(`lectureOpen=false`)로 추가 녹화 방지.

---

## STEP 4 — capacity 테스트 (A/B 레시피 → N개 복제)

A/B로 "현실적 녹화 룸 1개"(강사 화면공유 + 학생 썸네일) 부하를 확정했으면, 그걸 N개로 늘려 egress 한계 측정.

- **현 설정**(`infra/terraform/cloud-init-egress.yml`): egress-1 = A1.Flex 24 OCPU, `max_cpu_utilization 0.5`, `room_composite_cpu_cost 1.5` → 산출 천장 **8 동시**(하드 리밋 아님, CPU 기반 admission).
- **측정할 것**:
  1. 실제 몇 건에서 egress CPU가 50%(admission 컷)에 닿아 신규 녹화가 거부되는가 → "진짜 8인가".
  2. `max_cpu_utilization`를 0.5→0.7로 풀면 같은 24 OCPU 호스트로 12~16 가능한가 → **증설(호스트 추가) vs config 튜닝** 결정.
  3. 녹화 중 SFU(livekit) 영향, mp4 정상 생성(깨짐 없음), 메모리 추세.
- **방법**: `class-loadtest-1..N` 룸을 각각 publisher로 띄워(기존 `infra/loadtest/livekit-load-d-8recording.sh` 패턴) 동시 녹화 N건 → 8 → 10 → 12… 램프. 단 시나리오 D는 publisher 1명(과소) → A/B에서 정한 현실적 구성(화면공유급 1 + 카메라 N)으로 맞출 것.
- 산출물 정리: loadtest-rec-* 녹화 일괄 삭제.

> capacity 테스트 상세 시나리오는 A/B 결과 확정 후 별도 작성.
