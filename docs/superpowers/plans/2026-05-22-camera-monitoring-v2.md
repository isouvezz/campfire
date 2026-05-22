# 카메라 미점검 감지 v2 (캡쳐 기반) — 구현 플랜

> spec: docs/superpowers/specs/2026-05-22-camera-status-monitoring-v2.md
> 브랜치: feature/camera-status-monitoring (워크트리, v1 위에 이어서)
> 원칙: 태스크별 커밋, 각 단계 typecheck/lint, 로직 단위테스트 동행.

## 확인된 통합 지점
- capture trigger: `apps/api/src/scheduler/camera-capture-trigger.ts` — cron `0,10,20,30,40,50 8-19`,
  jobId=`cap-YYYYMMDDHHMM`(분), `io.emit('camera:capture-request',{jobId,timestamp})`.
- capture upload: `apps/web/src/app/api/v1/camera-captures/route.ts` — Capture 생성, unique(userId,jobId), enrollment 검증.
- 클라: `apps/web/src/features/camera/hooks/useCameraCapture.ts` — OFF면 현재 skip(L100).
- store: userEnabled(기본 true)=의도적 ON/OFF, captureStream.
- 재사용: `apps/api/src/lib/camera-alert-notify.ts`(ClassBot 봇DM+Notification), 넛지 `video:camera-nudge`.

## Task 1: 스키마 + migration (ALTER)
**Files:** prisma/schema.prisma, prisma/migrations/<ts>_camera_v2/migration.sql
- [ ] CameraAlertConfig: `thresholdSec` 제거.
- [ ] CameraState: `lastOffAt/lastOnAt/alertedAt` 제거, `lastSeenAt DateTime?` 추가.
- [ ] CameraOffReport 신규: id, classId, userId, jobId, reportedAt, @@unique([userId, jobId]),
      @@index([jobId]), class/user 관계(onDelete Cascade).
- [ ] migration.sql 수동(ALTER): camera_alert_configs DROP COLUMN threshold_sec;
      camera_states DROP last_off_at/last_on_at/alerted_at, ADD last_seen_at;
      CREATE TABLE camera_off_reports + unique/index/FK.
- [ ] `prisma generate`. verify: typecheck(api+web) — 삭제 컬럼 참조하던 곳 빨갛게 뜸(다음 태스크서 수정).
- [ ] commit: `feat(db): camera v2 스키마 (off_reports + threshold 제거)`

## Task 2: camera-alert-notify + 넛지 contract (offMinutes 제거)
**Files:** apps/api/src/lib/camera-alert-notify.ts, apps/web/src/features/video/components/CameraNudgeOverlay.tsx
- [ ] notifyCameraOff: offMinutes 파라미터 제거. 메시지 "📷 {name}님이 카메라를 끄고 있습니다 ({class})."
- [ ] 넛지 emit payload `{ classId }`(offMinutes 제거). 오버레이: offMinutes state 제거, 카피 "카메라가 꺼져 있어요. 켜주세요."
- [ ] verify: typecheck. commit: `refactor(camera): 알림/넛지 offMinutes 제거`

## Task 3: 제거 — 폴링 스케줄러 + camera-aggregate
**Files:** apps/api/src/scheduler/camera-state-monitor.ts(삭제), apps/api/src/server.ts, apps/api/src/lib/camera-aggregate.ts(+test, 삭제)
- [ ] camera-state-monitor.ts 삭제 + server.ts import/init(L20,~188) 제거.
- [ ] camera-aggregate.ts + .test.ts 삭제 (shouldAlert/aggregateCameraByUser 미사용).
- [ ] verify: typecheck(api). commit: `refactor(camera): v1 LiveKit 폴링 스케줄러 제거`

## Task 4: off-report 엔드포인트
**Files:** apps/web/src/app/api/v1/camera-captures/off-report/route.ts (신규)
- [ ] POST: 인증 + body{classId, jobId}. **SAFE_SEGMENT 정규식 가드(jobId/classId)** + enrollment 조회 —
      camera-captures/route.ts의 수동 검증 패턴 그대로(withErrorHandler 미사용, 동일 스타일).
- [ ] enrollment role STUDENT/MENTOR 아니면 무시(200). CameraAlertConfig.enabled=false면 무시.
- [ ] CameraOffReport upsert(unique userId,jobId = idempotent) + CameraState upsert(isOn=false, lastSeenAt=now).
- [ ] **알림 안 함** (resolve에서). verify: typecheck. commit: `feat(camera): off-report 엔드포인트`

## Task 5: capture 업로드 핸들러 CameraState 갱신
**Files:** apps/web/src/app/api/v1/camera-captures/route.ts
- [ ] Capture 생성 성공 후 CameraState upsert(isOn=true, lastSeenAt=now).
- [ ] verify: typecheck. commit: `feat(camera): 캡쳐 업로드 시 CameraState ON 갱신`

## Task 6: resolve 로직 (capture-trigger)
**Files:** apps/api/src/scheduler/camera-capture-trigger.ts (+ resolve 유틸 apps/api/src/lib/camera-off-resolve.ts)
- [ ] resolveOffReports(io, currentJobId): `jobId != currentJobId`인 CameraOffReport 전체 fetch(고아 누락 방지).
      **fetch한 id 목록 보존.** 각 row: 같은 (userId,jobId) Capture 있으면 skip(=ON), 없으면 config.enabled 재확인 후
      notifyCameraOff(매니저) + io.to(`user:{userId}`).emit('video:camera-nudge',{classId}).
      **알림 성공/실패 무관 — fetch한 id 전체를 deleteMany({id:{in: fetchedIds}})로 일괄 삭제**(중복/유실 방지).
      notify는 try/catch로 감싸 한 row 실패가 삭제를 막지 않게.
- [ ] camera-capture-trigger fn: emit 직전 `await resolveOffReports(io, jobId)` 호출.
- [ ] 단위테스트(camera-off-resolve): capture 있는 유저 제외 / 없는 유저 알림 대상 / 빈 경우 /
      notify 실패해도 row 삭제됨 / current jobId는 제외.
- [ ] verify: typecheck + test. commit: `feat(camera): off-report resolve + 알림 (capture-trigger)`

## Task 6.5: 채팅 측 넛지 (검토 Critical — 강의 미입장 학생용)
**Files:** apps/web/src/features/camera/components/ChatCameraNudge.tsx(신규), apps/web/src/components/layout/AppShell.tsx
- [ ] ChatCameraNudge: `video:camera-nudge` 소켓 수신(classId 매칭) → 화면 중앙 오버레이 +
      "카메라 켜기"(`useCameraStore.getState().setUserEnabled(true)`) + "나중에". localEnabled 되면 자동 해제.
      소켓은 AppShell의 socket 사용. isInRoom(강의 입장)일 땐 숨김(LiveKit 넛지가 담당).
- [ ] AppShell에 마운트(CameraPiP 옆, 채팅 컨텍스트).
- [ ] verify: typecheck. commit: `feat(camera): 채팅 측 카메라 넛지 (강의 미입장 학생)`

## Task 7: 설정 탭/API thresholdSec 제거
**Files:** camera-alert-config/route.ts, CameraDetectionTab.tsx
- [ ] API GET/PUT: thresholdSec 제거(enabled, recipientUserIds만).
- [ ] 탭: 임계 분 입력 UI 제거, "10분 캡쳐 주기 기준 감지" 안내 문구로 교체.
- [ ] verify: typecheck. commit: `feat(camera): 설정에서 임계시간 제거 (캡쳐 주기 기준)`

## Task 8: 현황 API/모달 — CameraState 기반
**Files:** camera-status/route.ts, CameraStatusModal.tsx
- [ ] API: listParticipants 제거 → CameraState(교육생만) 조회. isOn + lastSeenAt 반환.
      lastSeenAt이 2 capture interval(=20분) 초과면 status='offline'.
- [ ] 모달: ON(초록)/OFF(회색 "N분 전")/오프라인(미상) 3상태. 5초 폴링 유지.
- [ ] verify: typecheck. commit: `feat(camera): 현황 조회 CameraState 기반 전환`

## Task 9: 클라 off-report 전송
**Files:** apps/web/src/features/camera/hooks/useCameraCapture.ts
- [ ] capture-request 핸들러: `!stream || !userEnabled`(의도적 OFF)면 skip 대신
      classId 있으면 `POST /api/v1/camera-captures/off-report {classId, jobId}`.
      ※ stream 없음(권한/에러)과 userEnabled=false(의도적)를 구분 — userEnabled=false일 때만 보고.
- [ ] verify: typecheck. commit: `feat(camera): 카메라 OFF 시 off-report 전송`

## Task 10: 통합 verify + 재검토 대비
- [ ] `pnpm -r typecheck` + lint(error 0) + 단위테스트.
- [ ] 알림 노출 경로(notifications inbox CAMERA_OFF_ALERT) 유지 확인.
- [ ] PR 갱신 (배포 전 오너 확인).

## 리스크/노트
- migration ALTER로 v1 컬럼 제거 — v1 데이터(임계/streak) 유실, POC라 수용.
- resolve를 "현재 jobId 제외 전체 미처리 OffReport"로 잡아 trigger 누락 시 고아 방지.
- 멀티디바이스: 같은 jobId에 Capture(ON) 있으면 OFF 무시 — race-safe(grace=다음 trigger).
