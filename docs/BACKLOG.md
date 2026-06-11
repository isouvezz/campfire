# Backlog (이연 작업)

> 2026-04-27 코드베이스 전수 검토 후 분류한 미진행/미래 작업 목록.
> P0·P1의 일부는 이미 진행 중이며, **여기 적힌 항목은 명시적으로 후순위로 미뤄둔 것**입니다.
> 각 항목 진입 시 별도 SPEC 문서 작성 권장.

---

## P1 — 미진행 (학생/강사 일상 가치 高)

### B1. 학생 마이페이지
- **현황**: 어드민에서만 출석/녹화 조회 가능, 학생 본인 화면 없음
- **요구**:
  - 내 클래스 진행률·출석률 카드
  - 내 녹화 다운로드 목록 (강사가 공개한 것만)
  - 내 출석 기록 타임라인
  - 추후 LMS 통합 시 과제 목록 자리 마련
- **연관 파일**: `apps/web/src/app/(authenticated)/me/` (신규 라우트), `apps/web/src/components/ui/ProfileSettingsModal.tsx`
- **추정 공수**: 3~5일

### B2. 출석 강사 수동 보정 UI
- **현황**: 자동 기록(joinedAt/leftAt/duration)만, 어드민에 조회 화면 있고 편집 불가
- **요구**:
  - 어드민 클래스 상세 → 출석 탭에서 행 클릭 → 사유 입력 후 출결 변경
  - 변경 시 감사 로그 자동 기록 (`AUDIT_ATTENDANCE_OVERRIDE`)
  - 강사가 결석 사유(병결/공결) 라벨 부착
- **연관 파일**: `apps/admin/src/app/classes/[classId]/attendance/`, `apps/web/src/app/api/v1/attendance/`
- **추정 공수**: 2~3일

### B3. 시간표/캘린더
- **현황**: 클래스에 `scheduledStartAt`/`scheduledEndAt` 정도만, 일정 관리 UI 없음
- **요구**:
  - 클래스별 회차 스케줄 (Lesson 모델 신설)
  - 캘린더 뷰 (월/주) — 학생용·강사용
  - "다음 수업까지 30분" 알림 카드
  - iCal 내보내기 (선택)
- **연관 파일**: `prisma/schema.prisma` (Lesson 모델 신설), 신규 `apps/web/src/features/schedule/`
- **추정 공수**: 5~7일

### B4. 클래스 자료 라이브러리
- **현황**: 파일은 메시지 첨부에만 묻혀 있음, 강의별 자료 모음 없음
- **요구**:
  - 클래스별 "자료실" 탭 (사이드바 채팅/화상 옆)
  - 폴더 구조 (회차별, 카테고리별)
  - 파일 업로드/검색/태그
  - 댓글·읽음 표시 (선택)
- **연관 파일**: `prisma/schema.prisma` (ClassResource 모델), 신규 `apps/web/src/features/resources/`
- **추정 공수**: 5~7일

### B5. 이메일 알림
- **현황**: 웹푸시(브라우저)만, 이메일 미구현
- **요구**:
  - 트랜잭셔널 메일 발송 (Postmark / Resend / 자체 SMTP)
  - 사용자별 알림 설정 (수업 시작 30분 전, 멘션, DM, 과제 마감, 공지)
  - 템플릿 시스템 (한글)
  - 발송 이력 + 실패 재시도 큐
- **연관 파일**: 신규 `apps/api/src/notifications/email/`, `prisma/schema.prisma` (NotificationPreference 모델)
- **추정 공수**: 4~6일

---

## P2 — Phase 3 진입 전 권장 (운영·인프라)

### B6. LMS 통합 (과제·성적·수강이력)
- **ROADMAP 2.7**: 명시적 미체크 항목
- **요구**:
  - Assignment 모델 (제목, 설명, 마감, 첨부, 채점기준)
  - Submission 모델 (학생별 제출, 파일, 코멘트, 점수)
  - 강사 채점 UI (목록 → 채점 모달 → 일괄 피드백)
  - 학생 제출 UI + 마감 카운트다운
  - 진도/성적 통계 대시보드
- **선결 작업**: B1(학생 마이페이지) 완료 후 진입 권장
- **추정 공수**: 2주+

### B7. 온보딩 가이드
- **요구**:
  - 신규 가입 직후 3단계 튜토리얼 오버레이 (사이드바 → 채팅 → 화상)
  - 첫 클래스 입장 시 환영 메시지·핵심 기능 소개
  - 빈 상태(empty state) 일관 개선
  - "내 가이드 다시 보기" 옵션 (헬프 메뉴)
- **연관 파일**: 신규 `apps/web/src/features/onboarding/`
- **추정 공수**: 3~4일

### B8. E2E 테스트 (Playwright)
- **현황**: vitest unit/integration만, E2E 없음
- **요구**:
  - 핵심 플로우 5~10개 (로그인, 채널 메시지 송수신, 파일 업로드, 화상 입장, DM, 검색, 어드민 클래스 생성)
  - 헤드리스 + 헤디드 모드 모두
  - CI 통합 (배포 전 게이트)
- **연관 파일**: 신규 `tests/e2e/`
- **추정 공수**: 4~5일

### B9. 배포 자동화 — 🟡 롤백 완료 / GitHub Actions 미진행 (2026-04-28)
- **완료**: `pre-deploy.sh`(이미지 태그 보존 + DB 스냅샷), `health-check.sh`(컨테이너+API+DB), `rollback.sh`(이미지 복원 + 재기동), deploy.sh 통합 (health 실패 시 자동 롤백), RUNBOOK_ROLLBACK
- **남은 작업**: GitHub Actions 자동 배포(main 머지 → SSH), 빌드 캐시, Slack 배포 알림 — 채널 정책 결정 후 진행
- **연관 파일**: `infra/scripts/{pre-deploy,health-check,rollback}.sh`, `infra/deploy.sh`, `docs/RUNBOOK_ROLLBACK.md`

### B10. Grafana 대시보드 프로비저닝 — ✅ 완료 (2026-04-28)
- **결과**: provisioning/dashboards 마운트 + Campfire Overview 대시보드 7패널 (Socket/Video CCU·API up·Active alerts·메시지 rate·p95·error %·1h trend)
- **추가 패널 후보**: DB 커넥션 풀, LiveKit 노드별 CPU·대역폭 — 메트릭 노출 후 진행

### B11. Prometheus AlertManager — 🟡 인프라 완료 / 채널 보류 (2026-04-28)
- **완료**: AlertManager 컨테이너 + 룰 파일 5종 (ApiDown, SocketConnectionsCollapse, ChatErrorRateHigh, ChatMessageLatencyHigh, VideoParticipantsZero) + nginx /alertmanager/ 라우트
- **보류**: receivers 전부 'null' — Slack webhook / SMTP 정책 결정 후 receivers 추가만 하면 발송 시작
- **연관 파일**: `infra/docker/alertmanager.yml`, `infra/prometheus/rules/campfire.yml`

### B12. 백업 자동화 — 🟡 스크립트 완료 / OCI 자격증명 대기 (2026-04-28)
- **완료**: `backup-to-oci.sh` (S3 호환 API, docker amazon/aws-cli 사용, 호스트에 CLI 설치 불필요), 복구 RUNBOOK
- **운영자 액션 필요**: OCI Object Storage 버킷 생성 + Customer Secret Key 발급 + `.env.production`에 `OCI_STORAGE_*` 5종 추가 → cron 등록 (RUNBOOK_BACKUP §1·§3)
- **연관 파일**: `infra/scripts/backup-to-oci.sh`, `docs/RUNBOOK_BACKUP.md`

### B12-1. CI 워크플로 재도입 (`.github/workflows/ci.yml`)
- **현황**: 운영 안정화 우선을 위해 일시 제거됨 (`ccb61b8`, 2026-04-28). PR 머지 차단 게이트가 부재한 상태로, 회귀를 사람이 매번 잡아야 함
- **재도입 요건** (모두 충족 시):
  1. 운영 인프라가 1주 이상 무장애로 안정 (LiveKit·web·admin·postgres healthcheck green)
  2. typecheck/lint/test가 main에서 안정적으로 green (직전 7일 무회귀)
  3. PR 흐름이 다시 활성화 (현재 자율 진행 단발 머지가 많아 CI 가치 낮음)
- **요구**:
  - 기존 워크플로(`Typecheck / Lint / Test` + Postgres service) 그대로 복구
  - 추가로 `pnpm prisma migrate diff` 검사로 schema drift 차단
  - 컨테이너 빌드까지는 미포함 (시간 비용 큼) — B9(배포 자동화)에서 통합
- **연관 파일**: `.github/workflows/ci.yml` (재생성)
- **추정 공수**: 0.5일 (이전 워크플로 git history에서 복원 + drift 룰 추가)

---

## P3 — Nice-to-have (장기)

### B13. 다국어 (i18n)
- **현황**: 한글 하드코딩
- **요구**: next-intl 도입, 한/영 기본, 강사·학생이 외국인일 때 영어 UI
- **추정 공수**: 4~5일 (전수 번역 작업 시간 별도)

### B14. 화상 가상 배경 / 노이즈 감소
- **요구**:
  - LiveKit 클라이언트 SDK 가상 배경 모듈 통합 (BackgroundTransformer)
  - Krisp 또는 RNNoise 기반 노이즈 감소
- **추정 공수**: 3~4일

### B15. DM 미확인 인디케이터
- **현황**: 사이드바 DM 섹션은 있는데 미읽은 메시지 카운트 없음
- **요구**: 채널과 동일하게 unread badge + 정렬 (미읽은 DM 상위로)
- **연관 파일**: `apps/web/src/features/chat/components/ChatSidebar.tsx`
- **추정 공수**: 1일

### B16. 스레드 답글 알림 토스트
- **현황**: 소켓 이벤트 수신은 하지만 사용자에게 보이는 알림 UI 없음
- **요구**: 자신이 작성한 메시지에 새 스레드 답글 → 우하단 토스트 + 사이드바 인디케이터
- **연관 파일**: `apps/web/src/features/chat/hooks/useMessages.ts`
- **추정 공수**: 1일

### B17. 채팅 메시지 가상 스크롤 (조건부)
- **현황**: `useMessages.ts`의 `MAX_MESSAGES = 500`로 메모리 보호 중. 500개 mount는 modern 브라우저에서 무겁지 않음
- **트리거 조건** (셋 중 하나 이상 충족 시 검토):
  - cap을 1000+ 이상으로 올려야 하는 사용자 요구
  - 사용자 보고로 스크롤 lag이 실측됨 (체감 또는 RUM)
  - 모바일 저사양 기기에서 채팅 회귀 리포트
- **도입 시 부작용 (사전 설계 필요)**:
  - `getElementById('msg-${id}').scrollIntoView` 깨짐 (off-screen unmount) — permalink/`?msg=ID`/↑키 마지막 메시지 수정 모두 영향
  - Ctrl+F 브라우저 검색 깨짐 — 직접 검색 UI 필요
  - `MessageItem` 로컬 state(`isEditing`, 모바일 메뉴) recycling 시 손실 위험
  - 호버 액션 메뉴(`absolute -top-3.5`로 셀 밖 표시)가 가상화 셀 overflow와 충돌 가능
  - `role="log" aria-live="polite"` 스크린리더 회귀 위험
  - 이미지·링크 프리뷰 lazy load CLS — 가상화 셀 height 측정 정확도까지 영향
- **추천 라이브러리 (검토 시)**: react-virtuoso (bottom-anchored 채팅에 잘 맞음)
- **연관 파일**: `apps/web/src/features/chat/components/MessageList.tsx`, `useMessages.ts`
- **추정 공수**: 0.5~1일 + 위 부작용 회귀 테스트

### B17-1. 첨부 이미지 업로드 시 width/height 저장 (CLS 완전 제거)
- **현황**: 2026-04-29 PR로 `aspectRatio: 4/3` placeholder + onLoad 후 실측 비율로 갱신. 첫 paint 시 정확한 비율은 모름
- **요구**: `Attachment` 모델에 `width`/`height` 컬럼 추가, 업로드 시 sharp/probe로 측정 → 클라이언트는 정확한 aspect-ratio 즉시 reserve → 이미지 로드 후에도 layout shift 0
- **연관 파일**: `prisma/schema.prisma`, attachment upload route, `FileAttachment.tsx`
- **추정 공수**: 0.5일 (마이그레이션 비파괴, 기존 데이터는 4:3 fallback 그대로)

### B18. 교차클래스 멘션 실시간 알림 (다중 클래스 스태프)
- **현황**: 멘션 인앱 토스트(PR #33)·OS 알림은 `chat:message:received` 소켓 이벤트(룸 `channel:{id}`)로 트리거되는데, 클라이언트는 **이번 세션에 방문한 클래스의 채널 룸 + 전체 DM**만 가입한다(`AppShell` init/클래스 전환 시 join). → **방문하지 않은 다른 클래스 채널의 멘션은 실시간 알림이 안 뜸**. 인박스(REST `/api/v1/mentions`, 전 채널 조회)·사이드바 멘션 배지(PR #30)·DM 알림은 정상.
- **영향 범위**: **다중 클래스 스태프(강사·보조강사·매니저·운영자)만**. 일반 수강생은 1인 1클래스라 무영향 — **저우선 판단 근거**(오너, 2026-05-28).
- **근본원인**: `/api/v1/init`가 한 클래스(요청 클래스 또는 `enrollments[0]`) 채널만 반환 → 그 클래스 룸만 join. 타 클래스 채널 룸 미가입 → 이벤트 자체 미수신. 인박스는 서버에서 전 채널 조회라 무관하게 쌓임(비대칭).
- **권장 해법 (옵션 B)**: 멘션 fanout 시 각 수신자의 `user:{userId}` 룸으로 알림 이벤트를 추가 emit. 수신자는 접속 시 자동 가입(`presence-handler.ts` `socket.join(user:{id})`). 채널 룸 가입과 무관·확장성 양호(채널 전체가 아닌 멘션된 소수에게만). 선례: `class:settingsUpdated`·스레드 답글이 이미 user 룸 푸시. **Socket.io room/event = Review Gate라 오너 승인 필요.**
- **대안 (비추천)**: 로그인 시 전 클래스 채널 룸 일괄 가입 → 일반 메시지까지 fan-out 비용 증가(1000+ 동접 스케일 우려).
- **연관 파일**: `apps/api/src/socket/` (멘션 fanout 3종 + 신규 user-룸 emit), `apps/web/src/components/layout/AppShell.tsx`(수신 핸들러·토스트), `apps/web/src/lib/mention-toast.ts`
- **추정 공수**: 0.5~1일 (옵션 B)
- **트리거**: 스태프의 "다른 클래스 멘션 놓침" 피드백, 또는 다중 클래스 사용 증가

### B19. 채팅 멤버 목록에 카메라 on/off 실시간 표시 (보류, 2026-06-11)
- **요구(오너)**: 우측 사이드바 **채팅 채널 멤버 패널(MemberPanel)** 에 각 사용자가 카메라를 켰는지 실시간 표시. (강의/화상 참가자 패널은 대상 아님)
- **현황(면밀 조사)**:
  - 강의/화상 **참가자 패널(`ParticipantsPanel`)** 은 LiveKit 룸 안이라 **카메라 on/off 이미 표시 중**(`participant.isCameraEnabled`, 카메라 아이콘 렌더). 거기면 거의 공짜(실시간 보강만 ~1h).
  - **채팅 MemberPanel은 API 멤버 목록**(`/api/v1/channels/{id}/access`·`/classes/{id}/members`)이라 **LiveKit 룸 밖** → 카메라 상태 접근 경로 없음.
  - `participantStates`(mute/speaking)는 **LiveKit 룸-로컬 CustomEvent**(`useVoiceChannel.ts`) — 내가 들어간 음성 채널만, 남에게 브로드캐스트 안 됨.
  - 서버가 아는 건 **"누가 음성 채널에 있나"(참가자 목록)** 뿐(`voice/participants` 배치 + `voice:participant:changed`, LiveKit webhook). **카메라 상태는 서버에 없음**.
- **근본 과제**: 카메라 상태는 LiveKit 룸 안에서만 존재 → 룸 밖(채팅 뷰어)까지 보여주려면 **카메라 상태를 서버-브로드캐스트하는 신규 축**이 필요.
- **필요 작업**:
  1. 서버: LiveKit webhook(`track_published`/`track_unpublished` 이미 수신)에서 per-user 카메라 on/off 추적 → 클래스로 fanout(`voice:camera:changed` 류). ⚠️ **web×2 다중 레플리카**라 in-memory 불가 → Redis 또는 DB 필드(=마이그레이션 Review Gate).
  2. 클라: MemberPanel 소켓 구독 + `userId→cameraOn` 맵 + 아이콘 렌더 + 엣지(룸 퇴장/끊김 시 off).
  3. 정책: 텍스트 채널 멤버 패널이 *어느* 음성/강의 카메라를 보여줄지(클래스 전체 vs 채널 한정), 음성 미참여 멤버 처리.
  4. mute로 끄면 webhook 안 올 수 있어 토글 방식(`setCameraEnabled`=unpublish) 확인.
- **추정 공수**: **1.5~2일**(정밀 실시간). 가벼운 버전(배치 응답에 cameraOn 추가 + `voice:participant:changed` 재조회, 토글 지연 감수)은 **~1일**.
- **연관 파일**: `apps/web/src/features/chat/components/MemberPanel.tsx`, `apps/web/src/app/api/v1/livekit/webhook/route.ts`, `apps/web/src/app/api/v1/voice/participants/route.ts`, `apps/api/src/socket/voice-handler.ts`, `apps/web/src/features/voice/hooks/useVoiceChannel.ts`
- **트리거**: 오너 재요청 시. 진입 시 정밀도(실시간 vs 지연)·범위(클래스 전체 vs 채널) 먼저 결정.

---

## 진입 전 체크리스트

각 항목 시작 시:
1. ROADMAP·BACKLOG에서 해당 항목 마크 (`[ ]` → `[진행중]`)
2. `docs/spec-{name}.md` 작성 (요구·UI 와이어·API 계약)
3. 필요한 ADR 작성 (새 모델·외부 서비스 도입 시)
4. 추정 공수 1.5배 버퍼 — 화상/실시간 영역은 2배

## 우선순위 재조정 트리거

- 강사·수강생 인터뷰 결과 (ROADMAP Phase 0 미완료 항목)
- 실제 클래스 운영 중 발견된 페인 포인트
- 보안 감사 추가 발견 사항

---

## 변경 이력

- **2026-06-11**: B19 (채팅 멤버 목록 카메라 on/off 실시간 표시) 추가 — 오너 요청 후 면밀 조사 → **보류**. 강의/화상 참가자 패널은 이미 표시 중이나, 채팅 MemberPanel은 LiveKit 룸 밖이라 카메라 상태 서버-브로드캐스트 신규 축 필요(web×2 다중레플리카=Redis/DB). 정밀 실시간 1.5~2일, 가벼운 버전 ~1일.
- **2026-05-28**: B18 (교차클래스 멘션 실시간 알림) 추가 — 멘션 인앱 토스트(PR #33) 작업 중 확인된 갭. 학생 1인 1클래스라 저우선, 다중 클래스 스태프만 대상. 권장 해법은 옵션 B(per-user 푸시, Socket.io Review Gate).
- **2026-04-29**: B17 (채팅 메시지 가상 스크롤) + B17-1 (첨부 이미지 width/height 저장) 추가 — 채팅 초기 스크롤 jank fix(visibility-hidden + aspect-ratio placeholder + LinkPreview skeleton) 후 잔여 개선 항목 보관. B17은 cap 1000+ 또는 사용자 lag 보고가 트리거.
- **2026-04-29**: B12-1 (CI 워크플로 재도입) 추가 — Session 13 코드 리뷰 후속, ADR-006 머지와 함께 정합성 회복.
- **2026-04-28**: B9 롤백 자동화·B10 Grafana 프로비저닝 완료, B11 AlertManager 인프라 완료(채널 보류), B12 백업 스크립트 완료(자격증명 대기). 실교육 파일럿 진입 준비.
- **2026-04-27**: 초안 작성. P0·P1 일부 진행 중, 나머지를 여기로 이연.
