# 강의 카메라 상태 모니터링 + 미점등 알림 — Spec

작성: 2026-05-22 · 브랜치: feature/camera-status-monitoring

## 목표
강의 중 참가자의 카메라 ON/OFF를 실시간 파악하고, 일정 시간 이상 카메라를
끈 사용자를 매니저+ 권한자에게 봇 DM + 인앱 알림으로 통보한다.

## 결정사항 (오너 확정)
- 기능 master on/off: 클래스 설정의 **enabled 토글** (꺼져 있으면 폴링/알림/넛지 전부 미동작).
- 대상: **현재 강의룸에 접속한 사용자만** (listParticipants 기반 → 자동 충족).
- 알림 전달: 매니저+ 수신자에게 **봇 DM + 인앱 알림 둘 다**.
- **당사자 넛지**: 임계 초과 시 카메라 끈 본인에게도 **무시 못 할 큰 오버레이 + "카메라 켜기" 버튼** 노출.
- 반복: **임계 초과 시 1회** (ON→OFF 재발생 시 재알림). 매니저 알림·당사자 넛지 모두 동일.
- 설정 위치: **클래스 설정에 '카메라 감지' 섹션** (클래스별 독립).
- 멀티디바이스: 한 userId의 여러 identity 중 **카메라 하나라도 ON이면 ON**.

## 부가 변경 (요청 1번)
- 채팅/강의 PiP **기본 테두리 색상 → `#ff60004d`** (드래그 이동 시 ring 색상은 현행 유지).
  - 대상: VideoRoom.tsx PiPView 컨테이너 border, 채팅 PiP(있다면 동일 컴포넌트).

## 판정 메커니즘 — cron 폴링 (webhook 아님)
LiveKit webhook은 track_published/unpublished만 신뢰 가능하고 **track_muted/
unmuted는 표준 webhook 이벤트가 아니라** 카메라 mute-only 끔을 놓침. 따라서
**스케줄러가 RoomService.listParticipants를 주기 폴링**해 권위 있는 상태로 삼는다.
(기존 voice-participant-sync 패턴 재사용.)

- 주기: **1분** (cron-registry, apps/api). config.enabled=true인 클래스만 대상.
- 대상: active 강의룸 `class-{classId}` (현재 참가자 있는 룸).
- 각 participant identity → `parseUserId`로 userId 매핑.
  camera ON = Camera source 트랙 존재 && !muted.
- userId별 집계: **하나라도 ON → ON**.

## 데이터 모델 (Prisma)
```prisma
model CameraState {
  id        String   @id @default(uuid())
  classId   String   @map("class_id")
  userId    String   @map("user_id")
  isOn      Boolean  @default(true) @map("is_on")
  lastOffAt DateTime? @map("last_off_at")  // OFF 전환 시각 (경과시간 계산)
  lastOnAt  DateTime? @map("last_on_at")
  alertedAt DateTime? @map("alerted_at")   // 임계 초과 1회 알림 발송 시각 (ON 복귀 시 null)
  updatedAt DateTime  @updatedAt @map("updated_at")

  class Class @relation(fields: [classId], references: [id], onDelete: Cascade)
  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([classId, userId])
  @@index([classId])
  @@map("camera_states")
}

model CameraAlertConfig {
  id              String   @id @default(uuid())
  classId         String   @unique @map("class_id")
  enabled         Boolean  @default(false)
  thresholdSec    Int      @default(300) @map("threshold_sec")  // 기본 5분
  recipientUserIds String[] @map("recipient_user_ids")          // 매니저+ userId 목록
  updatedAt       DateTime @updatedAt @map("updated_at")

  class Class @relation(fields: [classId], references: [id], onDelete: Cascade)
  @@map("camera_alert_configs")
}

enum NotificationType {
  THREAD_REPLY
  GROUP_MENTION
  CAMERA_OFF_ALERT   // 추가
}
```
migration: camera_states, camera_alert_configs 테이블 + NotificationType enum 값 추가.

## 상태 전이 + 알림 로직 (스케줄러)
폴링 1회마다 각 active 강의룸에 대해:
1. listParticipants → userId별 camera 집계.
2. CameraState upsert:
   - ON→OFF: isOn=false, lastOffAt=now, alertedAt=null.
   - OFF→ON: isOn=true, lastOnAt=now, lastOffAt=null, alertedAt=null.
   - 변화 없으면 skip(updatedAt만).
3. 임계 검사: config.enabled && !isOn && lastOffAt &&
   (now - lastOffAt >= thresholdSec*1000) && alertedAt == null
   → (a) 매니저 알림 발송 (b) 당사자 넛지 socket emit → alertedAt=now.
4. 룸에서 빠진(=listParticipants에 없는) userId의 CameraState는 정리(삭제 or isOn 무관 — leave 시 row 제거).

## 알림 발송
recipientUserIds(매니저+ 검증) 각각에게:
- **봇 DM**: bot user(globalRole BOT) ↔ recipient DM 채널 보장
  (`dm:botId:recipientId`, isPrivate=true + ChannelMember 2명) → 메시지 생성
  "📷 {userName}님이 {분}분째 카메라를 끄고 있습니다 ({className})".
  (DM 권한 모델은 main의 dm/_lib 재사용.)
- **인앱 알림**: Notification(type=CAMERA_OFF_ALERT, userId=recipient,
  payload에 classId/targetUserId/offSince). NotificationInbox가 표시.

## 당사자 넛지 (카메라 끈 본인)
- 임계 초과 시 스케줄러가 `user:{userId}` 소켓룸에 `video:camera-nudge` emit
  (payload: classId, offMinutes).
- 클라이언트(VideoRoom): 본인이 강의룸 접속 중이면 **무시 못 할 큰 오버레이**
  노출 — 화면 중앙 dim 배경 + 큰 카메라 아이콘 + "카메라가 N분째 꺼져 있어요.
  켜주세요" + **[카메라 켜기] 버튼**(setCameraEnabled(true) 직접 호출).
- 자동 해제: 카메라 ON 되면 즉시 숨김(로컬 track 상태 감지). 닫기 버튼도 제공하되
  강조 색/크기로 무시 어렵게.
- 채팅 탭(PiP 모드)일 때도 보이도록: 넛지는 VideoRoom 레벨에서 mode 무관 렌더
  (또는 강의 탭으로 유도하는 토스트 + PiP 강조). 기본은 강의룸 접속 중 노출.

## 조회 뷰 (매니저+)
- 진입: 강의실 더보기 메뉴 → "카메라 현황" (출입 기록 옆).
- API: `GET /api/v1/classes/[classId]/camera-status` (매니저+ 게이트).
  현재 강의룸 listParticipants 실시간 조회 → userId별 ON/OFF + OFF 경과초.
  (CameraState DB도 fallback이나 실시간 정확도 위해 live 우선.)
- UI: 모달. 참가자별 아바타 + 이름 + ON(초록)/OFF(회색, "N분째") 뱃지.

## 설정 UI
ClassSettingsModal 새 탭 `CameraDetectionTab`:
- 활성 토글 (enabled)
- 임계시간 입력 (분 단위 → thresholdSec)
- 수신자 멀티셀렉트 (해당 클래스 매니저+ 멤버 목록에서 선택)
- 저장 API: `PUT /api/v1/classes/[classId]/camera-alert-config` (매니저+/ADMIN).

## 권한
- 조회 뷰·설정: 매니저+(INSTRUCTOR/ASSISTANT/MANAGER) 또는 ADMIN.
- 수신자: 매니저+ 멤버만 선택 가능(서버 검증).

## 작업 분할 (구현 순서)
1. PiP 테두리 색상 (#ff60004d) — 독립, 빠름.
2. Prisma 모델 + migration (CameraState, CameraAlertConfig, enum).
3. camera-state-monitor 스케줄러 (1분 폴링 + 전이 + 임계 → 매니저 알림 + 당사자 넛지 emit).
4. 알림 발송 유틸 (봇 DM + Notification).
5. 당사자 넛지 — 소켓 이벤트 + VideoRoom 오버레이(카메라 켜기 버튼, 자동 해제).
6. 설정 API + CameraDetectionTab UI (master 토글/임계/수신자).
7. 조회 API + 카메라 현황 모달 + 더보기 메뉴 진입점.
8. 단위 테스트(집계/전이/임계 로직), verify.

## 미해결/검토
- 폴링 30초 → OFF 경과시간 ±30초 오차 허용.
- 봇 DM 스팸 방지: 임계 1회만(alertedAt) + ON 복귀 시 reset로 충족.
- listParticipants 호출 비용: active 강의룸만 대상이라 부하 낮음.
