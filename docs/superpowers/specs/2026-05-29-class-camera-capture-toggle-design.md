# 클래스 단위 카메라 자동 캡쳐 on/off 설계

- **작성일**: 2026-05-29
- **브랜치**: `worktree-feat+class-camera-capture-toggle`
- **상태**: 설계 합의 완료, 구현 대기

## 1. 배경 / 문제

현재 캠프파이어는 앱 진입 시 **무조건** 카메라를 자동 시작하고(`userEnabled` 기본 true), 채팅 탭에 `CameraPiP`를 노출하며, 서버 cron(`camera-capture-trigger.ts`, KST 08:00–19:50 매 10분)이 전체 소켓에 `camera:capture-request`를 broadcast해 자동 사진 캡쳐를 수행한다. 카메라가 꺼져 있으면 수강생에게 "카메라를 켜 주세요" 모달(`CameraPromptModal`)이 뜬다.

이 강제 카메라+캡쳐 모니터링이 **모든 클래스에 일률 적용**되는데, 모니터링이 불필요한 클래스(예: 일부 운영/특강)에는 끄고 싶다는 요구가 있다.

## 2. 목표 / 비목표

### 목표
- **클래스 단위**로 "카메라 자동 캡쳐(강제 카메라 모니터링)" 기능을 관리자가 on/off 한다.
- 기본값은 **ON**(현재 동작 유지). OFF인 클래스에서는 자동 카메라 시작·캡쳐·난입 모달이 모두 중단된다.

### 비목표 (YAGNI)
- 사용자(수강생) 개인의 캡쳐 거부 — 스펙상 "사용자 거부 불가(약관 동의)" 정책과 충돌하므로 제외.
- 전역 토글 / 전역 기본값+클래스 오버라이드 — 클래스 단위만.
- 캡쳐 cron을 클래스별 broadcast로 분리 — 클라+서버 게이팅으로 충분.

## 3. 사용자 결정 사항 (확정)

| 항목 | 결정 |
| --- | --- |
| 제어 주체 | 운영자(ADMIN / 클래스 MANAGER) |
| 적용 단위 | 클래스 단위만, 기본 ON |
| OFF 시 동작 | 카메라 강제 해제 — 자동 시작·캡쳐·난입 모니터링 중단, PiP 숨김. 사용자가 상단 토글로 **수동 켜기는 가능**(자율 셀프뷰), 단 캡쳐는 계속 off |
| 저장 | `Class`에 boolean 컬럼 신규 추가(마이그레이션) |
| 컬럼명 | `cameraCaptureEnabled` (`camera_capture_enabled`) |

## 4. 설계

### 4.1 데이터 모델 (⚠️ 마이그레이션 = Review Gate)

`prisma/schema.prisma`의 `Class` 모델에 추가:

```prisma
cameraCaptureEnabled Boolean @default(true) @map("camera_capture_enabled")
```

- 기본 `true`로 기존 동작 보존(기존 행도 default true).
- **`Class`엔 설정용 JSON 필드가 없어** 신규 컬럼이 불가피하다. Prisma 마이그레이션은 CONSTITUTION 1.2의 Review Gate 영역이므로:
  - 마이그레이션 파일은 **오프라인 생성**(`prisma migrate diff` — 워크트리엔 DB 없음, [[reference_offline_prisma_migration]] 참조).
  - **적용(배포)은 오너 승인** 후 진행. 코드/UI/테스트는 그 전에 준비 완료해 둔다.

### 4.2 타입 / API

- **`packages/shared/src/contracts/index.ts`의 `ClassDto`**에 `cameraCaptureEnabled: boolean` 추가.
- **`GET /api/v1/classes/:classId`** 응답에 필드 직렬화 추가.
- **`GET /api/v1/init`**의 `classes` 배열 매핑에 `cameraCaptureEnabled` 추가 — 진입 시 현재 클래스 플래그를 클라가 즉시 알도록.
- **`PATCH /api/v1/classes/:classId/settings`**: body에 `cameraCaptureEnabled?: boolean` 허용, `typeof === 'boolean'` 검증 후 저장. 권한 가드(ADMIN 또는 해당 클래스 MANAGER)는 기존 그대로.

### 4.3 클라이언트 게이팅

현재 클래스의 플래그를 카메라 서브시스템에 전달하는 단일 신호를 둔다.

- **카메라 스토어(`features/camera/store.ts`)에 `monitoringEnabled: boolean`**(기본 true) + setter 추가.
- **`AppShell`**: 현재 클래스(이미 `currentClassRole`을 다루는 곳)에서 `cameraCaptureEnabled`를 읽어 `setMonitoringEnabled(...)` 호출. 클래스 전환·init 로드 시 갱신.

`monitoringEnabled === false`일 때:
- **`useCamera`**: 자동 시작(default-on)을 하지 않는다. 단 사용자가 명시적으로 `userEnabled`를 켜면(상단 토글) 카메라는 시작된다. → "강제는 해제, 자율은 허용".
- **`CameraPiP`**: 자동 표시 안 함(카메라가 실제 ON일 때만 노출).
- **`useCameraCapture`**: `camera:capture-request` 수신 시 즉시 skip(업로드/난입 모달 없음).
- **`CameraPromptModal`**: 표시 안 함(난입 차단).

### 4.4 서버 강제 (defense-in-depth)

- **`POST /api/v1/camera-captures`**: enrollment 검증 직후 해당 `Class.cameraCaptureEnabled`를 조회, `false`면 403(`CAPTURE_DISABLED`)로 거부. 클라 우회·스토어 지연으로 인한 비활성 클래스 캡쳐 업로드를 서버에서 차단한다.
- 캡쳐 cron(`camera-capture-trigger.ts`)은 전체 broadcast 유지(변경 없음).

### 4.5 관리 UI

- **`ClassSettingsModal`의 GeneralTab**에 "카메라 자동 캡쳐" 토글(체크박스/스위치) 한 줄 추가.
  - 현재 값은 로드된 클래스 설정에서, 변경은 기존 `update({ cameraCaptureEnabled })`(→ PATCH /settings) 흐름 재사용.
  - 진입 권한은 기존 `canEditClassSettings`로 이미 통제됨.
  - 보조 설명: "끄면 이 클래스에서 자동 카메라 시작·출석 캡쳐가 중단됩니다."

## 5. 데이터 흐름

```
관리자: GeneralTab 토글 → PATCH /classes/:id/settings { cameraCaptureEnabled }
  → DB Class.camera_capture_enabled 갱신

진입: GET /init (classes[].cameraCaptureEnabled)
  → AppShell setMonitoringEnabled(현재 클래스 플래그)
  → useCamera / CameraPiP / useCameraCapture / CameraPromptModal 게이팅

캡쳐 cron(전체 broadcast) → 클라: monitoringEnabled=false면 skip
  → (우회 대비) POST /camera-captures: 클래스 플래그 false면 403
```

## 6. 엣지 케이스
- **클래스 전환**: 모니터링 ON 클래스 → OFF 클래스로 이동 시 카메라 자동 해제, 반대로 복귀 시 정책 기본 ON 복원. `monitoringEnabled` 갱신으로 처리.
- **클래스 미선택(DM 등)**: 현재 클래스 없음 → 기존 동작 유지(기본 ON). (캡쳐는 classId 쿠키 없으면 어차피 skip.)
- **플래그 로드 지연**: init 응답 전 짧은 구간은 기본 ON으로 동작(현행과 동일), 로드 후 갱신.
- **수동 켜기**: OFF 클래스에서 사용자가 상단 토글로 카메라를 켜면 PiP 노출되나 캡쳐는 계속 off(클라 skip + 서버 403).

## 7. 테스트 계획
- **store**: `monitoringEnabled` 기본 true, setter 동작.
- **useCamera**: `monitoringEnabled=false` + `userEnabled=true`(기본)일 때 자동 `getUserMedia` 호출 안 함. 이후 사용자가 명시적으로 toggle하면 호출됨.
- **useCameraCapture**: `monitoringEnabled=false`면 `camera:capture-request` 수신 시 캡쳐/업로드/모달 없음.
- **PATCH /classes/:id/settings**: `cameraCaptureEnabled` boolean 검증·저장, 비boolean 400, 권한 없음 403.
- **POST /camera-captures**: 클래스 플래그 false면 403.
- **GeneralTab**: 토글 렌더·변경 시 `update({ cameraCaptureEnabled })` 호출(권한 있을 때).
- 마이그레이션 실제 적용은 오너 환경에서 검증(런타임).

## 8. Definition of Done
- `pnpm verify`(lint + typecheck + test) exit 0.
- 신규 단위 테스트 통과, 기존 camera/클래스 설정 테스트 회귀 없음.
- 마이그레이션 SQL 파일 오프라인 생성 완료(미적용, 오너 승인 대기).
- Review Gate(Prisma migrations) 적용은 오너 승인 후 — 무단 적용 금지.
- 비밀정보 패턴 staged diff에 없음.
