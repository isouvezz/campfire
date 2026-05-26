# 카메라 캡쳐 — 스킵 로깅 & 매니저 모니터링 설계

> 작성일: 2026-05-26
> 관련: 기존 자동 캡쳐 기능(`docs/superpowers/specs/2026-05-20-camera-captures.md`), `Capture` 모델, `useCameraCapture`, `camera-capture-trigger`

## 1. 배경 & 목적

매 10분(KST 08:00–19:50) 서버 트리거로 카메라 캡쳐를 OCI에 업로드하는 기능이 이미 있다(`Capture` 모델 + `useCameraCapture` + `camera-capture-trigger`). 현재 문제:

- **캡쳐가 안 된 사용자에 대한 기록이 없다** — 클라이언트가 조용히 skip(`useCameraCapture.ts`의 early `return`).
- **매니저가 캡쳐 결과를 볼 화면이 없다** — OCI 이미지는 업로드만 되고 조회 경로가 없음.

목적: ① 스킵된 사용자와 사유를 기록하고, ② 매니저급(`MANAGEMENT_ROLES`) 이상이 캡쳐 이미지·캡쳐/스킵 히스토리를 캠프파이어 안에서 확인한다.

## 2. 범위

### 포함
- 스킵 로깅(클라이언트 자가보고) — 온라인 + 카메라 문제만
- 클래스 단위 매니저 모니터링 페이지(`/c/[classId]/captures`) — 시간대 뷰 + 학생 뷰
- 시스템 어드민 전 클래스 횡단 조회(`apps/admin`)
- 썸네일 오버레이(번호·이름·ID·상태·캡쳐시각)
- 제외 사용자 필터, 잡 단위 일괄 다운로드
- 이미지 서버 프록시 서빙(버킷 비공개 유지)

### 제외 (별도 처리)
- **얼굴인식 박스 + 신뢰도%** → 별도 spec. v1/v2 롤백 사유(`memory: project_camera_detection_rolled_back`) 파악 후 추론 위치·부하 설계. 본 spec은 데이터 모델에 nullable 자리만 예약.
- **미접속('무응답') 영구 기록** → 저장 안 함. 화면에서 `enrolled − 기록보유` 로 참고 숫자만 계산.
- 이미지 보관(retention) 정책, 열람 감사 로그 → 추후.

## 3. 데이터 모델 (⚠️ Prisma migration = Review Gate)

기존 `Capture`(성공 기록) 재사용 + 신규 `CaptureSkip` 추가.

```prisma
enum CaptureSkipReason {
  CAMERA_OFF      // captureStream 없음 또는 userEnabled=false (채팅/룸 카메라 OFF)
  CAPTURE_FAILED  // canvas/toBlob 실패·타임아웃
  UPLOAD_FAILED   // POST 네트워크 실패 또는 서버 5xx
}

model CaptureSkip {
  id         String            @id @default(uuid())
  userId     String            @map("user_id")
  classId    String            @map("class_id")
  jobId      String            @map("job_id")       // cap-YYYYMMDDHHMM
  capturedAt DateTime          @map("captured_at")  // 잡 트리거 시각
  reason     CaptureSkipReason
  createdAt  DateTime          @default(now()) @map("created_at")
  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)
  class Class @relation(fields: [classId], references: [id], onDelete: Cascade)
  @@unique([userId, jobId])                          // 멀티탭 dedupe
  @@index([classId, capturedAt(sort: Desc)])
  @@map("capture_skips")
}
```

`Capture`에 **얼굴인식용 nullable 자리 예약**(이번엔 아무도 write 안 함):
```prisma
  faceConfidence Float?  @map("face_confidence")  // 별도 spec에서 채움
  faceBox        Json?   @map("face_box")
```

## 4. 스킵 로깅 메커니즘 (클라이언트 자가보고)

`useCameraCapture`의 `camera:capture-request` 핸들러를 재구성:

1. `classId` 쿠키 먼저 읽기 → **없으면 `return`(보고 안 함)** — 클래스 미진입은 모니터링 대상 아님.
2. `captureStream` 없음 또는 `!userEnabled` → `reportSkip(jobId, classId, 'CAMERA_OFF')`.
3. `captureStreamToBlob` 실패/`null` → `reportSkip(..., 'CAPTURE_FAILED')`.
4. 업로드: `fetch` throw **또는 `!res.ok`** → `reportSkip(..., 'UPLOAD_FAILED')`. (현재 미검사인 `res.ok`도 추가.)

`reportSkip` = `POST /api/v1/camera-captures/skip {jobId, classId, reason}` (실패해도 조용히 무시 — 캡쳐 본 흐름 방해 금지).

## 5. API

모든 조회/이미지 게이트: 요청자가 해당 클래스의 `isManagementRole(enrollment.role)` **또는** `session.user.role === 'ADMIN'`.

- `POST /api/v1/camera-captures/skip` — auth + enrollment + `SAFE_SEGMENT` jobId/classId + reason enum 검증 + dedupe(userId,jobId). 이미 `Capture` 존재하면 skip 생성 안 함.
- `GET /api/v1/classes/[classId]/captures?date=YYYY-MM-DD&view=slot|user&userId=` — 매니저 게이트. 해당 날짜 `Capture`+`CaptureSkip`을 잡(시간대)별/유저별로 묶어 반환 + 클래스 enrolled roster(무응답 계산용).
- `GET /api/v1/camera-captures/[id]/image` — **프록시**. capture row → 게이트 확인 → OCI `GetObjectCommand`로 받아 스트리밍(`image/jpeg`). 버킷은 계속 비공개.
- `GET /api/v1/classes/[classId]/captures/download?date=&jobId=` — 잡 단위 이미지 zip 스트리밍(일괄 다운로드). 매니저 게이트.
- `GET /api/v1/admin/captures?classId=&date=&view=` — ADMIN 게이트. 동일 형태. 이미지·다운로드는 위 엔드포인트 재사용(게이트가 ADMIN 허용).

## 6. UI

### 클래스 매니저 페이지 — `apps/web/src/app/(app)/c/[classId]/captures/page.tsx`
- 사이드바에 "캡쳐 모니터링" 진입(매니저 역할에게만 노출). 비매니저 접근 시 chat으로 redirect.
- 상단 바: 날짜 선택 · 시간(잡) 선택 · **제외 사용자 필터** input · **파일로 다운로드** 버튼.
- 탭: **시간대** / **학생**.
  - 시간대 뷰: 잡별 카드(요약 `캡쳐 N / 스킵 N / 무응답 N`) + 멤버 그리드.
  - 학생 뷰: 학생 선택 → 하루/기간 캡쳐·스킵 가로 타임라인.
- 썸네일 **오버레이**: 좌상단 `번호·이름·(ID)`, 우상단 상태 `✓/✗`, 좌하단 캡쳐 시각. 클릭 → 원본 모달.
- 스킵 타일: 사유 라벨(📷 카메라 꺼짐 / ⚠ 캡쳐 실패·업로드 실패).
- 무응답: 그리드에서 점선 타일/참고 숫자만(레코드 없음).

### 어드민 횡단 — `apps/admin/src/app/captures/page.tsx`
- `AdminSidebar`에 진입(ADMIN). 상단 **클래스 선택 드롭다운** + 동일 그리드.

## 7. 접근 제어 / 프라이버시
- 얼굴 이미지는 민감정보 → 버킷 비공개 유지, 매 이미지 요청마다 프록시 엔드포인트에서 권한 검사.
- 클래스 페이지/API: 해당 클래스 management role 또는 ADMIN. 어드민 페이지/API: ADMIN.
- 열람 감사 로그는 이번 범위 제외(추후 검토 가능).

## 8. 테스트
- 서버: skip 엔드포인트(auth·enrollment·dedupe·reason 검증), captures 목록(게이트·그룹핑), image 프록시(게이트), download(게이트) 단위 테스트.
- 클라이언트: `useCameraCapture` 스킵 보고 분기(CAMERA_OFF/CAPTURE_FAILED/UPLOAD_FAILED, classId 없음 시 미보고).
- 컴포넌트: 썸네일 오버레이 렌더, 탭 전환, 제외 필터.

## 9. Review Gate / 주의
- ⚠️ Prisma migration(`CaptureSkip` 테이블 + `CaptureSkipReason` enum + `Capture` nullable 2컬럼) — owner 승인 필요(CONSTITUTION).
- 기존 `Capture` POST·trigger·`RoomCameraSync` 흐름은 변경 없음(스킵 보고만 `useCameraCapture`에 추가).
