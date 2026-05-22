# 카메라 상태 모니터링 + 미점등 알림 — 구현 플랜

> spec: docs/superpowers/specs/2026-05-22-camera-status-monitoring.md
> 브랜치: feature/camera-status-monitoring (워크트리)
> 원칙: 태스크별 커밋, 각 단계 후 typecheck/lint, 로직은 단위 테스트 동행.

## 확인된 통합 지점 (재검토 검증 완료)
- 소켓 룸 `user:{userId}` — presence-handler.ts:36에서 join. 넛지 emit 가능. ✅
- cron 등록 — `registerCron({name,expression,fn})`. 부트스트랩은 `apps/api/src/server.ts`
  (initCameraCaptureTrigger 옆, ~L181). 스케줄러는 `io` + prisma 보유. ✅
- LiveKit from apps/api — voice-participant-sync가 `process.env['LIVEKIT_API_KEY/SECRET/URL']`
  + `new RoomServiceClient(httpUrl,...).listParticipants(room)` 사용. **apps/api엔 env 래퍼
  없음 → process.env 직접 사용.** ✅
- listParticipants 반환 — ParticipantInfo[]; 각 .tracks[]에 source(CAMERA) + muted.

### ⚠️ 재검토에서 발견한 결함 (반영함)
1. **apps/api엔 parseUserId 없음** → Task 2.5에서 `apps/api/src/lib/livekit-identity.ts`에
   parseUserId 미러 추가 (apps/web/lib/livekit-identity.ts와 동일 규칙: `userId` 및
   `userId:viewer-*` → userId). isDmParticipant처럼 의도적 중복.
2. **apps/api dm-name.ts엔 buildDmChannelName 없음** → Task 4에서 추가.
3. **Notification.messageId/channelId NOT NULL + payload 필드 없음** → 독립 알림 불가.
   **봇 DM 메시지 생성 → 그 message.id/channelId로 Notification 생성**. info는 메시지 본문.
4. enum 추가 migration은 `prisma migrate dev --create-only`로 생성(손 작성 X).

---

## Task 1: PiP 테두리 색상 (#ff60004d)
**Files:** `apps/web/src/features/video/components/VideoRoom.tsx` (PiPView 컨테이너)
- [ ] PiPView 컨테이너 className의 `border-zinc-700` → `border-[#ff60004d]` 로 변경.
      드래그 시 `ring-2 ring-orange-500/40` 분기는 그대로 유지.
- [ ] 채팅 PiP가 동일 컴포넌트(PiPView)면 자동 반영. 별도 채팅 PiP 컴포넌트 있으면 동일 적용.
- [ ] verify: typecheck + 육안(테두리 주황 반투명, 드래그 시 ring 유지).
- [ ] commit: `fix(video): pip 기본 테두리 색상 #ff60004d`

## Task 2: Prisma 모델 + migration
**Files:** `prisma/schema.prisma`, `prisma/migrations/<ts>_camera_monitoring/migration.sql`
- [ ] schema: `CameraState`, `CameraAlertConfig` 모델 + `NotificationType.CAMERA_OFF_ALERT`
      추가 (spec 데이터 모델 그대로). Class/User에 역관계 추가.
- [ ] migration SQL 수동 작성: 두 테이블 CREATE + `ALTER TYPE "NotificationType" ADD VALUE`.
      (enum ADD VALUE는 트랜잭션 제약 있음 — 별도 statement, CONCURRENTLY 불필요.)
- [ ] `pnpm prisma generate` → 클라이언트 재생성.
- [ ] verify: typecheck (api+web) 통과, `prisma migrate diff` drift 없음.
- [ ] commit: `feat(db): camera_states + camera_alert_configs + CAMERA_OFF_ALERT`

## Task 2.5: apps/api 헬퍼 보강 (재검토 반영)
**Files:** `apps/api/src/lib/livekit-identity.ts`(신규), `apps/api/src/lib/dm-name.ts`(수정)
- [ ] livekit-identity.ts: `parseUserId(identity)` — `userId` / `userId:viewer-*` → userId.
      apps/web/src/lib/livekit-identity.ts 규칙과 동일(의도적 중복).
- [ ] dm-name.ts: `buildDmChannelName(a, b)` 추가 — `dm:${[a,b].sort().join(':')}`.
- [ ] 단위 테스트(parseUserId 경계: viewer suffix, 일반).
- [ ] verify: typecheck.
- [ ] commit: `feat(api): parseUserId + buildDmChannelName 헬퍼`

## Task 3: 카메라 집계 순수 로직 + 단위 테스트
**Files:** `apps/api/src/lib/camera-aggregate.ts` (+ `.test.ts`)
- [ ] `aggregateCameraByUser(participants)` — identity별 camera ON 여부 입력 →
      userId별 `Map<userId, boolean>`(하나라도 ON→ON). Task 2.5 parseUserId 사용.
- [ ] `shouldAlert(state, thresholdSec, now)` — 전이/임계 판정 순수 함수
      (isOn, lastOffAt, alertedAt 기반 → boolean).
- [ ] 단위 테스트: 멀티디바이스 집계(2 identity 중 1 ON→ON), 임계 경계, alertedAt 중복 방지.
- [ ] verify: vitest 통과.
- [ ] commit: `feat(camera): 집계/임계 순수 로직 + 테스트`

## Task 4: 알림 발송 유틸 (봇 DM + Notification)
**Files:** `apps/api/src/lib/camera-alert-notify.ts`
- [ ] `notifyManagers({classId, targetUser, offMinutes, recipientUserIds})`:
      - 봇 user(globalRole BOT) 조회. 각 recipient에 대해:
        1) DM 채널 보장 — buildDmChannelName(botId,recipientId), 없으면 isPrivate=true +
           allowManagerBypass=false + ChannelMember 2명 생성.
        2) **Message 생성** ("📷 {name}님이 {분}분째 카메라를 끄고 있습니다 ({class}).")
           → 이 message.id, channelId 확보.
        3) **Notification 생성** (type=CAMERA_OFF_ALERT, userId=recipient,
           messageId=위 message.id, channelId=위 채널, classId).
           ⚠️ Notification은 messageId/channelId NOT NULL이라 반드시 message 먼저 생성 후 참조.
- [ ] recipient 매니저+ 검증(enrollment role) — config 저장 시에도 검증하나 방어적으로.
- [ ] verify: typecheck. (DB write라 통합 동작은 수동/후속.)
- [ ] commit: `feat(camera): 매니저 봇 DM + 인앱 알림 유틸`

## Task 5: 폴링 스케줄러
**Files:** `apps/api/src/scheduler/camera-state-monitor.ts`, 등록부(scheduler index/registerCron 호출처)
- [ ] `initCameraStateMonitor(io)` — registerCron expression `* * * * *`(1분).
      enabled=true인 CameraAlertConfig 클래스만 대상.
      각 클래스: listParticipants(`class-{classId}`) → aggregateCameraByUser →
      CameraState upsert(전이 갱신) → shouldAlert면 notifyManagers + io.to(`user:{userId}`)
      .emit('video:camera-nudge', {classId, offMinutes}) → alertedAt=now.
      룸에 없는 userId의 CameraState row 삭제.
- [ ] 스케줄러 부트스트랩에 init 등록(camera-capture-trigger 등록부 옆).
- [ ] verify: typecheck, 로컬 dev에서 cron 등록 로그 확인.
- [ ] commit: `feat(camera): 1분 폴링 스케줄러 (전이+임계+넛지emit)`

## Task 6: 당사자 넛지 오버레이
**Files:** `apps/web/src/features/video/components/VideoRoom.tsx`(+소켓 수신 훅), 필요시 `CameraNudgeOverlay.tsx`
- [ ] 소켓 `video:camera-nudge` 수신 → 본인 대상이면 state on.
- [ ] 오버레이: 화면 중앙 dim 배경 + 큰 카메라 아이콘 + "카메라가 N분째 꺼져
      있어요. 켜주세요" + **[카메라 켜기]**(localParticipant.setCameraEnabled(true)) + 닫기.
      z-index는 컨트롤바/배너보다 위, 무시 어렵게 강조.
- [ ] 자동 해제: 카메라 ON 감지(track published/unmuted) 시 숨김.
- [ ] verify: typecheck + 육안(소켓 mock 또는 수동).
- [ ] commit: `feat(video): 카메라 미점등 당사자 넛지 오버레이`

## Task 7: 설정 API + CameraDetectionTab
**Files:** `apps/web/src/app/api/v1/classes/[classId]/camera-alert-config/route.ts`(GET/PUT),
`apps/web/src/components/ui/ClassSettingsModal/tabs/CameraDetectionTab.tsx`, 탭 등록부
- [ ] GET/PUT API (매니저+/ADMIN 게이트). PUT: enabled, thresholdSec(분→초 변환),
      recipientUserIds(매니저+ 검증). upsert CameraAlertConfig.
- [ ] CameraDetectionTab: master 토글 / 임계 분 입력 / 수신자 멀티셀렉트(클래스 매니저+ 목록).
- [ ] ClassSettingsModal 탭 목록에 등록(라벨 "카메라 감지").
- [ ] verify: typecheck + 설정 저장/조회 왕복 수동.
- [ ] commit: `feat(camera): 클래스 설정 카메라 감지 탭 + config API`

## Task 8: 조회 뷰 (카메라 현황)
**Files:** `apps/web/src/app/api/v1/classes/[classId]/camera-status/route.ts`(GET),
`apps/web/src/features/video/components/CameraStatusModal.tsx`, VideoRoom MoreActionsMenu 진입점
- [ ] GET API (매니저+): listParticipants 실시간 → userId별 ON/OFF + OFF 경과초
      (CameraState lastOffAt 참조). 반환에 userName/avatar 포함.
- [ ] CameraStatusModal: 참가자별 아바타+이름+ON(초록)/OFF(회색 "N분째") 뱃지. 출입기록 모달 스타일 재사용.
- [ ] MoreActionsMenu에 "카메라 현황"(매니저+) 항목 추가 → 모달 오픈.
- [ ] verify: typecheck + 모달 표시 수동.
- [ ] commit: `feat(camera): 카메라 현황 조회 모달 + API`

## Task 9: 통합 검증 + PR
- [ ] **알림 노출 검증**: `/api/v1/notifications`(또는 NotificationInbox 소스)가
      CAMERA_OFF_ALERT 타입을 반환·렌더하는지 확인. type 필터로 제외되면 추가 처리
      (inbox 라벨/아이콘 분기 포함). 봇 DM 메시지를 참조하므로 클릭 시 해당 DM으로 이동.
- [ ] `pnpm verify` (typecheck/lint/test) — 신규 회귀 0.
- [ ] 단위 테스트 재확인(Task 2.5 parseUserId, Task 3 집계/임계).
- [ ] PR 생성 (배포 전 오너 확인).

## 리스크/노트
- enum ADD VALUE migration은 기존 트랜잭션과 분리 실행 필요 (Postgres 제약).
- 봇 DM은 main의 DM 권한 모델(isPrivate=true+members) 준수 — 안 그러면 봇이 DM 못 보냄.
- 스케줄러 listParticipants 호출은 enabled 클래스 & active 룸만 → 부하 낮음.
- 넛지 PIP 모드 노출은 우선 강의룸 접속 시 노출로; 채팅 탭 동시 강조는 후속 가능.
