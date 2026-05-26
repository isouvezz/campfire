# 전범위 코드리뷰 루프 (2026-05-25 야간 → 2026-05-26 09:00 KST)

> 루프 인계 문서. 오케스트레이터가 영역별 리뷰 서브에이전트(read-only)로 findings 수집 →
> SAFE/RISKY 분류 → SAFE는 검증된 팀루프로 수정·배포, RISKY는 누적 후 **루프 종료 무렵(08:00~09:00) 재확인**.

## 정책
- **목표**: 2026-05-26 09:00 KST까지 전범위 코드리뷰 + 버그 발굴.
- **배포**: 운영 무위험(SAFE)만 자동 머지+배포. 회귀위험(RISKY)은 보류 → 루프 끝날 때 오너 재확인 후 진행.
- **원칙**: 니트픽 금지(실 correctness·보안·에러처리·데이터정합·명백한 품질만). 각 항목 실제 코드 재확인. 검증: typecheck+eslint+관련 vitest. 커밋 한글 시작(commitlint).
- **금지영역(수정=RISKY·보류)**: Prisma migrations, NextAuth core, Socket.io room/event 서버, LiveKit token/webhook, .env, deploy.sh. **lounge**(활성 PR #266~274)는 리뷰만.

## SAFE 판정 기준 (자동 배포 허용)
- 무음 실패(빈 catch)에 로깅/토스트 추가, 명백한 null/경계 가드, 검증된 dead code 제거,
  타입 안전성(any 제거), 오타·잘못된 상수, 격리된 소버그+테스트 동행, 누락 import 정리.
- 기존 동작을 바꾸지 않고 명백히 안전한 것만.

## RISKY 판정 (보류 → 재확인)
- 인증/권한 게이트, DB 쿼리/스키마 동작 변경, 실시간/소켓/LiveKit, 대규모 리팩터,
  기존 동작 변경, 금지영역, 회귀 가능성이 조금이라도 있는 것.

---

## Findings (영역별) — 모두 처리 전 실제 코드 재확인 필수(리뷰 오독 가능)

### 1차 웨이브 (chat / web-api / shared-lib / video-voice)
SAFE 후보:
- [x] W1-S1 notification-settings bare localStorage → safeLocalStorage 래퍼. (d7bac78 #341)
- [x] W1-S2 kst-date parseKstDateToUtc 잘못된 달력일 rollover → 검증. (d7bac78 #341)
- [x] W1-S3 users/me PATCH statusExpiresAt 무효 날짜 → isNaN 가드. (d7bac78 #341)
- [~] W1-S4 useMessages editMessage originalContent — **재확인 결과 버그 아님**(setMessages 업데이터가 동기 설정, ack는 네트워크 후라 항상 올바른 롤백). skip.
- [ ] W1-S5 tiptap-validation depthExceeded 후 형제 순회 계속(대형 문서 DoS 경미). early-exit. (저가치)
RISKY(보류):
- [~] W1-R1 useMessages handleThreadReplied 송신자 replyCount 이중증가 주장 → **2026-05-26 재확인 결과 버그 아님(오독), 기각.** 증가 경로는 둘뿐: ①로컬 `thread-reply-added`→handleThreadReply(useMessages.ts:414), ②소켓 `chat:thread:replied`→handleThreadReplied(useMessages.ts:295). 송신자는 REST 성공 후 ①(로컬 +1)만 받고, 서버 핸들러(apps/api/src/socket/chat-handler.ts:591)가 `io.to()`가 아닌 **`socket.to()`로 송신자 소켓을 제외** broadcast하므로 ②는 발동 안 함 → 송신자 정확히 +1. 타 참가자는 ②만 받아 +1. 멀티탭도 탭별 ①/② 분리로 일관. 이전 P1-6 '정상' 결론 유지. (리뷰가 `socket.to()` sender 제외를 놓침)
- [ ] W1-R2 ChatPanel markAsRead 타이머가 messages 배열 re-ref마다 리셋 → 활성 채널서 읽음표시 안됨. deps를 messages[0]?.id로.
- [ ] W1-R3 channel-categories POST position write-race(동시요청 동일 position). $transaction.
- [ ] W1-R4 recording DELETE: ABORTED 먼저 쓰고 LiveKit 호출 실패 시 500+DB 불일치. 응답 shape.
- [ ] W1-R5 socket-emitter.ts Redis 재연결 시 dead emitter 캐시 race → broadcast 유실. (realtime infra)
- [ ] W1-R6 (P0) camera/store isInRoom를 AppShell effect에서 async 설정 → 룸 입장 시 raw getUserMedia와 LiveKit 카메라 동시점유 윈도우. connect 성공 시 동기 설정.
- [ ] W1-R7 ParticipantStatusOverlay 참가자 인스턴스 교체(재연결) 시 리스너 미갱신 → stale 상태.
- [ ] W1-R8 VoiceControlBar deafen 핸들러 stale 클로저(재연결 엣지).
- [ ] W1-R9 useCameraCapture 캡처 타임아웃 시 off-screen <video>+MediaStream 누수(finally 미정리).
- [ ] W1-R10 FocusedAside Tile이 TrackMuted/Unmuted 미구독 → 카메라 mute 시 타일 stale.
- [ ] W1-R11 VoiceControlBar 마이크/카메라/화면공유 토글 에러 무처리(무음 실패) → VideoControlBar처럼 try/catch+toast. (R4-1 동일 부류)
- [ ] W1-R12 unread 라우트 DM `contains: userId` false-positive(부분일치). isDmParticipant 필터. (저빈도)
- [~] W1-X1 ThreadPanel fetchingRef — 리뷰 에이전트 자체 철회(로직 정상). 무시.

### 2차 웨이브 (admin / apps-api / settings·layout·camera·ui)
SAFE:
- [x] W2-S1 admin private-channels load 에러배너 + forceDelete in-flight. (6fe0c31)
- [x] W2-S2 admin classes delete res.ok 확인. (6fe0c31)
- [x] W2-S3 admin users loadActivity·settings loadSettings·groups remove 에러/가드. (6fe0c31)
- [x] W2-S4 admin cron-jobs toggle/trigger in-flight disable. (6fe0c31)
- [x] W2-S5 AnnouncementChannelsTab reload try/catch (무한스피너 방지). (9b4692e)
- [x] W2-S6 GroupsTab 멤버 remove in-flight 가드. (9b4692e)
- [x] W2-S7 DailyPopupViewer ESC 닫기(동일 dismiss 경로). (9b4692e)
- [x] W2-S8 AppShell handleDeleteChannel 에러 res.json catch. (9b4692e)
RISKY(보류·확인):
- [ ] W2-R1 ⚠️(중요) apps/api async 소켓 핸들러 try/catch 누락 → DB blip 시 프로세스 크래시(전체 실시간 다운). class:room:join(presence-handler:94), channel:created/deleted(chat-handler:598,617), breakout:create(breakout-handler:53). 가산적 try/catch지만 소켓핸들러=금지영역. W2-S9(전역핸들러)로 크래시 방어 가능.
- [ ] W2-S9 (apps/api) 전역 process.on('unhandledRejection') 안전망. **소켓서버 재시작 필요 → W2-R1과 묶어 확인.**
- [ ] W2-S10 (apps/api) cron-registry update 실패 시 RUNNING 고아+무음. try/finally. (apps/api 재시작)
- [ ] W2-R2 admin private-channels window.confirm/alert → ConfirmDialog+toast.
- [ ] W2-R3 admin classes archive 토글 in-flight 가드.
- [ ] W2-R5 AppShell handleUpdate/DeleteChannel selectedChannel dep churn. 저가치.
- [~] W2-R4 lounge-chat delete — lounge 제외 skip.
- [~] W2-X1 useAutoIdle / W2-X2 breakout disconnect — 에이전트 철회/소켓핸들러.

### 3차 웨이브 (API 데이터정합 / React 훅·effect 횡단)
SAFE:
- [x] W3-S1 mentions GET: message include에 deletedAt:null 없음 → soft-delete된 멘션 메시지 내용 노출. 필터 추가. `mentions/route.ts:46-64`
- [x] W3-S3 MessageList targetMessageId 스크롤 effect가 sorted 변경(새 메시지)마다 재실행 → scrollIntoView 반복+setTimeout 누수. scrolledRef 가드+cleanup. `MessageList.tsx:552`
- [~] W3-S2 MessageList editContent dep — 실사용상 항상 정상(동기 set). 저가치, skip.
- [~] W3-S4 unread take:100 채널 cap — 클래스당 100+ 채널 드묾. 저가치 보류.
RISKY(보류·확인):
- [ ] W3-R2 favorite/channel POST position write-race(동시요청 동일 position). $transaction. (channel-categories R3와 동일부류)
- [ ] W3-R3 useCameraCapture 소켓 정적 토큰(auth 콜백 아님) → JWT TTL 후 재연결 거부, 장시간 강의서 카메라 캡쳐 무음 중단. useSocket처럼 콜백형. (소켓/auth)
- [ ] W3-R4 recording DELETE classId 미스코프(admin전역이라 저영향), DM classId 임의 enrollment(저영향), channels/unread N+1(perf). 저우선.
- [~] W3-R1 (P0주장) channels GET이 학생 필터 → **기각, 오독**: canManageChannelMeta는 공개채널 전원 true(channel-access.ts:46). 학생 정상 수신(테스트·관측 일치).

## 진행 로그
- 22:32 루프 시작, 백로그 작성. 1차 웨이브(4영역).
- 22:48 SAFE 1차(W1-S1/2/3) 머지 #341.
- 23:15 2차 웨이브(admin/apps-api/설정) findings.
- 23:35 SAFE 2차(W2-S1~S8) admin 6fe0c31 + web 9b4692e. 배포 consolidation 대기.
- RISKY 누적(W1-R*, W2-R1/R2/R3, apps/api 소켓핸들러 크래시건) → 08:00~09:00 확인.

- 23:10 3차 웨이브(API정합/React횡단). W3-R1 P0 오독 기각. SAFE-3(W3-S1/S3) c9ee6d9.
- RISKY 누적: W1-R*, W2-R1(소켓 크래시)/R2/R3, W3-R2(position race)/R3(카메라 소켓토큰)/R4. → 08:00~09:00 확인.
