# 강의 녹화 시간 스케줄(자동 종료) 설계

**작성일:** 2026-05-31
**상태:** 설계 승인됨(구두) → 구현 계획 진행

## Goal

강의 LiveKit egress 녹화를 클래스별 **요일·시간창 스케줄**로 묶어, 스케줄 창 안에서만 녹화하고 **창이 끝나면 자동 종료**한다. 누군가 방을 점유해 녹화가 다음날까지 흘러가거나 수업 외 잡음이 섞여 STT/AI요약 입력을 오염시키는 문제를 근본 차단한다.

## 배경 (현재 동작)

- **자동 시작**: `class-{classId}` 방에 첫 카메라/화면공유 publish → `track_published` webhook → `maybeStartRecording()`가 전역 `recording.enabled`(SystemSetting) 확인 후 `startRoomRecordingIfNeeded()`로 egress 시작. (강사 수동 시작/정지 없음 — spec 2026-05-06)
- **자동 종료**: 방이 비면 LiveKit `empty_timeout`(~30s)으로 egress 종료 → `egress_ended` webhook → DB 마무리. 그 외엔 admin 긴급중지(`DELETE /api/v1/recording`)만.
- **제어**: 전역 on/off만 존재, 클래스별·시간대 제어 없음. 녹화는 **클래스 단위**(`Recording.classId`).
- **문제**: 종료가 "방 비움"에만 의존 → 누군가 남아 점유하면 무한 녹화(다음날까지), 비용·STT 오염.

## 결정 사항 (브레인스토밍 합의)

1. **별개 스케줄 필드**: 캡쳐 스케줄과 독립적인 `recordingSchedule`를 `Class`에 추가. 평가 함수는 공유.
2. **시작 + 종료 모두 게이팅**: 창 밖 publish는 녹화 시작 안 함 + 창 끝에 자동 종료.
3. **안전망 캡 없음**: `recordingSchedule`를 설정한 클래스만 자동 종료 대상. 미설정 클래스는 현행 유지.
4. **공휴일 제외 안 함**: 스케줄 요일이면 공휴일에도 녹화. → 녹화엔 공휴일 필드 불필요.

## 데이터 모델

`Class` 모델(prisma/schema.prisma)에 1필드 추가:

```prisma
  // 강의 녹화 시간창. []이면 기존 동작(방 비면 종료), 비어있지 않으면 그 창에서만 녹화+창 끝 자동 종료.
  recordingSchedule Json @default("[]") @map("recording_schedule")
```

`Recording` 모델에 감사용 1필드 추가:

```prisma
  // 종료 사유: 'SCHEDULE'(스케줄 자동종료) | 'ADMIN'(긴급중지) | null(방 비움 등 기존). 감사·STT 경계 확인용.
  endReason String? @map("end_reason")
```

- 규칙(JSON) 형태는 캡쳐와 동일: `{ days: number[](0=일~6=토), start: "HH:MM", end: "HH:MM" }`, `start < end`, 자정 넘는 구간은 규칙 분리.
- **마이그레이션**: 컬럼 2개 추가만(데이터 플립 없음 → 기존 녹화 동작 불변). Review Gate, deploy 시 오너 승인.

## 평가 함수 (packages/shared, 재사용)

이미 있는 `isCaptureActiveNow(schedule, excludeHolidays, manualHolidays, nowUtc)`를 재사용한다. 녹화는 공휴일 미제외이므로 `excludeHolidays=false, manualHolidays=[]`로 호출. 가독성을 위해 동일 시그니처의 별칭을 export:

```ts
// packages/shared/src/camera-capture-schedule.ts
export const isScheduleActiveNow = isCaptureActiveNow;
```

녹화용 호출: `isScheduleActiveNow(recordingSchedule, false, [], now)`.

## 제어 지점 1 — 시작 게이팅 (apps/web webhook)

`apps/web/src/app/api/v1/livekit/webhook/route.ts`의 `maybeStartRecording()`:
- 기존 `if (!(await isRecordingEnabled())) return;` 뒤에 클래스의 `recordingSchedule` 조회.
- `schedule`가 **비어있지 않고** `!isScheduleActiveNow(schedule, false, [], new Date())` → **return(시작 생략)**.
- 비어있으면 기존대로 `startRoomRecordingIfNeeded()` 호출.

## 제어 지점 2 — 자동 종료 (apps/api 크론, 매 1분)

신규 `apps/api/src/scheduler/recording-schedule-stop.ts`:
- `registerCron({ name: 'recording-schedule-stop', expression: '* * * * *' /* 매 1분 */, fn })`
- `fn`:
  1. `prisma.recording.findMany({ where: { status: { in ['STARTING','ACTIVE'] } }, include: { class: { select: { recordingSchedule } } } })`
  2. 각 녹화에 대해 `class.recordingSchedule`가 **유효한 비어있지 않은 규칙 배열**(`CaptureScheduleSchema.safeParse` 성공 + length>0)이고 `!isScheduleActiveNow(schedule, false, [], now)` → **종료 대상**. 빈 배열·파싱 실패(깨진 데이터)는 종료 대상에서 제외(보수적 — 잘못된 데이터로 녹화를 끊지 않음, 파싱 실패 시 로그).
  3. 종료 대상마다: `prisma.recording.update({ where:{id}, data:{ endReason: 'SCHEDULE' } })` 후 `egressClient.stopEgress(egressId)`.
  4. DB 최종화(endedAt/status=COMPLETED)는 기존 `egress_ended` webhook(web)이 처리 — endReason은 보존.
- LiveKit 클라이언트: apps/api에 이미 `livekit-server-sdk` 의존성 + LIVEKIT 자격증명이 있으므로(다른 스케줄러 패턴 동일) `EgressClient(host, key, secret)` 직접 사용.
- 순수 선별 로직 `selectRecordingsToStop(rows, nowUtc)`를 분리해 단위테스트.
- 부하: ACTIVE 녹화는 소수(동시 강의 ≤10), 매 1분 1쿼리 — 무시 수준. (apps/api 스케줄러는 싱글톤이라 중복 실행 없음.)

## UI (설정 일반 탭)

- 캡쳐 섹션(`CameraCaptureScheduleSection`)의 규칙 편집부(요일칩 + 다중 시간창 + 추가/삭제)를 **공용 컴포넌트 `ScheduleRulesEditor`로 추출**. props: `rules: CaptureScheduleRule[]`, `onChange`.
  - 캡쳐 섹션: 기존 마스터 체크박스 + 공휴일 UI는 유지하고 규칙 목록 부분만 `ScheduleRulesEditor`로 교체(동작 동일).
  - 신규 `RecordingScheduleSection`: 공휴일/마스터 없이 `ScheduleRulesEditor` + 안내문만.
- 신규 섹션 "강의 녹화 시간"을 일반 탭에 배치. 안내: "비워두면 기존처럼 방이 비면 종료합니다. 시간대를 넣으면 그 창에서만 녹화하고 창이 끝나면 자동 종료합니다."
- 권한: 설정 PATCH 가드(management+)와 동일.

## API / DTO

- `apps/web/.../classes/[classId]/settings/route.ts` PATCH: `recordingSchedule` 허용·검증(`CaptureScheduleSchema` 재사용), 저장, 응답 포함. 브로드캐스트는 변경 불필요(시작 게이팅은 webhook 시점 DB 조회, 종료는 크론이 DB 조회 — 실시간 전파 불필요).
- `packages/shared` `ClassDto`에 `recordingSchedule: CaptureScheduleRule[]` 추가. 클래스 GET 응답 포함.

## 에러 처리

- `stopEgress` 실패(이미 종료됨 등): 로그 남기고 다음 녹화 계속. 다음 1분 틱에 재시도(여전히 ACTIVE면). already-stopped 류는 무시.
- 깨진/비배열 `recordingSchedule`: `selectRecordingsToStop`이 `CaptureScheduleSchema.safeParse` 실패·빈 배열을 종료 대상에서 제외(잘못된 데이터로 녹화를 끊지 않음). 파싱 실패는 로그.
- webhook 시작 게이팅 중 DB 조회 실패: 보수적으로 기존 동작(시작 허용) 유지 — 녹화 누락 방지 우선.

## Review Gate / 리스크

- LiveKit **egress 종료**(stopEgress) + **webhook 시작 게이팅** + **Prisma 마이그레이션** = Review Gate. 배포 시 오너 승인 필요.
- 자동 종료는 **`recordingSchedule`를 명시 설정한 클래스의 창이 끝난 ACTIVE 녹화**에만 작동(오작동 범위 최소). grace 없음 — 운영자가 종료 시각에 버퍼 포함(예 13:15).

## 테스트

- **`selectRecordingsToStop` 단위테스트**: 창 끝난 active(스케줄 설정) → 포함 / 창 안 → 제외 / 무스케줄(빈 배열) → 제외 / STARTING도 포함 / 깨진 스케줄 → 제외.
- **webhook 시작 게이팅**: 창 밖+스케줄 → 미시작, 창 안 → 시작, 빈 스케줄 → 시작(기존). (mock)
- **settings PATCH**: recordingSchedule 정상 저장 / 잘못된 형식 400.
- **`isScheduleActiveNow` 별칭**: `isCaptureActiveNow`와 동일 동작 1케이스.
- 기존 webhook/recording 테스트 회귀 없음.

## 파일 영향 요약

| 파일 | 변경 |
|---|---|
| `prisma/schema.prisma` | Class `recordingSchedule`, Recording `endReason` |
| `prisma/migrations/<new>/migration.sql` | 컬럼 2개 추가 |
| `packages/shared/src/camera-capture-schedule.ts` | `isScheduleActiveNow` 별칭 export |
| `packages/shared/src/index.ts` | 별칭 re-export |
| `packages/shared/src/contracts/index.ts` | ClassDto `recordingSchedule` |
| `apps/web/.../classes/[classId]/route.ts` | GET 응답 필드 |
| `apps/web/.../classes/[classId]/settings/route.ts` | PATCH 검증·저장·응답 |
| `apps/web/.../livekit/webhook/route.ts` | maybeStartRecording 시작 게이팅 |
| `apps/api/src/scheduler/recording-schedule-stop.ts` (신규) | 자동 종료 크론 + selectRecordingsToStop |
| `apps/api/src/server.ts` (또는 스케줄러 등록부) | 크론 init 등록 |
| `apps/web/.../tabs/ScheduleRulesEditor.tsx` (신규) | 공용 규칙 편집 컴포넌트 |
| `apps/web/.../tabs/CameraCaptureScheduleSection.tsx` | 규칙부를 공용 컴포넌트로 교체 |
| `apps/web/.../tabs/RecordingScheduleSection.tsx` (신규) | 녹화 스케줄 UI |
| `apps/web/.../tabs/GeneralTab.tsx` | 녹화 섹션 연결 |

## 비목표 (YAGNI)

- 전역 최대 녹화 길이 캡(결정 ③ — 스케줄 설정 클래스만).
- 공휴일 제외(결정 ④).
- 사후 ffmpeg 크롭/정제본 파일 생성(자동 종료로 파일이 이미 수업 창으로 바운드됨).
- 클래스별 녹화 enabled 토글(빈/비빈 스케줄로 모드 결정; 전역 recording.enabled가 마스터).
