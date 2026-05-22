# 카메라 미점등 감지 v2 — 캡쳐 기반 재설계 Spec

작성: 2026-05-22 · 브랜치: feature/camera-status-monitoring
**v1(LiveKit 폴링) 대체** — v1은 강의 룸 입장자만 감지했으나, 강의 미입장(채팅만) 상태의
교육생도 감지해야 한다는 요구(오너 결정 B)로 신호원을 변경.

## 배경 / 문제
v1은 서버가 강의 LiveKit 룸 `class-{classId}`를 1분 폴링해 카메라 ON/OFF를 봤다.
그러나 채팅 영역 카메라(CameraPiP, `useCameraStore`)는 **브라우저 로컬 상태**라 서버가
폴링으로 볼 수 없다. 채팅만 하는(강의 미입장) 교육생은 v1에서 미감지.

## 핵심 통찰
이미 **10분마다 사용자 카메라를 캡쳐해 OCI에 올리는 흐름**이 존재한다:
- 서버 cron `camera-capture-trigger` → `camera:capture-request {jobId}` 소켓 broadcast.
- 클라 `useCameraCapture` → captureStream(채팅=localStream / 강의=LiveKit cam)을 캡쳐해
  `POST /api/v1/camera-captures` (classId, jobId, image). **카메라 OFF면 현재 skip.**

→ 이 흐름에 **카메라 OFF 보고**를 함께 태운다. OFF면 skip 대신 OFF 보고를 POST.

## 결정사항 (오너 확정)
- **신호 = 캡쳐 흐름 piggyback** (LiveKit 폴링 제거).
- **알림 주기 = 캡쳐 주기** — `camera-capture-trigger` cron 한 곳이 단일 소스.
  주기를 줄이면 감지도 같이 줄어듦(coupled). **단 jobId가 분 단위라 주기 ≥ 1분.**
- **알림 cadence = 매 캡쳐마다** (streak/임계/alertedAt 없음). thresholdSec 설정 제거.
- 대상 = **교육생(STUDENT/MENTOR)만**. 강사/매니저/조교/ADMIN/미등록 제외.
- 전달 = 매니저+ 수신자에게 **봇 DM + 인앱 알림**, 당사자에게 **넛지**.
- 멀티디바이스 = 같은 jobId에 **한 디바이스라도 캡쳐 업로드(=ON)면 ON**, 전부 OFF 보고면 OFF.
- "접속 사용자만" = 캡쳐 요청은 활성 소켓에만 가고 classId(쿠키)=활성 클래스라 자동 충족.

## 흐름 (검토 반영 — 즉시 알림 X, grace 후 resolve)
**핵심 race fix**: off-report 도착 즉시 알림하면, 멀티디바이스(폰 ON·느린 캡쳐 / 노트북 OFF·즉시
보고)에서 off-report가 먼저 와 캡쳐 row가 아직 없어 **오알림**이 난다. 이미 보낸 DM/알림/넛지는
못 취소되므로 "다음 cycle 정정"은 무효. → off-report는 **pending 기록만**, capture가 다 도착할
**grace(=다음 capture cycle) 후 resolve**해서 캡쳐 없는 유저만 알림.

1. 서버 cron `camera:capture-request {jobId}` broadcast 전, **직전 cycle resolve 먼저 수행**(아래 5).
2. 클라 `useCameraCapture` 수신:
   - 카메라 ON(userEnabled && captureStream) → 캡쳐 후 `POST /camera-captures` (기존, Capture row).
   - 카메라 **OFF(userEnabled=false, 의도적 끔)** + classId 있음 → `POST /camera-captures/off-report {classId, jobId}`.
     ※ 권한거부/트랙에러 등 비의도적은 보고 X. userEnabled=false만 OFF로 간주.
3. off-report 핸들러: 인증 + STUDENT/MENTOR + config.enabled 검증 후 **CameraOffReport row upsert**
   (unique (userId, jobId) → idempotent). **여기서 알림 안 함.** CameraState(isOn=false, lastSeenAt) 갱신.
4. 캡쳐 업로드(ON) 핸들러: Capture row 생성(기존) + CameraState(isOn=true, lastSeenAt) 갱신.
5. **resolve (다음 capture trigger 시작 시, 직전 jobId 대상)**:
   - 직전 jobId의 CameraOffReport 중 **같은 (userId, jobId) Capture row가 없는** 것만 = 진짜 OFF.
   - 각 OFF 유저: notifyCameraOff(매니저 봇DM+알림) + `io.to('user:{userId}').emit('video:camera-nudge', {classId})`.
   - 처리한 직전 jobId의 CameraOffReport row 삭제.
   - grace = 1 capture interval(캡쳐 업로드가 다 도착하기 충분). 알림 지연 = 최대 2 cycle(수용 — capture-cadence 설계).
   - resolve가 capture trigger에 piggyback → **새 cron 불필요**, 재시작 시에도 DB row 기반이라 안전.

## 데이터 모델 변경
- `CameraAlertConfig`: **thresholdSec 제거**. enabled + recipientUserIds만.
- `CameraState`: 단순화 — `isOn`, `lastSeenAt`(현황 표시용). lastOffAt/lastOnAt/alertedAt 제거.
- `CameraOffReport` (신규): `id, classId, userId, jobId, reportedAt`, **@@unique([userId, jobId])**.
  off-report pending 기록 → resolve 후 삭제. 재시작 안전한 race 버퍼.
- migration(ALTER, v1 테이블 배포됨): camera_alert_configs `threshold_sec` DROP,
  camera_states `last_off_at`/`last_on_at`/`alerted_at` DROP + `last_seen_at` ADD, camera_off_reports CREATE.

## 알림/넛지 계약 (offMinutes 제거)
streak/duration 없으므로 "N분째" 표현 제거:
- 봇 DM/알림 메시지: "📷 {name}님이 카메라를 끄고 있습니다 ({class})." (분 없음)
- 넛지 payload: `{ classId }` 만 (offMinutes 제거). 오버레이 카피: "카메라가 꺼져 있어요. 켜주세요."
- `notifyCameraOff` 시그니처에서 offMinutes 파라미터 제거.

## 넛지 전달 (검토 Critical — 채팅 측 surface 추가)
기존 `CameraNudgeOverlay`는 `<LiveKitRoom>`(강의 입장자) 안에서만 렌더 →
**강의 미입장(채팅만) 학생에겐 안 뜸**. v2 핵심 대상이 채팅 학생이므로 **채팅 측 넛지 추가**:
- AppShell 레벨(채팅 컨텍스트, CameraPiP 옆)에 `ChatCameraNudge` 신규 — `video:camera-nudge` 소켓 수신
  → 화면 중앙 오버레이 + "카메라 켜기"(`useCameraStore.setUserEnabled(true)`) + 카메라 ON 되면(localEnabled) 자동 해제.
- 강의 입장자는 기존 LiveKit 넛지 유지. 두 surface 공존(서로 다른 카메라 시스템).

## 엣지 / 정책
- **카메라 자동 시작**: `useCamera`가 AppShell mount 시 userEnabled(기본 true)면 자동 getUserMedia →
  채팅 학생은 **기본 카메라 ON**(캡쳐 업로드됨). 학생이 끄면 userEnabled=false → off-report.
  → off-report 조건은 **userEnabled===false(의도적 끔)만**. 권한거부/웹캠없음(userEnabled=true·stream=null)은
  보고 X = 알림 제외(못 켜는 거라 페널티 부적절, 의도된 동작).
- **active class 없음**: off-report/capture는 classId(쿠키) 필요. 학생이 클래스 채팅 보는 중이면 쿠키
  세팅됨(주 시나리오 충족). 순수 DM/클래스 미컨텍스트는 미감지(드문 엣지) — v2 범위 외로 명시.
- **현황 stale/ghost**: CameraState.lastSeenAt이 **2 capture interval 초과**면 "오프라인/미상"으로 표시
  (ON으로 안 보임). 별도 reaper 없이 조회 시점 staleness 필터. 탭 닫은 유저는 자연히 stale 처리.
- **웹캠 없는 학생**: userEnabled 기본 true라 OFF 보고 안 함 → 미알림(의도적 OFF 아님). 캡쳐 실패(toBlob/OCI
  500)한 ON 학생은 capture/off-report 둘 다 없음 → 미알림(오프라인처럼). 수용, 문서화.
- **스팸**: 매 cycle 봇 DM + 넛지 재발생(오너 결정). 넛지 오버레이는 재 emit마다 재표시("나중에" 누르면
  다음 cycle 재등장). 의도된 동작.

## 제거 / 재사용
- **제거**: `camera-state-monitor` 스케줄러(LiveKit 폴링) + server.ts 등록(L20,188-190),
  `camera-aggregate.ts`(+test, shouldAlert/aggregate 전부 미사용), thresholdSec(탭+API+스키마),
  schema 주석(폴링 언급).
- **재사용**: `camera-alert-notify`(봇DM+Notification, ClassBot 기반; offMinutes 파라미터 제거),
  넛지 오버레이(payload offMinutes 제거), 수신자 설정(매니저+), 현황 모달(데이터 소스만 변경).
- **변경**: 현황 API — listParticipants 대신 CameraState(last-known) 조회 + staleness 필터.

## 권한 / 검증
- off-report: 인증 + 본인 userId + STUDENT/MENTOR 서버 검증 + config.enabled. unique(userId,jobId)로 idempotent.
- 현황/설정: 매니저+/ADMIN (기존 유지). 수신자 매니저+ 검증(기존) + 발송 시 재검증(기존).

## 작업 분할
1. 스키마/migration(ALTER): thresholdSec DROP, CameraState lastOffAt/lastOnAt/alertedAt DROP + lastSeenAt ADD, CameraOffReport CREATE(unique userId,jobId).
2. 설정 탭/API: thresholdSec 제거(enabled+recipients만).
3. off-report 엔드포인트 `POST /api/v1/camera-captures/off-report`: 검증 → CameraOffReport upsert + CameraState(isOn=false) 갱신. **알림 안 함.**
4. 캡쳐 업로드 핸들러: CameraState(isOn=true, lastSeenAt) 갱신.
5. resolve(capture-trigger 시작 시 직전 jobId): OffReport ∧ ¬Capture → notifyCameraOff + 넛지, OffReport row 삭제.
6. 클라 `useCameraCapture`: OFF(userEnabled=false)+classId → off-report POST(skip 대체).
7. 제거: camera-state-monitor + 등록부 + camera-aggregate(+test).
8. 현황 API/모달: CameraState 기반 + staleness("N분 전", 2 interval 초과 시 오프라인/미상).
9. 단위 테스트(resolve: capture 있는 유저 제외 / 없는 유저 알림, idempotency), verify.

## 미해결 / 리스크
- 캡쳐 창(08:00–19:50) 밖 미감지(수업시간 가정). 매 캡쳐 알림 반복(오너 결정).
- 알림 지연 = 최대 2 capture interval (race-safe grace 비용). 수용.
- jobId 분 단위 → 주기 ≥ 1분.
- resolve가 "직전 jobId"만 처리 시 capture-trigger 누락(서버 다운)으로 OffReport 고아 가능 →
  resolve를 "현재 jobId 외 모든 미처리 OffReport(capture 없는 것)"로 넓게 잡아 누락 방지(구현 시 적용).
