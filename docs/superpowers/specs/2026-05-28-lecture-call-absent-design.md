# 강의 학습자 호출(미참여 수강생 DM 자동 발송) 설계

> 작성: 2026-05-28 / 상태: 설계 확정(구현 대기)

## 배경 / 목표

강의(화상) 룸에서 모더레이터(강사/보조강사/매니저)가 **아직 강의 룸에 들어오지 않은 수강생**을 한 번에 호출한다. 호출 = 각 대상에게 **호출자 본인 명의의 DM**으로 안내 메시지("수업이 곧 시작됩니다. 강의실로 들어와 주세요! 🔔")를 자동 발송. "수업 시작합니다, 오세요!"를 버튼 한 번으로.

## 동작 (확정)

1. 강의 룸 모더레이터 UI에 **"학습자 호출"** 버튼(모더레이터에게만 노출).
2. 클릭 → 다이얼로그: **"미참여 수강생 N명에게 호출 DM을 보냅니다"** + 기본 문구가 채워진 textarea(수정 가능) + [발송]/[취소].
3. [발송] → 소켓 이벤트 `lecture:call-absent { classId, message }`.
4. 서버(apps/api): 권한 검증 → 강의 룸 접속자 조회 → 미참여 STUDENT 계산 → 각 대상에게 DM 보장 + 메시지 생성 + 실시간 emit → ack `{ sentCount }`.
5. 발송자에게 토스트("N명에게 호출을 보냈습니다").

## 확정 사항

- **대상**: 클래스 enrolled **STUDENT** 중 LiveKit 룸 `class-{classId}` 미접속자. (강사/보조/매니저/멘토, 이미 접속자 제외.)
- **발신자**: 호출한 모더레이터 **본인**(호출자↔수강생 DM).
- **문구**: 기본값 제공 + 발송 전 수정 가능. 기본값 상수: `LECTURE_CALL_DEFAULT_MESSAGE = '수업이 곧 시작됩니다. 강의실로 들어와 주세요! 🔔'`.
- **권한**: `isLectureModerator(role) || ADMIN` (강사/보조강사/매니저). 소켓·UI 양쪽 게이트.
- **안전장치**: 확인 다이얼로그(인원수 노출) + 발송 중 버튼 비활성 + **서버측 클래스당 쿨다운 30초**.

## 아키텍처

### 1. 트리거 = 소켓 이벤트 (apps/api)

메시지 영속·브로드캐스트·unread는 소켓 서버가 담당하고(`chat:message:send`), LiveKit `listParticipants`도 `apps/api`(voice-participant-sync)에서 이미 호출하므로 **호출 로직 전체를 `apps/api` 소켓 핸들러에 둔다**. 한 번의 이벤트로 서버가 일괄 처리 → 정확한 실시간 전달 + 기존 인프라 재사용.

신규: `apps/api/src/socket/lecture-call-handler.ts` — `registerLectureCallHandler(io, socket)`.

`socket.on('lecture:call-absent', async ({ classId, message }, ack) => { ... })`:
1. **권한**: socket 세션 user의 해당 클래스 enrollment role 조회 → `isLectureModerator(role) || user.role==='ADMIN'` 아니면 ack 에러.
2. **쿨다운**: 클래스별 마지막 호출 시각(인메모리 Map 또는 Redis) 확인, 30초 미만이면 ack 에러("잠시 후 다시 시도").
3. **대상 계산**: `getRoomServiceClient().listParticipants(\`class-${classId}\`)` → 접속 identity(=userId) Set. `prisma.enrollment.findMany({ where: { classId, role: 'STUDENT' } })` → 학생 userId 목록. **순수 함수 `computeAbsentStudentIds(studentIds, presentIdentitySet)`** 로 미접속 학생 산출(단위테스트).
4. **메시지 정제**: `message` trim, 빈 값이면 기본 문구, 길이 상한(예: 500자) 적용.
5. **각 대상에게 발송**(순회):
   - **DM 보장**: `buildDmChannelName(callerId, studentId)`로 채널명 → `prisma.channel.upsert`/find-or-create + 양쪽 `channelMember` 보장(기존 POST /api/v1/dm 로직과 동일 규칙: type 'DM', isPrivate true, allowManagerBypass false, classId=공유 클래스).
   - **메시지 생성**: `prisma.message.create({ channelId, userId: callerId, content })`.
   - **실시간 emit**: 수신자 룸으로 `dm:created`(채널 join 유도) + `chat:message:received`(메시지 표시·unread) — 기존 `chat:message:send` 브로드캐스트 페이로드 형태 재사용.
6. **ack** `{ ok: true, sentCount }`. 부분 실패는 try/catch로 건너뛰고 성공분만 카운트 + 로깅.

### 2. DM 보장 로직 공유

기존 DM 생성은 웹 라우트 `apps/web/.../dm/route.ts`에 있고 소켓 서버에서 재사용 불가. **DM 채널 보장 로직을 순수/공유 가능한 형태로 추출**하거나, 소켓 핸들러에서 동일 규칙으로 구현(`buildDmChannelName`은 이미 공유 _lib에 있으니 채널 upsert+멤버 보장만 소켓 측에 작성). classId는 두 사용자의 공유 enrollment에서 도출(호출 맥락상 현재 classId 사용 가능 — 둘 다 해당 클래스 소속이므로 `classId` 그대로 사용).

### 3. 웹 UI

- `VideoRoom`/`ParticipantsPanel`의 모더레이터 액션 영역(전체 음소거 등 옆)에 **"학습자 호출"** 버튼(`isLectureModerator || ADMIN` 게이트, 기존 `showRecording` 플래그 전파 활용).
- 신규 컴포넌트 `LectureCallDialog`: 미참여 인원수 표시 + 문구 textarea(기본값) + [발송]. 발송 시 소켓 emit + ack 처리(토스트, 버튼 비활성).
- 미참여 인원수: 다이얼로그 열 때 산출 필요 → 클라가 이미 가진 룸 참가자 목록 + roster로 계산하거나, 서버가 ack 전 count만 주는 별도 경량 경로. **1차: 다이얼로그는 룸 참가자(클라 보유)와 멤버 목록으로 미참여 수 추정 표시**, 실제 발송 대상은 서버가 재계산(권위 있는 값). 표시값과 실제 발송 수가 다를 수 있어 토스트는 서버 `sentCount`로 보고.

## 데이터 흐름

모더레이터 버튼 → LectureCallDialog(문구) → `lecture:call-absent` emit → apps/api: 권한·쿨다운·대상계산·DM보장·메시지생성·emit → 각 수강생: `dm:created`+`chat:message:received`(DM 사이드바·unread 갱신) → 발송자 ack `sentCount` 토스트.

## 에러 / 엣지

- 미참여 STUDENT 0명 → 버튼 비활성 또는 ack `{ sentCount: 0 }` → "호출할 대상이 없습니다".
- 권한 없음 → ack 에러(UI 버튼은 애초 미노출, 서버 2중 방어).
- 쿨다운 중 → ack 에러("잠시 후 다시").
- 강의 룸 미생성(아무도 접속 안 함) → listParticipants 빈/에러 → 전원 미참여로 간주(룸 없으면 모두 호출 대상). listParticipants 실패는 try/catch.
- DM 보장 동시성(기존 race 가드와 동일: 충돌 시 기존 채널 사용).
- 부분 실패 → 성공분만 sentCount, 에러 로깅.

## 테스트

- **순수 함수 `computeAbsentStudentIds(studentIds, presentIdentitySet)`** 단위테스트: 전원 미접속 / 일부 접속 / 전원 접속(빈 결과) / 학생 0명.
- **메시지 정제**(trim·빈값→기본·상한) 순수 함수 단위테스트.
- 소켓 핸들러(권한·쿨다운·발송)·DM 보장·실시간 전달은 통합/런타임 검증(배포 후 chrome-devtools: 모더레이터 호출 → 미참여 학생 계정에서 DM 수신·unread).

## 성공 기준

- 모더레이터가 강의 룸에서 "학습자 호출" → 미참여 STUDENT에게 호출자 명의 DM 도착(실시간 사이드바·unread 반영).
- 이미 접속한 사람·STUDENT 아닌 역할은 미발송.
- 문구 수정 가능, 기본 문구 제공.
- 권한 없는 사용자는 버튼 미노출 + 서버 차단.
- 30초 쿨다운으로 연타 대량발송 차단.
- `pnpm verify` 통과(순수 함수 단위테스트 포함).

## ⚠️ Review Gate (오너 승인 완료)

접근 1은 **신규 Socket.io 이벤트 `lecture:call-absent`** 를 추가한다. CONSTITUTION의 금지 영역(Review Gate)에 "Socket.io room/event"가 포함되나, **오너(재헌)가 접근 1을 명시 승인**(2026-05-28) → 진행 가능.

**접근 3(기존 이벤트 재사용)은 폐기.** 사유: `chat:message:send`는 사용자당 10초/30개 레이트리밋(chat-handler.ts:237)이라, 수업 시작 시 30명 초과 미참여 시 클라 루프가 31번째부터 거부됨 — 핵심 시나리오에서 호출 누락. 서버 루프(접근 1)는 이 제한을 받지 않음.

**구현 시 Socket 변경 최소화**: 새 핸들러 파일(`lecture-call-handler.ts`)로 격리, 기존 room/event 의미 불변. 메시지 영속+브로드캐스트는 `chat:message:send` 코어 로직을 공유 함수로 추출해 재사용(중복/이탈 방지).

## 비목표 (YAGNI)

- 호출 이력/통계·예약 호출·푸시 알림·멘토/강사 대상 호출·개별 선택 호출.
