# 매니저용 클래스 녹화 보기 (읽기 전용) 설계 스펙

> 작성일: 2026-05-28
> 상태: 승인됨 (오너 확인 후 plan 단계로)

## 목표

현재 **어드민 앱(`apps/admin`, ADMIN 전용)**에만 있는 녹화 관리 기능을, 캠프파이어 웹(`apps/web`)에서 **클래스 매니저**도 **자기 클래스 녹화만** 볼 수 있게 한다. 진입은 기존 **캡쳐 모니터링** 화면에 탭으로 붙인다. 매니저 기능은 **읽기 전용**(목록·재생·다운로드)이며 삭제·긴급중지는 어드민 전용으로 유지한다.

## 비목표 (Out of Scope)

- 어드민 녹화 관리 페이지(`apps/admin/src/app/recordings/**`)·어드민 API(`/admin/api/v1/admin/recordings/**`) 변경 — 그대로 둔다.
- 매니저의 녹화 **삭제**·**일괄삭제**·**긴급중지(abort)** — 어드민 전용 유지 (데이터 정합성 + LiveKit `stopEgress`는 Review Gate/livekit 영역).
- 녹화 파이프라인(egress 시작/webhook/저장) 변경 — 변경 없음.
- DB 스키마 변경 — 없음 (`Recording` 모델 그대로 사용).

## 배경: 기존 구조 (탐색 결과)

### 녹화 (어드민)
- `Recording` 모델 (`prisma/schema.prisma:250–278`): `classId` FK + `@@index([classId, startedAt(sort: Desc)])` 보유 → **클래스 단위 조회가 이미 인덱스로 최적화됨**. 주요 필드: `startedAt`, `endedAt`, `durationMs`, `status`(STARTING/ACTIVE/ENDING/COMPLETED/FAILED/ABORTED), `fileKey`, `fileSize`, `errorReason`.
- 어드민 API: `GET/DELETE /admin/api/v1/admin/recordings`, `bulk`, `[id]/download`(presigned 15분), `[id]/abort`. 전부 `session.user.role === 'ADMIN'` 게이트.
- 저장/재생: LiveKit Egress → OCI Object Storage(`recordings/{classId}/{room}-{time}.mp4`). 다운로드는 `getSignedUrl(GetObjectCommand, expiresIn: 900)`. OCI S3 client: `apps/admin/src/lib/oci-s3.ts`.
- 표시 헬퍼: `apps/admin/src/app/recordings/_lib.ts` (상태 배지·시간·용량 포맷).

### 캡쳐 모니터링 (웹) — 붙일 자리
- 진입점: `apps/web/src/components/layout/ProfileFooter.tsx:142–151` — `Monitor` 아이콘 → `/c/{classId}/captures` **새 탭**. 노출 조건 `canEditClassSettings(role, isAdmin)` (ADMIN 또는 클래스 MANAGER).
- 라우트 서버 게이트: `apps/web/src/app/(app)/c/[classId]/captures/page.tsx` — `canViewCaptures(user, classId)` 통과 못하면 `/c/{classId}/chat` 리다이렉트. UI는 `return null`(게이트 전용).
- 실제 렌더: `apps/web/src/components/layout/AppShell.tsx` — `capturesActive`(경로 `/captures`) 시 `CaptureMonitor` 마운트.
- 권한 헬퍼: `apps/web/src/lib/capture-access.ts` `canViewCaptures()` = ADMIN 전역 또는 enrollment role이 `isManagementRole`(MANAGER 단독, `packages/shared/src/role-presentation.ts`).
- 웹은 캡쳐 이미지 서빙으로 **이미 OCI 접근 보유** (`apps/web/src/app/api/v1/camera-captures/[id]/image/route.ts`).

## 설계

### 1. 진입점 & 화면 구조
- 진입점 **변경 없음**: 프로필 풋터 `Monitor` 아이콘 → `/c/{classId}/captures` 새 탭. 아이콘 라벨/문구만 "클래스 모니터링"으로 일반화(캡쳐+녹화 포괄).
- AppShell의 `capturesActive` 렌더를 **탭 래퍼**로 감싼다:
  - 신규 `ClassMonitoringView` (또는 AppShell 내 탭 상태) — 상단 탭 `[ 캡쳐 모니터링 ] [ 녹화 ]`.
  - 탭 1: 기존 `CaptureMonitor` **그대로** (변경 없음).
  - 탭 2: 신규 `RecordingsView`.
- 탭 상태는 URL 쿼리 `?tab=recordings`에 반영(새로고침·딥링크 유지). 기본값(쿼리 없음)=캡쳐 → **기존 동작 보존**.

### 2. 녹화 탭 UI — `RecordingsView`
- `apps/web/src/features/recordings/components/RecordingsView.tsx` (신규 피처 디렉토리).
- 자기 클래스 녹화 목록(최신순). 단일 클래스이므로 "강의명" 컬럼 생략. 컬럼:
  - **시작 시각**(`startedAt`) · **상태** 배지 · **재생시간**(`durationMs`) · **크기**(`fileSize`) · 액션 `[재생] [다운로드]`
- **상태 표시**: 진행중(STARTING/ACTIVE/ENDING)·실패(FAILED)·중단(ABORTED)도 목록에 **상태 배지로 표시**(매니저가 "녹화 중/실패" 인지). 재생·다운로드 액션은 `status === 'COMPLETED' && fileKey` 인 항목에만 노출.
- 재생: presigned URL을 받아 인라인 `<video controls>` 모달. 다운로드: 같은 presigned URL로 받기.
- **삭제·긴급중지 버튼 없음**.
- 데이터 fetch 훅: `apps/web/src/features/recordings/hooks/useRecordings.ts` (classId 주입, `GET .../recordings`).

### 3. 백엔드 — 웹 신규 API (클래스 스코프)
어드민 API는 미변경. 웹에 신규 라우트 2개:

- `GET /api/v1/classes/[classId]/recordings`
  - `apps/web/src/app/api/v1/classes/[classId]/recordings/route.ts`
  - 게이트: `canViewRecordings(session.user, classId)` (아래 §4).
  - `prisma.recording.findMany({ where: { classId }, orderBy: { startedAt: 'desc' } })` — 인덱스 활용. 응답은 표시에 필요한 필드만(`id, startedAt, endedAt, durationMs, status, fileSize, errorReason, fileKey 존재여부(boolean)`). **`fileKey` 원문은 응답에 넣지 않음**(스토리지 경로 노출 방지) — 재생 가능 여부는 `playable: boolean`로 내려준다.
- `GET /api/v1/classes/[classId]/recordings/[id]/download`
  - `apps/web/src/app/api/v1/classes/[classId]/recordings/[id]/download/route.ts`
  - 게이트: `canViewRecordings`. 그리고 **`recording.classId === params.classId` 일치 검증**(타 클래스 id 끼워넣기 차단) + `status === 'COMPLETED' && fileKey` 확인.
  - presigned URL(15분) 발급 후 `{ data: { url, expiresIn: 900 } }` 반환. 재생·다운로드 공용.

### 4. 권한 게이트
- 캡쳐와 **동일한 역할셋**(MANAGER + ADMIN)을 쓴다. 의미가 같지만 이름 혼동을 피하기 위해 별도 헬퍼를 둔다:
  - `apps/web/src/lib/recording-access.ts` `canViewRecordings(user, classId)` — 구현은 `canViewCaptures`와 동일(ADMIN 전역 OR enrollment `isManagementRole`). (동일 로직을 `capture-access.ts`에서 공유 함수로 추출해도 무방하나, 본 작업 범위에서는 얇게 신규 추가.)

### 5. OCI presign 헬퍼
- 녹화는 대용량 MP4 → 웹 프록시 스트리밍 대신 **presigned URL**(어드민과 동일, 15분).
- `apps/web/src/lib/recording-download.ts` (또는 기존 OCI 헬퍼 옆) — 어드민 `oci-s3.ts`의 presign 로직과 동일 패턴으로 웹에 추가(작은 S3Client 싱글톤 + `getSignedUrl`). 환경변수 `OCI_STORAGE_*`는 웹에 이미 존재(캡쳐 이미지 서빙).
- **대안(후속)**: `oci-s3` presign 헬퍼를 `packages/shared`로 올려 admin·web 공용화(중복 제거). admin도 건드리게 되어 본 작업 범위 밖 → web-local로 두고 후속 정리로 남긴다. (승인됨)

### 6. 표시 헬퍼 재사용
- 상태 배지/시간·용량 포맷은 어드민 `recordings/_lib.ts`에 있으나 별도 앱이라 직접 import 불가.
- `apps/web/src/features/recordings/_lib.ts`에 동일 포맷터(상태→라벨/색, ms→"h:mm:ss", bytes→"MB" 등)를 둔다. **순수 함수 → 단위테스트 동행(TDD)**.

## 데이터 흐름

```
프로필풋터 Monitor 아이콘
  → /c/{classId}/captures?tab=recordings  (새 탭)
  → page.tsx 서버게이트 canViewCaptures (기존; 캡쳐/녹화 공통 진입 보호)
  → AppShell capturesActive → ClassMonitoringView (탭)
       └ 녹화 탭 → RecordingsView
            → GET /api/v1/classes/{classId}/recordings  [canViewRecordings]
                 → prisma.recording.findMany({ where:{classId} })
            → 재생/다운로드 클릭
                 → GET .../recordings/{id}/download  [canViewRecordings + classId 일치 + COMPLETED]
                      → OCI presigned URL (15분)
                      → <video> 모달 / 파일 받기
```

## 에러 처리
- 권한 없음(매니저/어드민 아님): 목록 API 403, 페이지 서버게이트가 이미 리다이렉트.
- download API: 권한 OK이나 `classId` 불일치 → 404(존재 은닉), 미완료/`fileKey` 없음 → 409(재생 불가).
- 목록 fetch 실패: RecordingsView에 에러 배너 + 재시도.
- presigned 발급 실패(OCI): download API 502 + 토스트.

## 테스트
- **API 라우트** (`route.test.ts`):
  - 목록: 매니저 통과 / 일반 학생 403 / ADMIN 통과 / 다른 클래스 매니저 403.
  - download: classId 일치 검증(타 클래스 id → 404), 미완료 녹화 → 409, 정상 → presigned URL 형태.
- **포맷터** (`_lib.test.ts`): 상태→라벨, durationMs→문자열(0/없음/시단위), bytes→사람읽기.
- **컴포넌트**: typecheck/lint. 런타임은 배포 후 운영(cls-backend-5 매니저 계정)에서 확인.

## 변경 범위 / Review Gate
- 신규: 웹 API 2 라우트, `RecordingsView`+훅+`_lib`, `ClassMonitoringView`(탭 래퍼), `recording-access.ts`, presign 헬퍼.
- 수정(최소): `AppShell.tsx`(탭 래퍼 렌더), `ProfileFooter.tsx`(아이콘 라벨 일반화, 선택), captures `page.tsx`는 게이트 그대로(캡쳐/녹화 공통 진입).
- **Review Gate 아님**: livekit 토큰/webhook·auth 코어·prisma migration 미변경. 읽기 전용이라 파괴적 작업 없음. (CONSTITUTION 1.2 Tier 2 이하)

## 파일 구조 요약
- **Create**
  - `apps/web/src/app/api/v1/classes/[classId]/recordings/route.ts`
  - `apps/web/src/app/api/v1/classes/[classId]/recordings/[id]/download/route.ts`
  - `apps/web/src/features/recordings/components/RecordingsView.tsx`
  - `apps/web/src/features/recordings/components/ClassMonitoringView.tsx` (탭 래퍼)
  - `apps/web/src/features/recordings/hooks/useRecordings.ts`
  - `apps/web/src/features/recordings/_lib.ts` (+ `_lib.test.ts`)
  - `apps/web/src/lib/recording-access.ts`
  - `apps/web/src/lib/recording-download.ts` (OCI presign)
- **Modify**
  - `apps/web/src/components/layout/AppShell.tsx` (capturesActive 렌더 → ClassMonitoringView)
  - `apps/web/src/components/layout/ProfileFooter.tsx` (라벨 일반화, 선택)
