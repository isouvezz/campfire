# 카메라 자동 캡쳐 스케줄·공휴일 제외 설계

**작성일:** 2026-05-31
**상태:** 설계 승인 대기

## Goal

클래스별 카메라 자동 캡쳐를 단순 on/off에서, **요일·다중 시간창 스케줄 + 공휴일 제외**까지 설정할 수 있도록 확장한다. 캡쳐는 오직 명시적으로 설정된 스케줄 안에서만 일어난다(암묵적 기본창 없음).

## 배경 (현재 구조)

- `Class.cameraCaptureEnabled Boolean @default(true)` — 클래스별 on/off (prisma/schema.prisma).
- **전역 크론 1개** `camera-capture-trigger`(`apps/api/src/scheduler/camera-capture-trigger.ts`)가 `0,10,20,30,40,50 8-19 * * *`(KST 08:00–19:50 매 10분)에 `io.emit('camera:capture-request', {jobId, timestamp})`로 전체 broadcast.
- 클라이언트 `useCameraCapture`(`apps/web/src/features/camera/hooks/useCameraCapture.ts:147`)가 카메라 스토어의 `monitoringEnabled`로 캡쳐·난입 모달을 게이팅. 이 값은 `class:settingsUpdated` 소켓 이벤트(`settings/route.ts`)로 실시간 전파.
- 업로드 라우트(`apps/web/src/app/api/v1/camera-captures/route.ts:86-93`)가 `cameraCaptureEnabled`를 재확인, 꺼져 있으면 403 `CAPTURE_DISABLED`.

## 결정 사항 (브레인스토밍 합의)

1. **스케줄 형태:** 하루 다중 시간창. 규칙 배열 `{ days, start, end }`로 점심 제외·요일별 차등을 모두 표현.
2. **공휴일:** 내장 한국 공휴일(음력 포함) 자동 제외 + 클래스별 수동 추가일 + 클래스별 "공휴일 제외" 토글.
3. **시간 범위:** 전체 허용(아침·야간). 전역 크론 창을 06:00–23:50으로 확대.
4. **평가 위치:** 서버(크론)에서 클래스별 평가. 공휴일·스케줄 데이터는 서버에만 존재. 업로드 라우트에서 이중 검증.
5. **하위호환 없음:** 별도 설정이 없으면 캡쳐하지 않는다. 신규 클래스는 OFF로 시작. 기존 08:00–19:50 동작은 특별 취급하지 않으며, 원하면 규칙(일~토 08:00–19:50) 하나로 표현.
6. **공휴일 목록 저장:** `packages/shared` TS 상수(연 1회 PR 갱신, 배포 필요).
7. **켤 때 UI:** "카메라 자동 캡쳐"를 켜면 시작 예시 규칙(월~금 09:00–18:00) 1개를 자동 추가(편집·삭제 가능). 저장 안 하면 미적용.

## 데이터 모델

`Class` 모델(prisma/schema.prisma)에 필드 추가/변경:

```prisma
model Class {
  // 변경: 기본값 true → false (신규 클래스는 캡쳐 OFF로 시작)
  cameraCaptureEnabled        Boolean  @default(false) @map("camera_capture_enabled")

  // 신규: 캡쳐 시간창 규칙 배열. null/[] 이면 캡쳐 안 함.
  // 형태: [{ "days": [1,2,3,4,5], "start": "09:00", "end": "18:00" }, ...]
  cameraCaptureSchedule       Json?    @map("camera_capture_schedule")

  // 신규: 공휴일 제외 토글
  cameraCaptureExcludeHolidays Boolean @default(false) @map("camera_capture_exclude_holidays")

  // 신규: 수동 추가 제외일 ["2026-06-15", ...] (KST 기준 YYYY-MM-DD)
  cameraCaptureManualHolidays Json?    @map("camera_capture_manual_holidays")
}
```

**규칙(JSON) 형태 — 검증 대상:**
- `days`: `number[]`, 각 원소 0(일)~6(토), 중복 없음, 1개 이상.
- `start`/`end`: `"HH:MM"` 24시간, `00:00`~`23:59`, `start < end`(자정 넘는 구간 불가 — 22:00~02:00은 규칙 둘로 분리).

### 마이그레이션

- 컬럼 추가(위 4개).
- **기존 모든 클래스 `cameraCaptureEnabled=false`로 초기화**(클린 슬레이트). 배포 후 전 클래스 캡쳐 중단 → 관리자가 스케줄을 켜야 재개. (하위호환 불필요 — 승인됨)
- Review Gate 영역(Prisma 마이그레이션). 오프라인 생성(`prisma migrate diff`) 후 deploy 단계에서 오너 승인하에 적용.

## 핵심 평가 함수 (packages/shared)

순수 함수로 분리해 단위테스트 집중. 서버 크론·업로드 라우트가 공유.

```ts
// packages/shared/src/camera-capture-schedule.ts
export interface CaptureScheduleRule {
  days: number[];   // 0(일)~6(토)
  start: string;    // "HH:MM"
  end: string;      // "HH:MM" (exclusive, same-day)
}

/** KST 기준으로 지금 캡쳐 스케줄이 활성인지. 마스터 on/off(enabled)는 호출부에서 AND. */
export function isCaptureActiveNow(
  schedule: CaptureScheduleRule[] | null | undefined,
  excludeHolidays: boolean,
  manualHolidays: string[] | null | undefined,
  nowUtc: Date,
): boolean;
```

**판정 로직:**
1. `kst = new Date(nowUtc.getTime() + 9*60*60*1000)`. 이후 `getUTC*` getter로 KST 필드 추출(서버 로컬 tz 영향 차단).
   - `dateStr = YYYY-MM-DD`, `weekday = kst.getUTCDay()`(0~6), `hhmm = "HH:MM"`.
2. `excludeHolidays && (KOREAN_HOLIDAYS.has(dateStr) || manualHolidays.includes(dateStr))` → **false**.
3. `rules = schedule ?? []`; 비어있으면 → **false**.
4. `rules.some(r => r.days.includes(weekday) && r.start <= hhmm && hhmm < r.end)`.
   - `"HH:MM"`은 zero-padded라 문자열 사전순 비교가 시각 비교와 일치.

**공휴일 상수:**
```ts
// packages/shared/src/korean-holidays.ts
// 음력 포함, 연도별. 연 1회 PR로 갱신.
export const KOREAN_HOLIDAYS: ReadonlySet<string> = new Set([
  '2026-01-01', // 신정
  '2026-02-16', '2026-02-17', '2026-02-18', // 설날 연휴
  // ... 2026/2027 전체
]);
```

## 서버 크론 변경

`apps/api/src/scheduler/camera-capture-trigger.ts`:
- 발사 창 확대: `expression: '0,10,20,30,40,50 6-23 * * *'`(06:00–23:50), description 갱신.
- 발사 시:
  1. `cameraCaptureEnabled=true`인 클래스 조회(`id, cameraCaptureSchedule, cameraCaptureExcludeHolidays, cameraCaptureManualHolidays`).
  2. 각 클래스에 `isCaptureActiveNow(...)` 평가 → 활성 클래스 `id` 배열 `activeClassIds`.
  3. `activeClassIds`가 비어있지 않으면 `io.emit('camera:capture-request', { jobId, timestamp, activeClassIds })` 1회 broadcast.
- 클래스 수 ≤ 수십, 매 10분 1쿼리라 부하 무시 수준.

## 클라이언트 변경

`apps/web/src/features/camera/hooks/useCameraCapture.ts`:
- `camera:capture-request` 핸들러에서 payload의 `activeClassIds`를 받아, **자기 `classId`가 포함될 때만** 진행. 기존 `monitoringEnabled` 게이트와 AND.
  ```ts
  if (Array.isArray(payload.activeClassIds) && !payload.activeClassIds.includes(myClassId)) return;
  ```
- 공휴일·스케줄 원본 데이터는 클라이언트로 내려가지 않음(서버가 이미 판단).
- `activeClassIds`가 없는(구버전) payload는 기존처럼 동작(방어적). 배포 후엔 항상 포함.

## 업로드 라우트 이중 검증

`apps/web/src/app/api/v1/camera-captures/route.ts`:
- 기존 `cameraCaptureEnabled` 체크에 더해 schedule/공휴일 필드도 조회, `isCaptureActiveNow(...)` 재평가.
- `!cameraCaptureEnabled || !isCaptureActiveNow(...)` → 403 `CAPTURE_DISABLED`(기존 코드 재사용). 스케줄 우회 업로드 차단.

## 설정 API · DTO

`apps/web/src/app/api/v1/classes/[classId]/settings/route.ts`:
- PATCH 본문에 `cameraCaptureSchedule`, `cameraCaptureExcludeHolidays`, `cameraCaptureManualHolidays` 허용.
- **zod 스키마**로 검증(규칙 형태·HH:MM·days 범위·start<end·날짜 형식). 잘못되면 400.
- `class:settingsUpdated` broadcast는 기존대로 `cameraCaptureEnabled`(즉시 on/off용)만 포함. 스케줄 변경은 다음 10분 틱부터 서버 크론이 자동 반영(클라 전파 불필요).

`packages/shared/src/contracts/index.ts`:
- `ClassDto`에 `cameraCaptureSchedule`, `cameraCaptureExcludeHolidays`, `cameraCaptureManualHolidays` 추가(설정 폼 로딩용).
- 설정 GET 응답에 포함.

## UI (GeneralTab 내 새 하위 섹션)

`apps/web/src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx` 아래에 새 컴포넌트 `CameraCaptureScheduleSection.tsx`로 분리(GeneralTab 비대화 방지).

- "카메라 자동 캡쳐" 마스터 체크박스(기존). **켜는 순간** 스케줄이 비어있으면 시작 예시 규칙 `{days:[1,2,3,4,5], start:"09:00", end:"18:00"}` 1개를 폼 상태에 추가.
- 마스터 ON일 때만 아래 노출:
  - **시간창 목록**: 각 행 = 요일 칩(월~일 토글) + 시작/종료 시각 입력 + 삭제 버튼. "+ 시간대 추가".
  - **공휴일 제외** 체크박스 → 켜면 "추가 제외일" 날짜 목록(date input 추가/삭제).
  - 안내문: "규칙이 없으면 캡쳐하지 않습니다."
- 저장 시 위 3개 필드를 PATCH `/settings`로 전송. 클라 검증(빈 days/잘못된 시각 막기) + 서버 zod 재검증.

## 에러 처리

- 잘못된 스케줄/날짜 형식 → 설정 API 400(zod 메시지). UI는 저장 전 클라 검증으로 1차 차단.
- 크론 평가 중 한 클래스 데이터가 깨졌으면(잘못된 JSON) 해당 클래스만 skip하고 로그, 나머지는 정상 진행.
- 업로드 창 밖 → 403 `CAPTURE_DISABLED`. 클라는 기존처럼 조용히 무시.

## 테스트

- **`isCaptureActiveNow` 단위테스트(집중):** 빈 스케줄→false / 창 안·밖 / 요일 매칭·불일치 / 점심 갭(두 규칙) / 공휴일 제외 on·off / 수동 제외일 / KST 자정 경계(예: 2026-06-01 14:55Z = 06-01 23:55 KST, 15:05Z = 06-02 00:05 KST) / 다중 규칙.
- **크론:** 활성 클래스 필터링(enabled+스케줄 매칭만 activeClassIds에).
- **업로드 라우트:** 창 밖 → 403, 창 안 → 통과.
- **설정 라우트:** zod 검증(정상/잘못된 days·시각·날짜).
- 기존 카메라 캡쳐 관련 테스트 회귀 없음 확인.

## 파일 영향 요약

| 파일 | 변경 |
|---|---|
| `prisma/schema.prisma` | Class 4필드(1변경+3신규) |
| `prisma/migrations/<new>/migration.sql` | 컬럼 추가 + 기존 enabled=false |
| `packages/shared/src/korean-holidays.ts` | 신규 공휴일 상수 |
| `packages/shared/src/camera-capture-schedule.ts` | 신규 평가 함수·타입 |
| `packages/shared/src/contracts/index.ts` | ClassDto 3필드 |
| `apps/api/src/scheduler/camera-capture-trigger.ts` | 창 확대 + 클래스별 평가 |
| `apps/web/.../settings/route.ts` | PATCH 검증 3필드(zod) |
| `apps/web/.../camera-captures/route.ts` | 업로드 이중검증 |
| `apps/web/.../features/camera/hooks/useCameraCapture.ts` | activeClassIds 체크 |
| `apps/web/.../ClassSettingsModal/tabs/GeneralTab.tsx` | 섹션 연결 |
| `apps/web/.../ClassSettingsModal/tabs/CameraCaptureScheduleSection.tsx` | 신규 UI |

## 비목표 (YAGNI)

- 자정 넘는 시간창(규칙 분리로 대응).
- 클래스별 타임존(전부 KST 고정).
- 공휴일 목록 관리 UI(상수 PR로 갱신).
- 분(minute) 단위 정밀 트리거(기존 10분 틱 유지).
