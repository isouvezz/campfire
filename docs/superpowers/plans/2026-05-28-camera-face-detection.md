# 카메라 얼굴인식 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 학생 카메라에 클라이언트 얼굴 검출을 붙여 — PiP에 실시간 박스+신뢰도(%) 오버레이, 10분 캡쳐에 신뢰도·박스 저장, 매니저 모니터링에 박스+%·"얼굴 미감지" 배지/필터를 제공한다.

**Architecture:** 검출은 전부 클라이언트(MediaPipe Face Detector, WASM, self-host, lazy-load). 캡쳐는 기존 canvas 프레임에서 1회 검출해 업로드 payload에 실어 기존 `Capture.faceConfidence/faceBox` 컬럼(이미 존재)에 저장. PiP는 다운스케일 canvas로 ~1s 스로틀(적응형 백오프) 검출. 자동 알림/넛지 없음.

**Tech Stack:** Next.js 14, React, TypeScript(strict, `noPropertyAccessFromIndexSignature`), `@mediapipe/tasks-vision`, Prisma, vitest + @testing-library.

**Spec:** `docs/superpowers/specs/2026-05-28-camera-face-detection-design.md`

---

## 파일 구조

- **Create**
  - `apps/web/src/features/camera/lib/face-detect-lib.ts` (+ `face-detect-lib.test.ts`) — 순수 헬퍼 + 공유 타입.
  - `apps/web/src/features/camera/lib/face-detect.ts` — MediaPipe lazy 싱글톤 래퍼(`detectFace`, `isFaceDetectSupported`).
  - `apps/web/src/features/camera/hooks/useFaceOverlay.ts` — 적응형 실시간 검출 훅.
  - `apps/web/public/models/face-detector/` — self-host wasm + `blaze_face_short_range.tflite`.
- **Modify**
  - `apps/web/package.json` — `@mediapipe/tasks-vision` 추가.
  - `apps/web/src/features/camera/hooks/useCameraCapture.ts` — 캡쳐 시 검출 + FormData.
  - `apps/web/src/app/api/v1/camera-captures/route.ts` (+ `__tests__/route.test.ts`) — faceConfidence/faceBox 파싱·저장.
  - `apps/web/src/app/api/v1/classes/[classId]/captures/route.ts` — face 필드 select·반환.
  - `apps/web/src/features/captures/lib/group-captures.ts` — CaptureRow·JobEntry에 face 필드.
  - `apps/web/src/features/captures/components/CaptureThumb.tsx` — 박스+%·배지.
  - `apps/web/src/features/captures/components/CaptureMonitor.tsx` — "얼굴 미감지" 필터.
  - `apps/web/src/features/camera/components/CameraPiP.tsx` — 오버레이.
  - `apps/web/src/features/video/components/VideoRoom.tsx` — PiPView 오버레이.
  - `apps/web/src/lib/media-settings.ts` — `faceOverlayEnabled` 토글.
  - `apps/web/src/components/ui/MediaSettingsModal.tsx` — 토글 UI.

순수 로직(Task 1)·업로드 라우트(Task 3)는 TDD. MediaPipe 래퍼·훅·컴포넌트는 완전 코드 + typecheck/lint, 런타임은 배포 후 확인.

---

## Task 1: 순수 헬퍼 + 공유 타입 (TDD)

**Files:**
- Create: `apps/web/src/features/camera/lib/face-detect-lib.ts`
- Test: `apps/web/src/features/camera/lib/face-detect-lib.test.ts`

검출 결과 가공·검증·적응형 주기 결정 등 DOM/MediaPipe 비의존 순수 함수만. 업로드 라우트(Task 3)·표시(Task 4)·훅(Task 5)이 공용.

- [ ] **Step 1: 실패하는 테스트 작성** — `face-detect-lib.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import {
  toNormalizedBox,
  pickPrimaryDetection,
  confidenceToPercent,
  isFaceDetected,
  parseFaceBox,
  decideIntervalMs,
  FACE_DETECTED_THRESHOLD,
} from './face-detect-lib';

describe('toNormalizedBox', () => {
  it('픽셀 박스를 0~1로 정규화', () => {
    expect(toNormalizedBox({ originX: 64, originY: 48, width: 128, height: 96 }, 256, 192))
      .toEqual({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  });
  it('범위를 0~1로 clamp', () => {
    const b = toNormalizedBox({ originX: -10, originY: 0, width: 300, height: 200 }, 256, 192);
    expect(b.x).toBe(0);
    expect(b.w).toBeLessThanOrEqual(1);
  });
});

describe('pickPrimaryDetection', () => {
  const det = (score: number) => ({ categories: [{ score }], boundingBox: { originX: 0, originY: 0, width: 1, height: 1 } });
  it('최고 점수 1개 반환', () => {
    expect(pickPrimaryDetection([det(0.4), det(0.9), det(0.7)])?.categories[0]?.score).toBe(0.9);
  });
  it('빈 배열은 null', () => {
    expect(pickPrimaryDetection([])).toBeNull();
  });
});

describe('confidenceToPercent', () => {
  it('0~1 → 정수 %', () => {
    expect(confidenceToPercent(0.876)).toBe(88);
    expect(confidenceToPercent(0)).toBe(0);
    expect(confidenceToPercent(1)).toBe(100);
  });
});

describe('isFaceDetected', () => {
  it('임계값 이상이면 true', () => {
    expect(isFaceDetected(0.6)).toBe(true);
    expect(isFaceDetected(FACE_DETECTED_THRESHOLD)).toBe(true);
  });
  it('미만/null/undefined는 false', () => {
    expect(isFaceDetected(0.3)).toBe(false);
    expect(isFaceDetected(null)).toBe(false);
    expect(isFaceDetected(undefined)).toBe(false);
  });
});

describe('parseFaceBox', () => {
  it('정상 객체 통과', () => {
    expect(parseFaceBox({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 })).toEqual({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 });
  });
  it('JSON 문자열도 파싱', () => {
    expect(parseFaceBox('{"x":0.1,"y":0.2,"w":0.3,"h":0.4}')).toEqual({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 });
  });
  it('범위 밖/형식 불량은 null', () => {
    expect(parseFaceBox({ x: 2, y: 0, w: 0.1, h: 0.1 })).toBeNull();
    expect(parseFaceBox({ x: 0.1 })).toBeNull();
    expect(parseFaceBox('not json')).toBeNull();
    expect(parseFaceBox(null)).toBeNull();
  });
});

describe('decideIntervalMs', () => {
  it('느린 추론(>80ms)이면 주기 2000ms', () => {
    expect(decideIntervalMs(120)).toBe(2000);
  });
  it('빠르면 1000ms', () => {
    expect(decideIntervalMs(20)).toBe(1000);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test src/features/camera/lib/face-detect-lib`
Expected: FAIL — 모듈/함수 미존재.

- [ ] **Step 3: `face-detect-lib.ts` 구현**

```ts
// 얼굴 검출 결과 가공·검증·적응형 주기 결정 — DOM/MediaPipe 비의존 순수 로직.

/** 정규화 박스(0~1). 캡쳐/표시/저장 공용. */
export interface FaceBox { x: number; y: number; w: number; h: number }
/** 검출 1건 결과. */
export interface FaceResult { score: number; box: FaceBox }

/** MediaPipe Detection의 최소 형태(테스트·래퍼 공용). */
export interface RawDetection {
  categories: { score: number }[];
  boundingBox: { originX: number; originY: number; width: number; height: number };
}

/** faceConfidence가 이 값 이상이면 "얼굴 감지됨"으로 본다. */
export const FACE_DETECTED_THRESHOLD = 0.5;

function clamp01(n: number): number {
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

export function toNormalizedBox(
  raw: { originX: number; originY: number; width: number; height: number },
  srcW: number,
  srcH: number,
): FaceBox {
  if (srcW <= 0 || srcH <= 0) return { x: 0, y: 0, w: 0, h: 0 };
  const x = clamp01(raw.originX / srcW);
  const y = clamp01(raw.originY / srcH);
  return {
    x,
    y,
    w: clamp01(raw.width / srcW),
    h: clamp01(raw.height / srcH),
  };
}

export function pickPrimaryDetection<T extends RawDetection>(detections: T[]): T | null {
  let best: T | null = null;
  let bestScore = -1;
  for (const d of detections) {
    const s = d.categories[0]?.score ?? 0;
    if (s > bestScore) { bestScore = s; best = d; }
  }
  return best;
}

export function confidenceToPercent(score: number): number {
  return Math.round(clamp01(score) * 100);
}

export function isFaceDetected(score: number | null | undefined, threshold = FACE_DETECTED_THRESHOLD): boolean {
  return typeof score === 'number' && score >= threshold;
}

/** 업로드 라우트·표시 공용 faceBox 검증. 객체 또는 JSON 문자열 허용, 0~1 범위 강제. */
export function parseFaceBox(raw: unknown): FaceBox | null {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw); } catch { return null; }
  }
  if (!obj || typeof obj !== 'object') return null;
  const r = obj as Record<string, unknown>;
  const keys = ['x', 'y', 'w', 'h'] as const;
  const out = {} as FaceBox;
  for (const k of keys) {
    const v = r[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) return null;
    out[k] = v;
  }
  return out;
}

/** 적응형 주기: 첫 추론이 느리면(>80ms) 2s, 아니면 1s. */
export function decideIntervalMs(lastInferenceMs: number): number {
  return lastInferenceMs > 80 ? 2000 : 1000;
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test src/features/camera/lib/face-detect-lib`
Expected: PASS (전부).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/camera/lib/face-detect-lib.ts apps/web/src/features/camera/lib/face-detect-lib.test.ts
git commit -m "feat(camera): 얼굴 검출 순수 헬퍼·공유 타입 (TDD)"
```

---

## Task 2: MediaPipe 검출 래퍼 + 의존성 + self-host 에셋

**Files:**
- Modify: `apps/web/package.json` (의존성)
- Create: `apps/web/public/models/face-detector/` (wasm + tflite)
- Create: `apps/web/src/features/camera/lib/face-detect.ts`

MediaPipe FaceDetector를 lazy 싱글톤으로 감싸 `detectFace(canvas|image) → FaceResult | null` 제공. IMAGE 모드 단일 검출기로 캡쳐·실시간 양쪽 사용(실시간은 호출자가 다운스케일 canvas를 넘김).

- [ ] **Step 1: 의존성 추가**

Run: `pnpm --filter @campfire/web add @mediapipe/tasks-vision`
Expected: `apps/web/package.json`에 추가, 설치 성공.

- [ ] **Step 2: self-host 에셋 배치**

```bash
mkdir -p apps/web/public/models/face-detector/wasm
# wasm: 설치된 패키지에서 복사
cp node_modules/@mediapipe/tasks-vision/wasm/* apps/web/public/models/face-detector/wasm/
# 모델: MediaPipe 공개 모델 (short-range blaze face)
curl -L -o apps/web/public/models/face-detector/blaze_face_short_range.tflite \
  https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite
```
Expected: `apps/web/public/models/face-detector/wasm/`에 `.wasm`/`.js` 다수, `blaze_face_short_range.tflite`(~200KB) 존재. (네트워크 차단 시 owner가 수동 배치 — 파일만 있으면 됨.)

- [ ] **Step 3: 래퍼 구현** — `apps/web/src/features/camera/lib/face-detect.ts`:

```ts
'use client';

import {
  toNormalizedBox,
  pickPrimaryDetection,
  type FaceResult,
  type RawDetection,
} from './face-detect-lib';

const MODEL_BASE = '/models/face-detector';

type Detector = { detect(input: HTMLCanvasElement | HTMLImageElement | ImageBitmap): { detections: RawDetection[] } };

let detectorPromise: Promise<Detector | null> | null = null;

export function isFaceDetectSupported(): boolean {
  return typeof window !== 'undefined' && typeof WebAssembly === 'object';
}

async function loadDetector(): Promise<Detector | null> {
  if (!isFaceDetectSupported()) return null;
  try {
    const { FaceDetector, FilesetResolver } = await import('@mediapipe/tasks-vision');
    const vision = await FilesetResolver.forVisionTasks(`${MODEL_BASE}/wasm`);
    const detector = await FaceDetector.createFromOptions(vision, {
      baseOptions: { modelAssetPath: `${MODEL_BASE}/blaze_face_short_range.tflite`, delegate: 'GPU' },
      runningMode: 'IMAGE',
      minDetectionConfidence: 0.3,
    });
    return detector as unknown as Detector;
  } catch (err) {
    console.warn('[face-detect] detector load failed', err);
    return null;
  }
}

/**
 * canvas/image에서 얼굴 1개(최고 점수)를 검출. 정규화 박스 반환.
 * 미지원·로드실패·미검출이면 null (절대 throw 안 함 — 캡쳐/렌더 흐름 보호).
 * @param srcW/srcH 입력 픽셀 크기(정규화용). canvas면 canvas.width/height.
 */
export async function detectFace(
  source: HTMLCanvasElement | HTMLImageElement | ImageBitmap,
  srcW: number,
  srcH: number,
): Promise<FaceResult | null> {
  try {
    if (!detectorPromise) detectorPromise = loadDetector();
    const detector = await detectorPromise;
    if (!detector) return null;
    const res = detector.detect(source);
    const primary = pickPrimaryDetection(res.detections ?? []);
    if (!primary) return null;
    return {
      score: primary.categories[0]?.score ?? 0,
      box: toNormalizedBox(primary.boundingBox, srcW, srcH),
    };
  } catch (err) {
    console.warn('[face-detect] detect failed', err);
    return null;
  }
}
```

- [ ] **Step 4: typecheck**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0. (MediaPipe 타입이 설치된 버전과 다르면 `createFromOptions` 옵션 필드명을 설치 버전의 `.d.ts`에 맞춰 조정 — `delegate`/`runningMode`/`minDetectionConfidence`는 tasks-vision 표준. 임의 `any` 금지, 불일치 시 보고.)

- [ ] **Step 5: Commit**

```bash
git add apps/web/package.json ../../pnpm-lock.yaml apps/web/src/features/camera/lib/face-detect.ts apps/web/public/models/face-detector
git commit -m "feat(camera): MediaPipe 얼굴 검출 래퍼 + self-host 모델/wasm"
```
(루트에서 실행 시 lockfile 경로는 `pnpm-lock.yaml`.)

---

## Task 3: 캡쳐 검출 통합 + 업로드 저장 (TDD)

**Files:**
- Modify: `apps/web/src/features/camera/hooks/useCameraCapture.ts`
- Modify: `apps/web/src/app/api/v1/camera-captures/route.ts`
- Test: `apps/web/src/app/api/v1/camera-captures/__tests__/route.test.ts`

캡쳐 canvas에서 검출 → FormData에 `faceConfidence`/`faceBox` 추가 → 라우트가 검증 후 `Capture.create`에 저장.

- [ ] **Step 1: 라우트 저장 실패 테스트 작성** — `apps/web/src/app/api/v1/camera-captures/__tests__/route.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    enrollment: { findUnique: vi.fn() },
    capture: { findUnique: vi.fn(), create: vi.fn() },
  },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/env', () => ({ env: { oci: { namespace: 'ns', accessKey: 'ak', secretKey: 'sk', region: 'r', bucket: 'b' } } }));
vi.mock('@aws-sdk/client-s3', () => ({ S3Client: vi.fn(() => ({ send: vi.fn() })), PutObjectCommand: vi.fn((a) => a) }));
import { POST } from '../route';

function form(extra: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.append('jobId', 'cap-202605281400');
  fd.append('classId', 'class1');
  fd.append('image', new File([new Uint8Array([1, 2, 3])], 'x.jpg', { type: 'image/jpeg' }));
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  return fd;
}
function req(fd: FormData): Request { return new Request('http://x', { method: 'POST', body: fd }); }

describe('POST camera-captures faceConfidence/faceBox 저장', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u1' } });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ userId: 'u1' });
    mockPrisma.capture.findUnique.mockResolvedValue(null);
    mockPrisma.capture.create.mockResolvedValue({ id: 'cap1' });
  });

  it('faceConfidence·faceBox를 create에 저장', async () => {
    await POST(req(form({ faceConfidence: '0.87', faceBox: '{"x":0.1,"y":0.2,"w":0.3,"h":0.4}' })));
    expect(mockPrisma.capture.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ faceConfidence: 0.87, faceBox: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }) }),
    );
  });

  it('형식 불량 faceBox는 null로 저장(요청은 성공)', async () => {
    const res = await POST(req(form({ faceConfidence: 'abc', faceBox: 'not-json' })));
    expect(res.status).toBe(201);
    const arg = mockPrisma.capture.create.mock.calls[0][0];
    expect(arg.data.faceConfidence).toBeNull();
    expect(arg.data.faceBox).toBeNull();
  });

  it('face 필드 미첨부 시 null', async () => {
    await POST(req(form()));
    const arg = mockPrisma.capture.create.mock.calls[0][0];
    expect(arg.data.faceConfidence).toBeNull();
    expect(arg.data.faceBox).toBeNull();
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test 'src/app/api/v1/camera-captures'`
Expected: FAIL — create가 face 필드를 받지 않음(현재 코드).

- [ ] **Step 3: 라우트 수정** — `camera-captures/route.ts`

(a) 상단 import에 추가:
```ts
import { parseFaceBox } from '@/features/camera/lib/face-detect-lib';
```

(b) `prisma.capture.create` **직전**에 face 필드 파싱 추가:
```ts
  const rawConfidence = formData.get('faceConfidence');
  const parsedConfidence = typeof rawConfidence === 'string' ? Number(rawConfidence) : NaN;
  const faceConfidence = Number.isFinite(parsedConfidence) && parsedConfidence >= 0 && parsedConfidence <= 1
    ? parsedConfidence
    : null;
  const rawBox = formData.get('faceBox');
  const faceBox = typeof rawBox === 'string' ? parseFaceBox(rawBox) : null;
```

(c) `capture.create`의 `data`에 두 필드 추가:
```ts
  const capture = await prisma.capture.create({
    data: {
      userId: session.user.id,
      classId,
      capturedAt: now,
      fileKey,
      fileSize: BigInt(image.size),
      jobId,
      faceConfidence,
      faceBox: faceBox ?? undefined,
    },
    select: { id: true },
  });
```
(`faceBox`는 `Json?` — `null` 저장 의도면 `?? Prisma.JsonNull`도 가능하나, 미설정(`undefined`)이면 컬럼 null 유지로 충분. 테스트는 `data.faceBox`가 `null`/`undefined` 둘 다 통과하도록 `toBeNull` 대신 falsy 확인이 필요하면 `?? null`로 명시. → **명시 위해 `faceBox: faceBox` 그대로 두고 null 허용**: `faceBox`가 `FaceBox | null`이므로 `faceBox: faceBox`로 두면 null이 그대로 들어가 테스트의 `toBeNull()` 통과.)

> 최종 형태(명확화): `data`에 `faceConfidence,` 와 `faceBox,` 를 그대로 넣는다(둘 다 `number|null` / `FaceBox|null`). Prisma `Json?`에 `null` 허용됨.

- [ ] **Step 4: 라우트 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test 'src/app/api/v1/camera-captures'`
Expected: PASS (3 tests).

- [ ] **Step 5: `useCameraCapture` 검출 통합**

`captureStreamToBlob`가 canvas를 만든 직후(`ctx.drawImage(...)` 다음, `toBlob` 전)에 검출하도록 — 시그니처를 바꿔 `{ blob, face }`를 반환한다.

(a) 상단 import 추가:
```ts
import { detectFace } from '../lib/face-detect';
import type { FaceResult } from '../lib/face-detect-lib';
```

(b) `captureStreamToBlob` 반환 타입을 `{ blob: Blob; face: FaceResult | null } | null`로 변경하고, `ctx.drawImage(video, 0, 0, width, height);` 다음에:
```ts
  // 얼굴 검출(실패해도 캡쳐 흐름 막지 않음 — face는 optional).
  let face: FaceResult | null = null;
  try { face = await detectFace(canvas, width, height); } catch { face = null; }
```
그리고 마지막 `toBlob` Promise를 `{ blob, face }`로 감싸 반환:
```ts
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/jpeg', JPEG_QUALITY);
  });
  if (!blob) return null;
  return { blob, face };
```

(c) 호출부(현재 `blob = await captureStreamToBlob(stream)`)를 교체:
```ts
      let result: { blob: Blob; face: FaceResult | null } | null = null;
      try {
        result = await captureStreamToBlob(stream);
      } catch (err) {
        console.warn('[camera-capture] capture failed', err);
        void reportSkip(payload.jobId, classId, 'CAPTURE_FAILED');
        return;
      }
      if (!result) {
        void reportSkip(payload.jobId, classId, 'CAPTURE_FAILED');
        return;
      }

      const fd = new FormData();
      fd.append('jobId', payload.jobId);
      fd.append('classId', classId);
      fd.append('image', result.blob, `${payload.jobId}.jpg`);
      if (result.face) {
        fd.append('faceConfidence', String(result.face.score));
        fd.append('faceBox', JSON.stringify(result.face.box));
      }
```
(이하 fetch POST는 동일.)

- [ ] **Step 6: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/camera/hooks/useCameraCapture.ts src/app/api/v1/camera-captures/route.ts`
Expected: exit 0, lint 0.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/features/camera/hooks/useCameraCapture.ts apps/web/src/app/api/v1/camera-captures/route.ts apps/web/src/app/api/v1/camera-captures/__tests__/route.test.ts
git commit -m "feat(camera): 캡쳐 시 얼굴 검출 → faceConfidence/faceBox 저장 (TDD)"
```

---

## Task 4: 매니저 모니터링 표시 (박스+%·미감지 배지·필터)

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/captures/route.ts`
- Modify: `apps/web/src/features/captures/lib/group-captures.ts`
- Modify: `apps/web/src/features/captures/components/CaptureThumb.tsx`
- Modify: `apps/web/src/features/captures/components/CaptureMonitor.tsx`

- [ ] **Step 1: 캡쳐 조회 API에 face 필드 추가**

`classes/[classId]/captures/route.ts`의 `prisma.capture.findMany`:
- `select`에 `faceConfidence: true, faceBox: true` 추가.
- `capRows` 매핑에 추가: `faceConfidence: c.faceConfidence, faceBox: c.faceBox as { x:number;y:number;w:number;h:number } | null`.

구체 교체 — 기존:
```ts
    prisma.capture.findMany({
      where: { classId, capturedAt: { gte: start, lt: end } },
      select: { id: true, userId: true, jobId: true, capturedAt: true },
      orderBy: { capturedAt: 'asc' },
    }),
```
→
```ts
    prisma.capture.findMany({
      where: { classId, capturedAt: { gte: start, lt: end } },
      select: { id: true, userId: true, jobId: true, capturedAt: true, faceConfidence: true, faceBox: true },
      orderBy: { capturedAt: 'asc' },
    }),
```
그리고 `capRows` 매핑:
```ts
  const capRows: CaptureRow[] = captures.map((c) => ({
    id: c.id, userId: c.userId, jobId: c.jobId, capturedAt: c.capturedAt.toISOString(),
    faceConfidence: c.faceConfidence ?? null,
    faceBox: parseFaceBox(c.faceBox) ,
  }));
```
import 추가: `import { parseFaceBox } from '@/features/camera/lib/face-detect-lib';`

- [ ] **Step 2: `group-captures.ts` 타입 확장**

`CaptureRow`·`JobEntry`에 face 필드 추가 + captured 엔트리에 전달:
```ts
import type { FaceBox } from '@/features/camera/lib/face-detect-lib';

export interface CaptureRow { id: string; userId: string; jobId: string; capturedAt: string; faceConfidence?: number | null; faceBox?: FaceBox | null; }
```
`JobEntry`에 `faceConfidence?: number | null; faceBox?: FaceBox | null;` 추가. captured 분기 반환에 추가:
```ts
      if (cap) return { userId: m.userId, name: m.name, status: 'captured', captureId: cap.id, capturedAt: cap.capturedAt, faceConfidence: cap.faceConfidence ?? null, faceBox: cap.faceBox ?? null };
```

- [ ] **Step 3: `CaptureThumb.tsx` 박스+%·배지**

import 추가:
```ts
import { confidenceToPercent, isFaceDetected } from '../../camera/lib/face-detect-lib';
```
`captured && entry.captureId` 분기의 `<img>` 바로 뒤(같은 컨테이너 내)에 박스+배지 오버레이 추가:
```tsx
      {captured && entry.captureId && entry.faceBox && (
        <div
          className="pointer-events-none absolute border-2 border-emerald-400/80"
          style={{
            left: `${entry.faceBox.x * 100}%`,
            top: `${entry.faceBox.y * 100}%`,
            width: `${entry.faceBox.w * 100}%`,
            height: `${entry.faceBox.h * 100}%`,
          }}
        />
      )}
      {captured && (
        <div className="pointer-events-none absolute bottom-0 right-0 m-1 rounded bg-black/60 px-1 py-0.5 text-[10px] text-white">
          {isFaceDetected(entry.faceConfidence)
            ? `${confidenceToPercent(entry.faceConfidence as number)}%`
            : '얼굴 미감지'}
        </div>
      )}
```
> 주의(근사): 썸네일 `<img>`가 `object-cover`라 박스가 정확히 안 맞을 수 있음(원본 종횡비≠16:10 시 crop). v1 허용 — 정밀 정렬은 후속. %·배지는 정확.

- [ ] **Step 4: `CaptureMonitor.tsx` "얼굴 미감지" 필터**

`grep -n "useState\|filter\|jobs" apps/web/src/features/captures/components/CaptureMonitor.tsx`로 필터 영역 확인 후, 기존 필터 바에 체크박스 추가하고 entries 렌더 전에 적용:
```tsx
const [faceOnly, setFaceOnly] = useState(false);
// ...필터 바에:
<label className="flex items-center gap-1.5 text-[12px] text-zinc-300">
  <input type="checkbox" checked={faceOnly} onChange={(e) => setFaceOnly(e.target.checked)} className="rounded border-zinc-600 bg-zinc-800" />
  <span>얼굴 미감지만</span>
</label>
// ...entries 렌더 시 (captured인데 미감지인 것만):
const shown = faceOnly ? entries.filter((e) => e.status === 'captured' && !isFaceDetected(e.faceConfidence)) : entries;
```
import: `import { isFaceDetected } from '../../camera/lib/face-detect-lib';`
(정확한 변수명·위치는 파일 구조에 맞춰 적용. faceOnly가 entries 그리드 map 대상을 `shown`으로 바꾸는 것이 핵심.)

- [ ] **Step 5: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/captures src/app/api/v1/classes/[classId]/captures/route.ts`
Expected: exit 0, lint 0.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/app/api/v1/classes/\[classId\]/captures/route.ts apps/web/src/features/captures
git commit -m "feat(captures): 모니터링에 얼굴 박스·신뢰도·미감지 배지/필터 표시"
```

---

## Task 5: 실시간 검출 훅 `useFaceOverlay` (적응형)

**Files:**
- Create: `apps/web/src/features/camera/hooks/useFaceOverlay.ts`
- Modify: `apps/web/src/lib/media-settings.ts`

- [ ] **Step 1: media-settings에 토글 추가**

`MediaSettings` 인터페이스에 추가:
```ts
  /** PiP 실시간 얼굴 오버레이 표시 (기본 ON). */
  faceOverlayEnabled?: boolean;
```
`DEFAULT_SETTINGS`에 `faceOverlayEnabled: true,` 추가. (헬퍼: `getMediaSettings().faceOverlayEnabled !== false`로 기본 ON 처리.)

- [ ] **Step 2: 훅 작성** — `apps/web/src/features/camera/hooks/useFaceOverlay.ts`:

```ts
'use client';

import { useEffect, useRef, useState } from 'react';
import { detectFace } from '../lib/face-detect';
import { decideIntervalMs, type FaceResult } from '../lib/face-detect-lib';

const DOWNSCALE_MAX = 256;

/**
 * videoEl의 본인 카메라에서 ~1s(적응형) 주기로 얼굴 검출 → FaceResult 노출.
 * 다운스케일 canvas로 추론, 첫 추론 시간으로 주기 백오프, 탭 숨김/비활성 시 정지.
 * enabled=false면 아무것도 안 함(저사양 토글 OFF).
 */
export function useFaceOverlay(videoEl: HTMLVideoElement | null, enabled: boolean): FaceResult | null {
  const [face, setFace] = useState<FaceResult | null>(null);
  const cancelledRef = useRef(false);

  useEffect(() => {
    cancelledRef.current = false;
    if (!enabled || !videoEl) { setFace(null); return; }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    let timer: ReturnType<typeof setTimeout> | null = null;
    let interval = 1000;

    async function tick() {
      if (cancelledRef.current) return;
      const v = videoEl;
      if (!ctx || !v || document.hidden || v.videoWidth === 0 || v.readyState < 2) {
        timer = setTimeout(() => void tick(), interval);
        return;
      }
      const scale = Math.min(1, DOWNSCALE_MAX / Math.max(v.videoWidth, v.videoHeight));
      const w = Math.round(v.videoWidth * scale);
      const h = Math.round(v.videoHeight * scale);
      canvas.width = w; canvas.height = h;
      ctx.drawImage(v, 0, 0, w, h);
      const t0 = performance.now();
      const result = await detectFace(canvas, w, h);
      interval = decideIntervalMs(performance.now() - t0);
      if (cancelledRef.current) return;
      setFace(result);
      timer = setTimeout(() => void tick(), interval);
    }

    void tick();
    return () => {
      cancelledRef.current = true;
      if (timer) clearTimeout(timer);
    };
  }, [videoEl, enabled]);

  return face;
}
```

- [ ] **Step 3: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/camera/hooks/useFaceOverlay.ts src/lib/media-settings.ts`
Expected: exit 0, lint 0.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/features/camera/hooks/useFaceOverlay.ts apps/web/src/lib/media-settings.ts
git commit -m "feat(camera): 적응형 실시간 얼굴 오버레이 훅 useFaceOverlay + 설정 토글"
```

---

## Task 6: PiP 오버레이 배선 (채팅 PiP + 강의 PiP) + 설정 UI

**Files:**
- Modify: `apps/web/src/features/camera/components/CameraPiP.tsx`
- Modify: `apps/web/src/features/video/components/VideoRoom.tsx`
- Modify: `apps/web/src/components/ui/MediaSettingsModal.tsx`

각 PiP의 본인 카메라 `<video>` 요소 ref를 잡아 `useFaceOverlay`에 넘기고, 박스+% 배지를 비디오 위에 절대배치로 오버레이.

- [ ] **Step 1: 공용 오버레이 컴포넌트 작성** (DRY) — `apps/web/src/features/camera/components/FaceOverlay.tsx`:

```tsx
'use client';

import { confidenceToPercent } from '../lib/face-detect-lib';
import type { FaceResult } from '../lib/face-detect-lib';

/** 비디오 위에 절대배치되는 얼굴 박스+% 오버레이. 부모는 relative여야 함. */
export function FaceOverlay({ face }: { face: FaceResult | null }) {
  if (!face) return null;
  return (
    <>
      <div
        className="pointer-events-none absolute rounded-sm border-2 border-emerald-400/80"
        style={{ left: `${face.box.x * 100}%`, top: `${face.box.y * 100}%`, width: `${face.box.w * 100}%`, height: `${face.box.h * 100}%` }}
      />
      <div className="pointer-events-none absolute left-1 top-1 rounded bg-emerald-500/80 px-1 py-0.5 text-[10px] font-medium text-white">
        {confidenceToPercent(face.score)}%
      </div>
    </>
  );
}
```

- [ ] **Step 2: CameraPiP 배선**

`grep -n "<video\|videoRef\|useRef\|return (" apps/web/src/features/camera/components/CameraPiP.tsx`로 본인 카메라 `<video>`와 그 컨테이너 확인. 본인 카메라 video에 `ref={videoRef}` 부여(없으면 추가), 컨테이너가 `relative`인지 확인 후 그 안에 오버레이 추가:
```tsx
// 상단
import { useFaceOverlay } from '../hooks/useFaceOverlay';
import { FaceOverlay } from './FaceOverlay';
import { getMediaSettings } from '@/lib/media-settings';
// 컴포넌트 본문
const videoRef = useRef<HTMLVideoElement | null>(null);
const [overlayEnabled] = useState(() => getMediaSettings().faceOverlayEnabled !== false);
const face = useFaceOverlay(videoRef.current, overlayEnabled);
// 본인 카메라 <video ... ref={videoRef} /> 의 relative 컨테이너 안에:
<FaceOverlay face={face} />
```
> CameraPiP가 LiveKit `VideoTrack`(컴포넌트)으로 렌더하면 내부 `<video>` ref 직접 접근이 어려움 → 컨테이너에서 `containerRef.current?.querySelector('video')`로 video 요소를 잡아 state에 저장하는 패턴 사용(아래 VideoRoom과 동일). CameraPiP가 native `<video>`면 ref 직접.

- [ ] **Step 3: VideoRoom PiPView 배선**

`PiPView`(VideoRoom.tsx)의 본인 카메라 `VideoTrack` 컨테이너에 ref를 달고 video 요소를 추출:
```tsx
// PiPView 본문
const camContainerRef = useRef<HTMLDivElement | null>(null);
const [camVideoEl, setCamVideoEl] = useState<HTMLVideoElement | null>(null);
const [overlayEnabled] = useState(() => getMediaSettings().faceOverlayEnabled !== false);
useEffect(() => {
  const el = camContainerRef.current?.querySelector('video') ?? null;
  setCamVideoEl(el);
});
const face = useFaceOverlay(camVideoEl, overlayEnabled);
// 본인 카메라 VideoTrack을 감싼 div에 ref={camContainerRef} (relative) + 내부에 <FaceOverlay face={face} />
```
import 추가: `useFaceOverlay`, `FaceOverlay`, `getMediaSettings`, (이미 useRef/useEffect/useState 사용 중).
> 화면공유 썸네일이 아닌 **본인 카메라** 영역에만 부착. 화면공유 활성 시 카메라 썸네일(w-28)에 부착하거나 생략 — 생략 허용(카메라 메인일 때만 오버레이).

- [ ] **Step 4: MediaSettingsModal 토글 UI**

`grep -n "noiseSuppression\|autoGainControl\|label" apps/web/src/components/ui/MediaSettingsModal.tsx`로 기존 토글 패턴 확인 후, 동일 패턴으로 "내 화면 얼굴 표시" 체크박스 추가 — `getMediaSettings().faceOverlayEnabled !== false` 초기값, 변경 시 `saveMediaSettings({ faceOverlayEnabled: checked })`.

- [ ] **Step 5: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/camera/components/FaceOverlay.tsx src/features/camera/components/CameraPiP.tsx src/features/video/components/VideoRoom.tsx src/components/ui/MediaSettingsModal.tsx`
Expected: exit 0, lint 0.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/features/camera/components/FaceOverlay.tsx apps/web/src/features/camera/components/CameraPiP.tsx apps/web/src/features/video/components/VideoRoom.tsx apps/web/src/components/ui/MediaSettingsModal.tsx
git commit -m "feat(camera): 채팅·강의 PiP에 실시간 얼굴 오버레이 + 설정 토글"
```

---

## Task 7: 전체 검증

**Files:** 없음(검증 전용).

- [ ] **Step 1: 전체 verify**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test src/features/camera 'src/app/api/v1/camera-captures' && pnpm --filter @campfire/web lint && pnpm --filter @campfire/web build`
Expected: typecheck 0, 신규 테스트 통과, lint 0, build exit 0(에셋·dynamic import 포함 번들 성공).

- [ ] **Step 2: 번들 영향 확인**

Run: `pnpm --filter @campfire/web build`의 출력에서 메인 청크가 MediaPipe로 커지지 않았는지(동적 import라 별도 청크여야) 확인.

- [ ] **Step 3: 런타임 검증(배포 후, chrome-devtools)**

운영(campfire.likelion.net)에서:
1. 채팅/강의 PiP에서 본인 얼굴 → 박스 + % 배지 표시. 얼굴 가리면 박스 사라짐.
2. 설정 "내 화면 얼굴 표시" OFF → 오버레이 사라짐(검출 정지).
3. 10분 캡쳐(또는 강제 트리거) 후 매니저 모니터링 → 썸네일에 % / "얼굴 미감지" 배지, faceBox 박스, 필터 동작.
4. 저사양/모바일에서 PiP 끊김 없는지(적응형 백오프) 확인.
5. 미지원/검출 실패 시에도 캡쳐 업로드·PiP 렌더 정상(graceful).

---

## 자체 점검 결과

- **Spec 커버리지**: 검출모듈(T2)·순수헬퍼(T1)·캡쳐저장(T3)·모니터링 박스/%/배지/필터(T4)·실시간 훅 적응형(T5)·PiP 오버레이+토글(T6)·개인정보(클라검출·박스+점수만, T2/T3)·마이그레이션 없음(T3/T4)·저사양(T5 적응형) — 전 항목 매핑.
- **타입 일관성**: `FaceBox`/`FaceResult`/`RawDetection`는 T1 `face-detect-lib.ts` 단일 정의 → T2 래퍼·T3 캡쳐·T4 표시·T5 훅·T6 오버레이가 import. `detectFace(source, srcW, srcH)` 시그니처 T2 정의 ↔ T3·T5 호출 일치. `parseFaceBox` T1 정의 ↔ T3 라우트·T4 조회 사용. `confidenceToPercent`/`isFaceDetected` T1 ↔ T4·T6 사용.
- **Review Gate**: 마이그레이션 없음(컬럼 기존) + auth/livekit 토큰·webhook 미변경 → 아님.
- **빌드 그린 순서**: T1(헬퍼)→T2(래퍼, 헬퍼 import)→T3(캡쳐, 래퍼+헬퍼)→T4(표시, 헬퍼)→T5(훅, 래퍼+헬퍼)→T6(오버레이, 훅+헬퍼). 각 Task 종료 시 import 대상이 이미 존재.
- **알려진 한계**: 썸네일 박스는 `object-cover` 근사(정밀 정렬 후속). MediaPipe 타입은 설치 버전에 맞춰 옵션 필드 확인 필요(T2 Step4 명시).
```
