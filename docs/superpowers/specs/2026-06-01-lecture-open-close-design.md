# 강의 명시적 개폐 + AI 요약 토글 설계

- 날짜: 2026-06-01
- 상태: 승인됨 (브레인스토밍 완료)
- 범위: 강의(화상)를 모더레이터가 명시적으로 열고 닫는 수명주기, AI 요약(STT) on/off, 녹화 연동, 사이드바·녹화 모니터링 UI 변경

## 배경

현재 강의(LiveKit 룸)는 **명시적 "열기" 액션 없이** 첫 토큰 요청 시 암묵 생성되며, 등록된 누구나 입장할 수 있다. 사이드바 LIVE 배지는 LiveKit `listParticipants` 참가자 수(`participantCount > 0`)를 30초 폴링해 계산한다. 녹화(egress mp4)는 `track_published` webhook에서 `Class.recordingSchedule` 시간창으로 게이팅되고, 1분 크론(`recording-schedule-stop`)이 창 밖에서 자동 종료한다. AI 요약의 재료가 되는 STT는 브라우저→Daglo 직접 WebSocket **라이브 스트림**(`SttBridge`, 모더레이터 전용)으로, egress 녹화 파일과는 **별개 파이프라인**이다.

요구사항: 모더레이터(매니저/강사/보조강사)가 강의를 **명시적으로 열어야** 멘토·수강생이 입장할 수 있게 하고, 열 때 **AI 요약 활성화** 여부를 선택하며, **마지막 모더레이터 퇴장 시 자동으로 닫히게** 한다. 녹화 수명주기를 강의 개폐에 연동하고(기존 시간창 설정 은퇴), 녹화 모니터링에서 AI on/off를 구분해 보여준다.

## 결정 사항 (브레인스토밍)

1. **상태 모델 = 접근 A (가벼운 컬럼)**: `Class`에 개폐 상태 컬럼, `Recording`에 AI 플래그. `LectureSession` 1급 모델은 Phase 2로 보류.
2. **명시적 열기/닫기 토글**: 모더레이터가 "강의 열기" 버튼으로 열고(이때 AI 체크박스), "강의 닫기" 버튼 또는 모더레이터 전원 퇴장으로 닫는다. 입장과 개폐 상태는 개념상 분리되나, **여는 행위가 곧 입장**(아래 결정 3)이다.
3. **열기 = 입장 결합**: 모더레이터가 여는 순간 본인도 룸에 입장한다. "open인데 모더레이터 0명" 공백을 없애기 위함. 학생·다른 모더레이터는 열린 동안 자유 입장.
4. **AI 요약 비활성화 시**: 라이브 STT(Daglo) 송출 자체를 끄고(요약 재료 미생성), 녹화 파일명에 `-nonai` 접미사를 붙이며, `Recording.aiSummaryEnabled=false`로 기록.
5. **AI 체크박스 기본값 = ON** (현행 동작 유지).
6. **녹화 수명주기 = 강의 개폐 연동**: 강의 열림 시 (트랙 publish되면) 녹화 시작, 강의 닫힘 시 종료. `recordingSchedule` 크론+webhook 게이팅 로직 은퇴(컬럼은 비파괴로 잔존).
7. **닫힘 시 잔류자**: LiveKit 룸 종료(`deleteRoom`)로 전원 연결 해제 + "강의가 종료되었습니다" 안내. 녹화·STT도 함께 종료.

## 데이터 모델 변경 (⚠️ Review Gate: Prisma 마이그레이션 — 오너 승인 필요)

```prisma
model Class {
  // ...기존 필드...
  lectureOpen       Boolean   @default(false) @map("lecture_open")
  lectureAiEnabled  Boolean   @default(true)  @map("lecture_ai_enabled")
  lectureOpenedAt   DateTime? @map("lecture_opened_at")
  lectureOpenedById String?   @map("lecture_opened_by_id")
  // recordingSchedule 컬럼은 유지하되 더 이상 읽지 않음(비파괴)
}

model Recording {
  // ...기존 필드...
  aiSummaryEnabled  Boolean   @default(true) @map("ai_summary_enabled")
}
```

- `lectureOpenedById`는 감사용 단순 문자열(FK 미설정 — POC 단순화). 기존 패턴(예: 단순 id 보관) 따름.
- 마이그레이션은 워크트리에 DB가 없으므로 `prisma migrate diff`로 오프라인 생성([[reference_offline_prisma_migration]]), 적용은 오너 승인 후.

## 권한 / 공유 헬퍼

- `packages/shared/src/role-presentation.ts`의 기존 `isLectureModerator(role)` (`INSTRUCTOR`/`ASSISTANT`/`MANAGER`) 재사용.
- 신규 순수 함수 `shouldCloseLecture(remainingRoles: ClassRole[]): boolean` — 남은 참가자 역할 배열에 모더레이터가 하나도 없으면 `true`. 단위 테스트 대상. (packages/shared에 배치해 web/api 공유 가능하되, 우선 사용처는 apps/web webhook.)

## 백엔드

### 강의 열기/닫기 엔드포인트 (apps/web)

- `POST /api/v1/classes/[classId]/lecture/open` — 권한: `isLectureModerator`. body `{ aiSummaryEnabled: boolean }`.
  - 트랜잭션: `Class.update({ lectureOpen: true, lectureAiEnabled, lectureOpenedAt: now, lectureOpenedById: session.user.id })`.
  - 이미 열려 있으면(다른 모더레이터가 연 상태) 멱등 200 반환(상태 변경 없음, 기존 aiEnabled 유지).
  - 응답: `{ data: { open: true, aiSummaryEnabled } }`.
- `POST /api/v1/classes/[classId]/lecture/close` — 권한: `isLectureModerator`. **닫기 루틴** 호출(아래). 응답 `{ data: { open: false } }`.

### 닫기 루틴 (공통, 멱등) — `closeLecture(classId)`

순서:
1. 진행 중 egress 있으면 `stopEgress`([[apps/web/src/lib/recording-egress.ts]] 패턴 재사용).
2. `RoomServiceClient.deleteRoom(roomName)` — 전원 연결 종료(`roomName = class-${classId}`).
3. `Class.update({ lectureOpen: false, lectureOpenedAt: null, lectureOpenedById: null })`.

이미 닫힌 경우(`lectureOpen=false`) 조기 반환(중복 호출 안전). 명시적 close와 자동 close(webhook)가 경합해도 멱등.

### 토큰 라우트 접근 제어 (apps/web/src/app/api/livekit/token/route.ts)

- 비(非)모더레이터가 `lectureOpen=false`인 클래스에 토큰 요청 → **403** ("강의가 아직 시작되지 않았습니다").
- 모더레이터는 닫힘 상태에서도 허용(여는 주체).

### 마지막 모더레이터 퇴장 자동 닫힘 (⚠️ Review Gate: LiveKit webhook — 오너 승인 필요)

`apps/web/src/app/api/v1/livekit/webhook/route.ts`의 `participant_left` 핸들러에 추가:
1. `lectureOpen=true`인 경우에만 동작.
2. `listParticipants(roomName)`로 남은 참가자 identity 수집. identity는 `user.id` 또는 `userId:viewer-{nonce}` 형태 → `:` 앞 user.id 추출, 중복 제거.
3. 해당 user.id들의 `Enrollment.role`(classId) 조회 → `shouldCloseLecture(roles)` true면 `closeLecture(classId)` 호출.
4. `deleteRoom`이 유발하는 `room_finished`의 기존 cleanup(dwell/voice 동기화)은 멱등이라 충돌 없음.

### 녹화 시작 게이팅 교체 (apps/web webhook `track_published`)

- 기존: `isRecordingEnabled()` + `isOutsideRecordingWindow(recordingSchedule)` 검사.
- 변경: `isRecordingEnabled()` + **`lectureOpen === true`** + 이미 녹화 중 아님.
- egress 시작 시 `Class.lectureAiEnabled`를 읽어 파일명/플래그 결정(아래).

### 녹화 파일명 + AI 플래그 (apps/web/src/lib/recording-egress.ts)

- 파일명 빌더에 `aiEnabled` 인자 추가:
  - `aiEnabled=true`: `recordings/${classId}/{room_name}-{time}.mp4` (현행).
  - `aiEnabled=false`: `recordings/${classId}/{room_name}-{time}-nonai.mp4`.
- 순수 함수로 분리해 단위 테스트(`buildRecordingFilepath(classId, aiEnabled)`).
- Recording 행 생성 시(egress started 동기화 지점) `aiSummaryEnabled = lectureAiEnabled` 기록.

### 스케줄 로직 은퇴

- `apps/api/src/scheduler/recording-schedule-stop.ts` 크론 등록 해제(또는 no-op화) — 강의 닫힘이 종료를 담당.
- webhook의 `isOutsideRecordingWindow` 게이팅 제거.
- `recordingSchedule` 컬럼·`camera-capture-schedule.ts` 타입은 카메라 캡쳐 스케줄과 공유될 수 있으므로 **삭제하지 않음**; 녹화 경로에서만 참조 제거.

## 프론트엔드

### 강의 열기 화면 (모더레이터, 닫힘 상태)

- `apps/web/src/features/video/components/VideoPanel.tsx`: `lectureOpen=false` && 모더레이터 → 기존 `LecturePrejoin`을 확장한 **"강의 열기"** 모드. 기기 미리보기 + 마이크 레벨(현행 prejoin) + **`AI 요약 활성화` 체크박스(기본 체크)**. 버튼 라벨 "강의 열기 및 참여".
- 클릭 → `POST .../lecture/open { aiSummaryEnabled }` 성공 후 선택 기기로 룸 입장(기존 prejoin→join 인계 흐름 재사용, [[project_lecture_prejoin]]).
- 모더레이터가 **이미 열린** 강의에 들어갈 때: "강의 열기"가 아닌 일반 prejoin(체크박스 없음)로 입장.

### 강의 닫기 버튼 (모더레이터, 룸 내부)

- 룸 툴바(`VideoRoom`)에 모더레이터 전용 **"강의 닫기"** 버튼 → 확인 후 `POST .../lecture/close`.

### 닫힘 시 잔류 클라이언트 처리

- `deleteRoom`으로 LiveKit `Disconnected`(reason) 수신 → "강의가 종료되었습니다" 오버레이 후 채팅 탭/목록으로 복귀. 모더레이터 본인의 명시적 닫기는 자체 네비게이션.

### 비모더레이터 닫힘 상태 진입

- `lectureOpen=false`에서 수강생/멘토가 `/c/{id}/video` 직접 진입 → 입장 UI 대신 "강의가 아직 시작되지 않았습니다" 안내(토큰 403과 일관).

### 사이드바 LectureEntry

- `apps/web/src/components/layout/sidebars/LectureEntry.tsx`: `useLectureStatus`가 새 상태 엔드포인트를 읽도록 변경.
- 열림: 기존 LIVE 배지(현행 유지).
- 닫힘: **비클릭**(disabled 스타일) + LIVE 대신 **"강의 준비 중"** 라벨.

### 강의 상태 엔드포인트 (사이드바·패널 공용)

- `GET /api/v1/classes/[classId]/lecture-status` 응답을 `{ open: boolean, aiSummaryEnabled: boolean }`로 교체(기존 `{ isLive, participantCount }` 대체). `Class.lectureOpen` 직접 읽어 LiveKit 폴링 제거.
- `useLectureStatus` 훅 반환 형태 변경(`isLive` → `open`) — 사용처 동기 수정.

### AI(STT) 게이팅

- `apps/web/src/features/video/components/SttBridge.tsx` 마운트 조건에 `aiEnabled` 추가: 기존(enabled prop + `NEXT_PUBLIC_STT_ENABLED` + 모더레이터)에 더해 **강의 `aiSummaryEnabled=true`**일 때만. aiEnabled는 상태 엔드포인트/룸 컨텍스트로 전달.

### 녹화 모니터링 뷰

- `apps/web/src/features/recordings/components/RecordingsView.tsx` 테이블에 **"AI 요약" 컬럼** 추가: `aiSummaryEnabled ? "AI 요약"(배지) : "요약 안 함"(중립 배지)`. 데이터 출처 = `Recording.aiSummaryEnabled`(파일명 파싱 아님).
- `useRecordings` 훅·recordings API 응답에 `aiSummaryEnabled` 포함.

### 설정 모달

- `apps/web/src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx`에서 **`RecordingScheduleSection` 제거**(렌더·상태·저장 와이어링 정리). `RecordingScheduleSection.tsx`·`ScheduleRulesEditor`가 녹화 외에 미사용이면 함께 정리, 카메라 캡쳐 스케줄과 컴포넌트 공유면 보존.

## 데이터 흐름 요약

- **열기**: 모더레이터 prejoin "강의 열기" → POST open → `Class.lectureOpen=true`,`lectureAiEnabled` → 모더레이터 입장 → 트랙 publish webhook → (lectureOpen && AI 반영) egress 시작 + Recording 행 → 사이드바 LIVE.
- **학생 입장**: lectureOpen=true → 토큰 200 → 입장.
- **AI off**: SttBridge 미마운트(STT 미송출) + 파일명 `-nonai` + Recording.aiSummaryEnabled=false → 녹화뷰 "요약 안 함".
- **닫기(명시/자동)**: closeLecture → stopEgress → deleteRoom(전원 종료) → lectureOpen=false → 사이드바 "강의 준비 중" → 잔류자 "강의가 종료되었습니다".

## 권한 / 엣지

- 열기/닫기: `isLectureModerator`만. 그 외 403.
- 비모더레이터 + 닫힘: 토큰 403, UI는 안내만.
- 재오픈: 닫은 뒤 다시 열면 새 세션 — AI 선택·녹화 새로 시작.
- 동시 모더레이터: 두 번째 모더레이터는 열기 다이얼로그 없이 일반 입장. 첫 오픈의 aiEnabled가 세션 동안 고정.
- 명시적 close와 last-leave 자동 close 경합 → closeLecture 멱등(이미 닫힘이면 no-op).
- `deleteRoom` → `room_finished` → 기존 dwell/voice cleanup 멱등, 중복 닫기 없음.
- 모더레이터가 열고 곧바로 브라우저 종료(트랙 미publish) → participant_left에서 모더레이터 0명 판정 시 자동 닫힘으로 회수.

## 테스트

- 단위: `shouldCloseLecture`(모더레이터 잔류/전무), `buildRecordingFilepath`(aiEnabled on/off 접미사), 강의 상태 직렬화.
- API: open(모더레이터만·상태 set·멱등), close(상태+stopEgress+deleteRoom 호출), 토큰 라우트(닫힘+학생 403 / 모더레이터 200 / 열림+학생 200).
- webhook: `participant_left` 모더레이터 잔류 시 미닫힘 / 0명 시 closeLecture 호출. `track_published`가 lectureOpen 게이팅 따름.
- 컴포넌트: `LectureEntry` 닫힘(비클릭+"강의 준비 중")/열림(LIVE), 열기 다이얼로그 AI 체크박스(기본 ON), `RecordingsView` AI 배지(on/off), `GeneralTab`에서 RecordingScheduleSection 제거.
- (선택) Playwright: 모더레이터 열기 → 학생 입장 → 닫기 → 학생 강제 종료 안내.

## 비범위 (Out of scope)

- `LectureSession` 1급 모델·세션 이력 테이블(Phase 2).
- AI 요약 생성 자체(Phase 2 배치) — 본 작업은 STT on/off + `-nonai` 마킹 + 녹화뷰 구분까지.
- 예약 자동 개폐, 강의 일정표, 입장 대기실(waiting room).
- `recordingSchedule` 컬럼·카메라 캡쳐 스케줄 기능 변경.

## Review Gate 항목 (오너 승인 필요)

1. **Prisma 마이그레이션**: `Class`(lecture_open/ai_enabled/opened_at/opened_by_id) + `Recording`(ai_summary_enabled).
2. **LiveKit webhook 수정**: `participant_left` 자동 닫힘(`deleteRoom`) + `track_published` 게이팅 교체.
