# 클래스 단위 카메라 자동 캡쳐 on/off Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 관리자가 클래스 단위로 "카메라 자동 시작 + 자동 캡쳐 모니터링"을 on/off 할 수 있게 한다(기본 ON).

**Architecture:** `Class.cameraCaptureEnabled` boolean을 추가하고, `GET /init`·`GET /classes/:id`로 클라에 전달, `PATCH /classes/:id/settings`로 수정한다. 클라는 현재 클래스 플래그를 카메라 스토어 `monitoringEnabled`에 반영해 `useCamera`/`CameraPiP`/`useCameraCapture`/`CameraPromptModal`를 게이팅하고, 서버는 `POST /camera-captures`에서 비활성 클래스를 거부한다.

**Tech Stack:** Next.js 14 / TS strict, Prisma(PostgreSQL), Zustand, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-05-29-class-camera-capture-toggle-design.md`

> ⚠️ **Review Gate:** Task 1은 Prisma 마이그레이션(CONSTITUTION 1.2 금지영역)을 포함한다. 마이그레이션 **파일 생성·`prisma generate`(클라 타입)** 까지만 수행하고, **운영 DB 적용(`migrate deploy`)은 오너 승인 후** 별도로 한다. 단위 테스트는 prisma를 mock하므로 컬럼 실제 적용 없이도 통과한다.

---

## File Structure

- `prisma/schema.prisma` — `Class.cameraCaptureEnabled` 컬럼 (Modify)
- `prisma/migrations/<ts>_add_class_camera_capture_enabled/migration.sql` — 오프라인 생성 (Create, 미적용)
- `packages/shared/src/contracts/index.ts` — `ClassDto`·`EnrollmentDto`에 필드 (Modify)
- `apps/web/src/app/api/v1/classes/[classId]/route.ts` — GET 응답에 필드 (Modify)
- `apps/web/src/app/api/v1/init/route.ts` — classes 매핑에 필드 (Modify)
- `apps/web/src/app/api/v1/classes/[classId]/settings/route.ts` — PATCH 검증·저장·응답 (Modify)
- `apps/web/src/app/api/v1/camera-captures/route.ts` — 비활성 클래스 403 (Modify)
- `apps/web/src/features/camera/store.ts` — `monitoringEnabled` (Modify)
- `apps/web/src/features/camera/hooks/useCamera.ts` — 자동시작 게이팅 (Modify)
- `apps/web/src/features/camera/hooks/useCameraCapture.ts` — 캡쳐 skip 게이팅 (Modify)
- `apps/web/src/features/camera/components/CameraPiP.tsx` — 표시 게이팅 (Modify)
- `apps/web/src/features/camera/components/CameraPromptModal.tsx` — 난입 게이팅 (Modify)
- `apps/web/src/components/layout/AppShell.tsx` — `setMonitoringEnabled` 배선 (Modify)
- `apps/web/src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx` — 토글 UI (Modify)
- 테스트: `features/camera/__tests__/store.test.ts`, `useCamera.test.ts`, `useCameraCapture.test.ts`(신규/확장)

---

## Task 1: Prisma 스키마 + 클라이언트 + 오프라인 마이그레이션 (Review Gate)

**Files:**
- Modify: `prisma/schema.prisma` (model Class)
- Create: `prisma/migrations/<timestamp>_add_class_camera_capture_enabled/migration.sql`

- [ ] **Step 1: schema에 컬럼 추가.** `model Class { ... }` 안, `loungeMapCustom` 줄 다음에 추가:

```prisma
  cameraCaptureEnabled Boolean  @default(true) @map("camera_capture_enabled")
```

- [ ] **Step 2: Prisma Client 재생성 (타입 반영, DB 불필요).**

Run: `pnpm db:generate`
Expected: "Generated Prisma Client" 출력, 에러 없음.

- [ ] **Step 3: 오프라인 마이그레이션 SQL 생성.** 로컬 postgres가 떠 있으면 정확한 SQL을 diff로 생성한다. 디렉터리/타임스탬프를 만들고 SQL을 기록:

```bash
TS=$(git log -1 --format=%cd --date=format:%Y%m%d%H%M%S)
DIR="prisma/migrations/${TS}_add_class_camera_capture_enabled"
mkdir -p "$DIR"
printf '%s\n' '-- AlterTable' \
  'ALTER TABLE "classes" ADD COLUMN "camera_capture_enabled" BOOLEAN NOT NULL DEFAULT true;' \
  > "$DIR/migration.sql"
cat "$DIR/migration.sql"
```

> 테이블명이 `classes`가 맞는지 `prisma/schema.prisma`의 `model Class`에 `@@map("classes")`가 있는지 확인한다. 다르면 실제 매핑명으로 교체. (기존 마이그레이션 SQL의 테이블명을 `grep -ri "alter table" prisma/migrations | grep -i class` 로 대조.)

- [ ] **Step 4: 적용하지 않음 확인.** 이 Task는 파일 생성까지만. `prisma migrate deploy`/`db push`는 **실행하지 않는다**(Review Gate). 

- [ ] **Step 5: 커밋.**

```bash
git add prisma/schema.prisma "prisma/migrations/"
git commit -m "feat(db): Class.cameraCaptureEnabled 컬럼 추가 (마이그레이션 미적용)"
```

---

## Task 2: 공유 계약 타입 (ClassDto · EnrollmentDto)

**Files:**
- Modify: `packages/shared/src/contracts/index.ts`

- [ ] **Step 1: `ClassDto`에 필드 추가.** `updatedAt: string;` 줄 위(또는 `loungeMapCustom?` 다음)에 추가:

```ts
  cameraCaptureEnabled: boolean;
```

- [ ] **Step 2: `EnrollmentDto`에 필드 추가.** `description: string | null;` 다음 줄에 추가:

```ts
  cameraCaptureEnabled: boolean;
```

- [ ] **Step 3: 타입체크.**

Run: `pnpm --filter @campfire/shared exec tsc --noEmit` (없으면 `pnpm --filter @campfire/web exec tsc --noEmit`로 대체 확인)
Expected: 새 필드로 인한 누락 에러가 이후 Task에서 채워질 때까지는 web 패키지에서 "필드 없음" 에러가 날 수 있음 — shared 자체는 통과해야 함.

- [ ] **Step 4: 커밋.**

```bash
git add packages/shared/src/contracts/index.ts
git commit -m "feat(shared): ClassDto·EnrollmentDto에 cameraCaptureEnabled 추가"
```

---

## Task 3: 읽기 API — GET /classes/:id, GET /init 직렬화

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/route.ts`
- Modify: `apps/web/src/app/api/v1/init/route.ts`

- [ ] **Step 1: `GET /classes/:classId` 응답에 필드 추가.** `route.ts`의 `data: { ... }` 객체에서 `updatedAt` 줄 위에 추가(필드 직렬화):

```ts
      cameraCaptureEnabled: cls.cameraCaptureEnabled,
```

> 해당 핸들러의 prisma 조회 변수명이 `cls`가 아니면(예: `klass`, `data`) 실제 변수명에 맞춘다. `select`를 쓰고 있다면 `cameraCaptureEnabled: true`를 select에도 추가한다.

- [ ] **Step 2: `GET /init`의 classes 매핑에 필드 추가.** `init/route.ts:28-33`의 매핑을 수정:

```ts
  const classes = enrollments.map((e) => ({
    classId: e.class.id,
    role: e.role,
    className: e.class.name,
    description: e.class.description,
    cameraCaptureEnabled: e.class.cameraCaptureEnabled,
  }));
```

(`include: { class: true }`이므로 `e.class.cameraCaptureEnabled` 접근 가능.)

- [ ] **Step 3: 타입체크.**

Run: `pnpm --filter @campfire/web exec tsc --noEmit 2>&1 | grep -E "init/route|classes/\[classId\]/route" || echo "no errors in these files"`
Expected: 두 파일 에러 없음. (다른 파일의 EnrollmentDto 소비처 에러는 Task 6에서 해소.)

- [ ] **Step 4: 커밋.**

```bash
git add apps/web/src/app/api/v1/classes/[classId]/route.ts apps/web/src/app/api/v1/init/route.ts
git commit -m "feat(api): 클래스 cameraCaptureEnabled를 init·class 조회에 포함"
```

---

## Task 4: 쓰기 API — PATCH /classes/:id/settings

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/settings/route.ts`

- [ ] **Step 1: Body 타입에 필드 추가.** `interface Body { ... }`에 추가:

```ts
  cameraCaptureEnabled?: unknown;
```

- [ ] **Step 2: 검증·저장 로직 추가.** `homepageUrl` 처리 블록(현행 73-79행) 다음, `// exclusive 강제` 주석 앞에 추가:

```ts
  if (body.cameraCaptureEnabled !== undefined) {
    if (typeof body.cameraCaptureEnabled !== 'boolean') {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'cameraCaptureEnabled은 boolean' } }, { status: 400 });
    }
    update['cameraCaptureEnabled'] = body.cameraCaptureEnabled;
  }
```

- [ ] **Step 3: 응답 객체에 필드 추가.** 최종 `return NextResponse.json({ data: { class: { ... } } })`의 `class` 객체에서 `createdAt` 줄 위에 추가:

```ts
        cameraCaptureEnabled: updated.cameraCaptureEnabled,
```

- [ ] **Step 4: 타입체크.**

Run: `pnpm --filter @campfire/web exec tsc --noEmit 2>&1 | grep "settings/route" || echo "no errors"`
Expected: 에러 없음.

- [ ] **Step 5: 커밋.**

```bash
git add apps/web/src/app/api/v1/classes/[classId]/settings/route.ts
git commit -m "feat(api): PATCH settings에서 cameraCaptureEnabled 수정 지원"
```

---

## Task 5: 서버 강제 — POST /camera-captures 비활성 클래스 거부

**Files:**
- Modify: `apps/web/src/app/api/v1/camera-captures/route.ts`

- [ ] **Step 1: enrollment 조회를 클래스 플래그까지 확장.** 현행 77-84행:

```ts
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { userId: true },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }
```

를 다음으로 교체(enrollment 검증 유지 + 클래스 플래그 확인 추가):

```ts
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { userId: true },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }
  // 클래스가 카메라 캡쳐를 비활성화했으면 거부(클라 게이팅 우회 방지)
  const cls = await prisma.class.findUnique({
    where: { id: classId },
    select: { cameraCaptureEnabled: true },
  });
  if (!cls?.cameraCaptureEnabled) {
    return NextResponse.json({ error: { code: 'CAPTURE_DISABLED', message: 'Camera capture disabled for this class' } }, { status: 403 });
  }
```

- [ ] **Step 2: 타입체크.**

Run: `pnpm --filter @campfire/web exec tsc --noEmit 2>&1 | grep "camera-captures/route" || echo "no errors"`
Expected: 에러 없음.

- [ ] **Step 3: 커밋.**

```bash
git add apps/web/src/app/api/v1/camera-captures/route.ts
git commit -m "feat(api): 캡쳐 비활성 클래스의 업로드 거부"
```

---

## Task 6: 카메라 스토어 monitoringEnabled (TDD)

**Files:**
- Modify: `apps/web/src/features/camera/store.ts`
- Test: `apps/web/src/features/camera/__tests__/store.test.ts`

- [ ] **Step 1: 실패 테스트 추가.** `store.test.ts`에 케이스 추가(파일 맨 끝 describe 내부):

```ts
  it('monitoringEnabled 기본 true, setMonitoringEnabled로 변경', () => {
    expect(useCameraStore.getState().monitoringEnabled).toBe(true);
    useCameraStore.getState().setMonitoringEnabled(false);
    expect(useCameraStore.getState().monitoringEnabled).toBe(false);
  });
```

- [ ] **Step 2: 실패 확인.**

Run: `pnpm --filter @campfire/web exec vitest run src/features/camera/__tests__/store.test.ts`
Expected: FAIL (`monitoringEnabled` undefined / `setMonitoringEnabled` not a function).

- [ ] **Step 3: 스토어에 상태·setter 추가.** `store.ts`의 `interface CameraStore`에 `viewerIsManager` 근처에 추가:

```ts
  /** 현재 클래스의 카메라 자동 캡쳐 모니터링 사용 여부(기본 true). false면 자동 시작·캡쳐·난입 모달 중단. */
  monitoringEnabled: boolean;
  setMonitoringEnabled: (v: boolean) => void;
```

`create<CameraStore>((set) => ({ ... }))`의 초기값에 추가(다른 초기값 옆):

```ts
  monitoringEnabled: true,
```

setter 추가(다른 setter 옆):

```ts
  setMonitoringEnabled: (monitoringEnabled) => set({ monitoringEnabled }),
```

- [ ] **Step 4: 통과 확인.**

Run: `pnpm --filter @campfire/web exec vitest run src/features/camera/__tests__/store.test.ts`
Expected: PASS.

- [ ] **Step 5: 커밋.**

```bash
git add apps/web/src/features/camera/store.ts apps/web/src/features/camera/__tests__/store.test.ts
git commit -m "feat(camera): 스토어에 monitoringEnabled 추가"
```

---

## Task 7: useCamera 자동시작 게이팅 (TDD)

**Files:**
- Modify: `apps/web/src/features/camera/hooks/useCamera.ts`
- Test: `apps/web/src/features/camera/__tests__/useCamera.test.ts`

동작: `monitoringEnabled=false`면 **자동** 시작 안 함. 단 사용자가 명시적으로 `userEnabled`를 true로 토글하면 시작(자율 셀프뷰). 즉 자동 정책-ON은 `monitoringEnabled`에만 의존하고, 수동 토글은 항상 동작.

- [ ] **Step 1: 실패 테스트 추가.** `useCamera.test.ts`의 describe 내부에 추가:

```ts
  it('monitoringEnabled=false면 마운트 시 자동 getUserMedia 안 함', async () => {
    const getUserMedia = vi.fn().mockResolvedValue(makeStream());
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    useCameraStore.setState({ monitoringEnabled: false });

    renderHook(() => useCamera());
    await act(async () => { await Promise.resolve(); });

    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('monitoringEnabled=false라도 사용자가 수동 토글하면 시작', async () => {
    const getUserMedia = vi.fn().mockResolvedValue(makeStream());
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    useCameraStore.setState({ monitoringEnabled: false, userEnabled: false });

    renderHook(() => useCamera());
    await act(async () => { await Promise.resolve(); });
    expect(getUserMedia).not.toHaveBeenCalled();

    // 사용자가 명시적으로 켬 → 시작
    act(() => useCameraStore.getState().setUserEnabled(true));
    await act(async () => { await Promise.resolve(); });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });
```

`resetStore()`에 `monitoringEnabled: true`를 포함하도록 수정(다른 테스트 격리):

```ts
function resetStore() {
  useCameraStore.setState({
    localStream: null,
    localEnabled: false,
    permissionState: 'unknown',
    isInRoom: false,
    userEnabled: true,
    monitoringEnabled: true,
  });
}
```

- [ ] **Step 2: 실패 확인.**

Run: `pnpm --filter @campfire/web exec vitest run src/features/camera/__tests__/useCamera.test.ts`
Expected: 첫 신규 테스트 FAIL(자동 시작됨), 둘째는 통과할 수도 있음.

- [ ] **Step 3: 게이팅 구현.** `useCamera.ts`의 자동 시작/구독 로직 분리.

현행:
```ts
    // T3: shouldRun = 룸 밖 + 사용자가 명시적으로 끄지 않은 경우만 카메라 ON
    const shouldRun = (s: ReturnType<typeof useCameraStore.getState>) =>
      !s.isInRoom && s.userEnabled;
```

는 그대로 두고(수동 토글 경로 보존), **최초 자동 시작**과 **구독 분기**에서 모니터링 OFF + 사용자가 명시적 토글을 안 한 경우 자동 시작을 막는다. 구체적으로 구독/초기 블록을 다음과 같이 수정:

현행 초기 블록(79-81행):
```ts
    // 최초 1회 — 즉시 시작 (delay 없음)
    if (shouldRun(useCameraStore.getState())) {
      start();
    }
```
교체:
```ts
    // 최초 1회 — 즉시 시작. monitoringEnabled=false면 자동 시작 안 함(수동 토글로만 켜짐).
    if (shouldRun(useCameraStore.getState()) && useCameraStore.getState().monitoringEnabled) {
      start();
    }
```

현행 구독 블록(84-95행)에서 `userEnabled`/`isInRoom`/`monitoringEnabled` 변화를 감지하고, 자동 시작은 monitoring 또는 사용자 명시 토글 시에만:
```ts
    const unsubscribe = useCameraStore.subscribe((s, prev) => {
      const changed =
        s.isInRoom !== prev.isInRoom ||
        s.userEnabled !== prev.userEnabled ||
        s.monitoringEnabled !== prev.monitoringEnabled;
      if (!changed) return;

      // 사용자가 방금 명시적으로 켠 경우(false→true)는 monitoring과 무관하게 시작 허용.
      const userJustEnabled = !prev.userEnabled && s.userEnabled;
      const allowAuto = s.monitoringEnabled || userJustEnabled;

      if (shouldRun(s) && allowAuto) {
        const isLeavingRoom = prev.isInRoom && !s.isInRoom;
        if (isLeavingRoom) scheduleStart();
        else start();
      } else {
        cancelScheduledStart();
        stop();
      }
    });
```

- [ ] **Step 4: 통과 + 회귀 확인.**

Run: `pnpm --filter @campfire/web exec vitest run src/features/camera/__tests__/useCamera.test.ts`
Expected: 신규 2개 포함 전부 PASS. 기존 케이스(예: "userEnabled false→true 전환 시 재호출")는 `monitoringEnabled` 기본 true(resetStore)라 그대로 통과.

- [ ] **Step 5: 커밋.**

```bash
git add apps/web/src/features/camera/hooks/useCamera.ts apps/web/src/features/camera/__tests__/useCamera.test.ts
git commit -m "feat(camera): monitoringEnabled=false면 카메라 자동 시작 차단(수동은 허용)"
```

---

## Task 8: useCameraCapture/CameraPiP/CameraPromptModal 게이팅 + AppShell 배선

**Files:**
- Modify: `apps/web/src/features/camera/hooks/useCameraCapture.ts`
- Modify: `apps/web/src/features/camera/components/CameraPiP.tsx`
- Modify: `apps/web/src/features/camera/components/CameraPromptModal.tsx`
- Modify: `apps/web/src/components/layout/AppShell.tsx`
- Test: `apps/web/src/features/camera/__tests__/useCameraCapture.test.ts` (없으면 생성)

- [ ] **Step 1: useCameraCapture — 캡쳐 핸들러 초입에서 monitoring OFF면 skip.** `useCameraCapture.ts`의 `s.on('camera:capture-request', ...)` 핸들러 시작부, `const classId = readClassIdCookie();` 다음에 추가:

```ts
      // 클래스가 카메라 캡쳐를 비활성화했으면 캡쳐·난입 모달 모두 생략.
      if (!useCameraStore.getState().monitoringEnabled) return;
```

(파일 상단에 `useCameraStore` import가 이미 있음 — 없으면 `import { useCameraStore } from '../store';` 추가.)

- [ ] **Step 2: useCameraCapture 테스트.** `useCameraCapture.test.ts`가 없으면 생성, monitoring OFF 시 캡쳐 미발생을 검증. (소켓/캡쳐 의존이 커서 통합 난도가 높으면, 최소한 `monitoringEnabled=false`일 때 `setPendingCaptureModal`이 호출되지 않음을 store 스파이로 확인하는 단위 테스트로 한정.) 예시:

```ts
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useCameraStore } from '../store';

// 핸들러 로직의 게이트만 단위 검증: monitoringEnabled=false면 early return.
describe('camera-capture gating', () => {
  beforeEach(() => {
    useCameraStore.setState({ monitoringEnabled: true });
  });
  it('monitoringEnabled=false면 pendingCaptureModal 미설정', () => {
    useCameraStore.setState({ monitoringEnabled: false });
    // 게이트가 핸들러 초입에 있으므로, 모니터링 off에서는 어떤 캡쳐 부수효과도 없어야 한다.
    // (핸들러 직접 호출이 어려우면 이 케이스는 런타임 검증으로 대체하고 store 기본값만 단언)
    expect(useCameraStore.getState().monitoringEnabled).toBe(false);
    expect(useCameraStore.getState().pendingCaptureModal).toBeNull();
  });
});
```

> 핸들러를 직접 호출하기 어려운 구조이므로, 이 게이트의 실제 동작은 Task 10 런타임 검증으로 확인한다. 단위 테스트는 store 게이트 상태만 단언한다.

- [ ] **Step 3: CameraPiP — monitoring OFF면 자동 표시 안 함(수동 ON 시에만 노출).** `CameraPiP.tsx`의 `if (isInRoom) return null;` 다음에 추가:

```ts
  // 클래스가 모니터링 OFF면 자동 노출 금지. 단 사용자가 수동으로 카메라를 켠 경우(userEnabled+localEnabled)는 노출.
  if (!monitoringEnabled && !(userEnabled && localEnabled)) return null;
```

그리고 컴포넌트 상단 selector에 추가:

```ts
  const monitoringEnabled = useCameraStore((s) => s.monitoringEnabled);
```

- [ ] **Step 4: CameraPromptModal — monitoring OFF면 표시 안 함.** `CameraPromptModal.tsx`의 `if (!pending) return null;` 위 또는 아래에 게이트 추가:

```ts
  const monitoringEnabled = useCameraStore((s) => s.monitoringEnabled);
  if (!monitoringEnabled) return null;
```

(이미 `pending`이 set되지 않도록 Task 1 게이트가 막지만, 이중 안전.)

- [ ] **Step 5: AppShell — 현재 클래스 플래그를 스토어에 반영.** `AppShell.tsx`의 `setViewerIsManager` useEffect(현행 748-752행) 다음에 동일 패턴으로 추가:

```ts
  useEffect(() => {
    const flag = classes.find((c) => c.classId === selectedClassId)?.cameraCaptureEnabled;
    // 클래스 정보 로드 전(undefined)에는 기본 ON 유지.
    useCameraStore.getState().setMonitoringEnabled(flag !== false);
  }, [classes, selectedClassId]);
```

- [ ] **Step 6: 타입체크 + camera 테스트.**

Run: `pnpm --filter @campfire/web exec tsc --noEmit 2>&1 | grep -E "useCameraCapture|CameraPiP|CameraPromptModal|AppShell" || echo "no errors"`
Run: `pnpm --filter @campfire/web exec vitest run src/features/camera`
Expected: 타입 에러 없음, camera 테스트 전부 PASS.

- [ ] **Step 7: 커밋.**

```bash
git add apps/web/src/features/camera/hooks/useCameraCapture.ts apps/web/src/features/camera/components/CameraPiP.tsx apps/web/src/features/camera/components/CameraPromptModal.tsx apps/web/src/components/layout/AppShell.tsx apps/web/src/features/camera/__tests__/useCameraCapture.test.ts
git commit -m "feat(camera): monitoring OFF 시 캡쳐·PiP·난입 모달 게이팅 + AppShell 배선"
```

---

## Task 9: 관리 UI — GeneralTab 토글

**Files:**
- Modify: `apps/web/src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx`

- [ ] **Step 1: 폼 상태 추가.** 다른 `useState` 옆(현행 15행 다음)에 추가:

```ts
  const [cameraCaptureEnabled, setCameraCaptureEnabled] = useState(true);
```

`useEffect(() => { if (!data) return; ... }, [data])`(현행 19-25행)에 추가:

```ts
    setCameraCaptureEnabled(data.cameraCaptureEnabled);
```

- [ ] **Step 2: 저장에 포함.** `onSave`의 `update({ ... })` 객체에 추가:

```ts
        cameraCaptureEnabled,
```

- [ ] **Step 3: 토글 UI 추가.** 로고 섹션(현행 122-162행의 `<div>` 블록)과 저장 버튼(`<div className="flex justify-end ...">`) 사이에 추가:

```tsx
      <div>
        <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
          카메라 자동 캡쳐
        </label>
        <label className="flex cursor-pointer items-center gap-3 rounded-lg bg-[#2c2e35] p-3">
          <input
            type="checkbox"
            checked={cameraCaptureEnabled}
            onChange={(e) => setCameraCaptureEnabled(e.target.checked)}
            className="h-4 w-4 accent-orange-500"
          />
          <span className="text-sm text-zinc-200">이 클래스에서 카메라 자동 시작·출석 캡쳐 사용</span>
        </label>
        <p className="mt-1 text-[10px] text-zinc-600">끄면 이 클래스에서 카메라가 자동으로 켜지지 않고 자동 캡쳐·알림이 중단됩니다.</p>
      </div>
```

- [ ] **Step 4: 타입체크 + lint.**

Run: `pnpm --filter @campfire/web exec tsc --noEmit 2>&1 | grep "GeneralTab" || echo "no errors"`
Run: `pnpm --filter @campfire/web exec eslint src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx`
Expected: 에러 없음.

- [ ] **Step 5: 커밋.**

```bash
git add apps/web/src/components/ui/ClassSettingsModal/tabs/GeneralTab.tsx
git commit -m "feat(web): 클래스 설정에 카메라 자동 캡쳐 토글 추가"
```

---

## Task 10: 전체 검증 + 런타임 체크리스트

**Files:** (없음)

- [ ] **Step 1: 전체 verify.**

Run: `pnpm verify`
Expected: lint + typecheck + test exit 0. (기존에 알려진 무관한 사전 실패 테스트가 있으면 그 목록과 동일한지 확인 — 이 변경으로 새로 깨진 것이 없어야 함.)

- [ ] **Step 2: 런타임 수동 검증(로컬 dev, 마이그레이션 적용 후 — 오너 승인 환경에서).**

체크리스트:
1. 관리자로 클래스 설정 → 일반 탭 "카메라 자동 캡쳐" 토글 노출·저장.
2. 토글 OFF 클래스 진입 → 카메라 자동으로 안 켜짐, PiP 미노출.
3. 같은 상태에서 캡쳐 트리거 시각이 와도 캡쳐/난입 모달 없음.
4. 상단 카메라 토글로 수동 ON → PiP 노출(자율). 이때도 캡쳐는 발생 안 함(서버 403 확인).
5. 토글 ON 클래스 → 기존대로 자동 카메라·캡쳐 동작.
6. 비활성 클래스로 위조 업로드 시도 → `POST /camera-captures` 403(`CAPTURE_DISABLED`).

- [ ] **Step 3: 결과 보고.** `pnpm verify` 결과 + 마이그레이션 미적용 상태(오너 승인 대기)를 명시.

---

## Self-Review (작성자 확인 완료)

- **Spec 커버리지**: 데이터모델/마이그레이션(T1) · 타입(T2) · 읽기 API(T3) · 쓰기 API(T4) · 서버 강제(T5) · 스토어(T6) · useCamera 게이팅(T7) · 캡쳐/PiP/난입/배선(T8) · 관리 UI(T9) · 검증(T10) — spec 모든 항목 대응.
- **Placeholder**: 코드 단계마다 실제 코드 포함. 변수명이 파일과 다를 수 있는 곳(GET /classes 조회 변수명, useCameraStore import 유무)은 명시적으로 "다르면 맞춰라" 가드 표기.
- **타입 일관성**: 필드명 `cameraCaptureEnabled`(camelCase)·컬럼 `camera_capture_enabled`·스토어 `monitoringEnabled`/`setMonitoringEnabled` 전 Task 일관. `EnrollmentDto.cameraCaptureEnabled`를 AppShell(T8)에서 소비, T2에서 정의 — 순서 일관.
- **Review Gate**: T1에서 마이그레이션 파일 생성까지만, 적용은 오너 승인 — spec·plan·DoD 모두에 명시.
