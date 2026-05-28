# 카메라 얼굴인식 (PiP 실시간 + 캡쳐 저장·모니터링) 설계 스펙

> 작성일: 2026-05-28
> 상태: 브레인스토밍 합의 완료 (오너 spec 검토 대기)

## 목표

학생 카메라 화면에 **얼굴 검출**을 붙인다.
1. **실시간 PiP 오버레이**(채팅 PiP·강의 PiP): 본인 얼굴이 잡히는지 박스 + 검출 신뢰도(%)를 표시.
2. **10분 캡쳐 저장**: 캡쳐 시점에 검출 결과(신뢰도 + 박스)를 함께 저장.
3. **매니저 모니터링**: 캡쳐 썸네일에 얼굴 박스 + % 표시, "얼굴 미감지" 배지·수동 필터.

검출은 **각 사용자 브라우저(클라이언트)에서만** 수행한다(서버 추론 0).

## 합의된 결정 (브레인스토밍)

| 항목 | 결정 |
|---|---|
| 범위 | 실시간 PiP + 캡쳐 저장·모니터링 **둘 다** |
| "%"의 의미 | **검출 신뢰도**(face detection confidence, 0~1 → %). 집중도/시선 아님 |
| 라이브러리 | **MediaPipe Face Detector**(`@mediapipe/tasks-vision`), WASM+모델 self-host, lazy-load |
| 데이터 활용 | 표시 + 수동 필터/배지. **자동 알림·넛지 없음** (롤백된 미점등 감지와 선 긋기) |
| 실시간 PiP | **적응형 + 기본 ON + 토글**. 저사양 자동 백오프 |
| 개인정보 | 클라 검출만, **박스 좌표 + 점수만 저장**(임베딩/신원 저장 안 함) |

## 비목표 (Out of Scope)

- 시선/집중도/감정/신원(누구인지) 인식.
- 얼굴 미감지에 대한 **자동 알림·넛지·강제 액션** (과거 "카메라 미점등 감지" #289/#296가 이 이유로 롤백 #298 — 재도입 금지).
- 서버측 추론, 얼굴 임베딩 저장.
- DB 스키마 변경(아래 §데이터 모델 참조 — 컬럼 이미 존재).

## 배경 (탐색 결과)

- **캡쳐 파이프라인은 전부 클라이언트**: 서버가 10분마다 `camera:capture-request` 브로드캐스트 → `useCameraCapture`(`apps/web/src/features/camera/hooks/useCameraCapture.ts`)가 video→canvas `drawImage`→`toBlob`(jpeg)→`POST /api/v1/camera-captures`. **canvas 프레임에서 검출을 그대로 돌릴 수 있는 통합 지점**.
- **데이터 모델 예약됨**: `Capture.faceConfidence Float?`·`faceBox Json?`(`prisma/schema.prisma:178-179`)가 바로 이 용도로 존재(현재 미사용) → **마이그레이션 불필요**.
- **업로드 라우트**(`apps/web/src/app/api/v1/camera-captures/route.ts`): 현재 `capture.create`에 face 필드 미포함 → 추가 필요.
- **모니터링**: `CaptureMonitor`/`CaptureThumb`(`apps/web/src/features/captures/`)가 캡쳐를 그리드로 표시. 캡쳐 조회는 `GET /api/v1/classes/[classId]/captures` → `group-captures`로 그룹핑.
- **롤백 맥락**: "카메라 미점등 감지"(LiveKit 폴링 + 알림 + 넛지)는 롤백되고 캡쳐(사진)만 보존됨. 본 기능은 사진/캡쳐 기반 방향과 일치하되 알림은 도입하지 않음.

## 설계

### 1. 공통 검출 모듈 — `apps/web/src/features/camera/lib/face-detect.ts`
- MediaPipe `FaceDetector`를 **lazy 싱글톤**으로 로드(최초 1회 WASM+모델 init). 모델/wasm은 `apps/web/public/models/face-detector/`에 self-host(외부 CDN 의존 X).
- API: `detectFace(source: HTMLVideoElement | HTMLCanvasElement | ImageBitmap): Promise<FaceResult | null>`
  - `FaceResult = { score: number; box: { x: number; y: number; w: number; h: number } }` — `box`는 **정규화 좌표(0~1)** (소스 해상도 무관, 캡쳐/표시 모두 재사용).
  - 다중 검출 시 **최고 점수 1개**만 반환(학생 본인 1명 가정). 없으면 `null`.
- `isFaceDetectSupported()` + lazy-load 실패 시 전 기능 graceful no-op(모듈이 throw 안 함).
- **순수 헬퍼 분리**(TDD 대상): `pickPrimaryDetection(detections)`, `toNormalizedBox(raw, srcW, srcH)`, `confidenceToPercent(score)`, `isFaceDetected(score, threshold)`. MediaPipe 호출부는 얇게 감싸 mock 가능.

### 2. 실시간 PiP 오버레이
- 대상: `CameraPiP`(채팅, `apps/web/src/features/camera/components/CameraPiP.tsx`) + `VideoRoom`의 `PiPView`(강의, `apps/web/src/features/video/components/VideoRoom.tsx`). **본인 로컬 카메라 트랙만.**
- 훅 `useFaceOverlay(videoEl, { enabled })` (`apps/web/src/features/camera/hooks/useFaceOverlay.ts`):
  - 기본 주기 ~1s 스로틀, 입력 다운스케일(예: 긴 변 256px).
  - **적응형 백오프**: 첫 추론 시간 측정 → 느리면(예: >80ms) 주기↑(2s) 또는 비활성. `navigator.hardwareConcurrency`/모바일이면 보수적 시작.
  - 탭 숨김(`document.hidden`)·카메라 OFF·PiP 미표시 시 정지(rVFC/타이머 해제).
  - 결과를 state로 노출 → PiP가 **얼굴 박스(정규화→픽셀 변환)** + **`87%` 배지** 오버레이.
- **토글**: 미디어 설정에 "내 화면 얼굴 표시"(기본 ON), `media-settings`(localStorage 래퍼)에 저장. OFF면 훅 비활성.

### 3. 10분 캡쳐 통합
- `useCameraCapture`의 `captureStreamToBlob`에서 `ctx.drawImage` 직후, `toBlob` 전에 `detectFace(canvas)` 1회 호출.
- 결과를 캡쳐 업로드 `FormData`에 추가: `faceConfidence`(문자열 숫자), `faceBox`(JSON 문자열 `{x,y,w,h}`). 검출 `null`이면 두 필드 **미첨부**.
- **검출 실패/미지원이 캡쳐 업로드를 막지 않음** — face 데이터는 전부 optional. (검출 try/catch로 감싸 본 흐름 보호.)
- 업로드 라우트(`camera-captures/route.ts`) POST:
  - `faceConfidence` 파싱: `0~1` float만 허용, 그 외 무시(null).
  - `faceBox` 파싱: JSON `{x,y,w,h}` 각 `0~1` 숫자 검증(Zod), 실패 시 무시(null).
  - `prisma.capture.create`에 `faceConfidence`/`faceBox` 포함.

### 4. 데이터 모델 — 마이그레이션 불필요
- `Capture.faceConfidence Float?`(0~1) + `faceBox Json?`(`{x,y,w,h}` 정규화) 그대로 사용.
- 기존 캡쳐(필드 null)는 모니터링에서 "정보 없음"으로 표시(배지 없음/회색).

### 5. 매니저 모니터링 표시
- 캡쳐 조회 API(`GET /api/v1/classes/[classId]/captures`)의 select·`CaptureRow` 타입·`group-captures`에 `faceConfidence`/`faceBox` **추가 전달**.
- `CaptureThumb`(`apps/web/src/features/captures/components/CaptureThumb.tsx`):
  - `faceBox` 있으면 썸네일 위에 박스 오버레이(정규화→썸네일 픽셀).
  - `faceConfidence` % 표시. 임계값(`FACE_DETECTED_THRESHOLD = 0.5`) 미만/null이면 **"얼굴 미감지" 배지**.
- `CaptureMonitor`: 매니저용 **수동 필터 토글**("얼굴 미감지만 보기") — 클라 측 필터(이미 로드된 캡쳐 대상). 알림/자동 액션 없음.

### 6. 개인정보·보안
- 검출은 **클라이언트에서만**. 저장은 **박스 좌표(0~1) + 점수**뿐 — 얼굴 임베딩/식별 정보 저장 안 함.
- 이미지 저장은 기존 OCI 캡쳐 그대로(추가 저장물 없음).
- 캡쳐 조회·이미지는 기존 `canViewCaptures`(MANAGER+ADMIN) 게이트 그대로 — face 필드도 같은 게이트 안에서만 노출.

### 7. 성능 / 저사양 대응
- 캡쳐 검출: 10분 1회 → 무시 가능 수준. 모델 lazy-load(최초 1회 ~1~2MB).
- 실시간 PiP: §2 적응형(스로틀·다운스케일·백오프·토글). 각 기기 본인 1명만 검출 → 인원수로 부하 안 늘어남. GPU(WebGL/WebGPU) 가용 시 오프로드, 없으면 WASM+SIMD.

### 8. 에러 처리
- 모델 로드 실패/미지원: PiP 오버레이 미표시, 캡쳐는 face 필드 없이 정상 업로드. 콘솔 warn만.
- 검출 예외: try/catch로 흡수, 본 흐름(캡쳐/PiP 렌더) 영향 없음.
- 업로드 라우트: faceBox/faceConfidence 형식 불량 → 해당 필드만 null 처리(요청 자체는 성공).

### 9. 테스트
- **순수 헬퍼(TDD)**: `toNormalizedBox`, `pickPrimaryDetection`, `confidenceToPercent`, `isFaceDetected`(임계값), faceBox Zod 검증, 적응형 주기 결정 함수.
- **업로드 라우트**: faceConfidence/faceBox 저장 + 형식불량 무시(mock prisma/auth).
- **컴포넌트/훅**: typecheck/lint, 배포 후 운영 런타임(저사양·모바일 포함) 확인.

### 10. Review Gate
- **마이그레이션 없음**(컬럼 기존) + auth/livekit 토큰·webhook 코어 미변경 → **Review Gate 아님**(Tier 2 이하, 자율 진행).
- LiveKit은 렌더된 로컬 비디오 프레임만 읽음(토큰/룸 미변경).

## 파일 구조 요약
- **Create**
  - `apps/web/src/features/camera/lib/face-detect.ts` (+ `_lib.test.ts` 순수 헬퍼)
  - `apps/web/src/features/camera/hooks/useFaceOverlay.ts`
  - `apps/web/public/models/face-detector/*` (self-host wasm/model 에셋)
- **Modify**
  - `apps/web/src/features/camera/hooks/useCameraCapture.ts` (캡쳐 시 검출 + FormData)
  - `apps/web/src/app/api/v1/camera-captures/route.ts` (faceConfidence/faceBox 파싱·저장)
  - `apps/web/src/features/camera/components/CameraPiP.tsx` (오버레이)
  - `apps/web/src/features/video/components/VideoRoom.tsx` (PiPView 오버레이)
  - `apps/web/src/app/api/v1/classes/[classId]/captures/route.ts` (face 필드 select·반환)
  - `apps/web/src/features/captures/lib/group-captures.ts` (CaptureRow에 face 필드)
  - `apps/web/src/features/captures/components/CaptureThumb.tsx` (박스+% 표시·배지)
  - `apps/web/src/features/captures/components/CaptureMonitor.tsx` (미감지 필터)
  - 미디어 설정(토글) — `apps/web/src/lib/media-settings.ts` + 설정 UI
- **Dependency**: `@mediapipe/tasks-vision` 추가 (모델/wasm은 public에 self-host)
