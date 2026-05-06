# 화상 강의 자동 녹화 + S3 저장 — Design

- **작성일**: 2026-05-06
- **작성자**: Claude (재헌 위임 자율 작업)
- **상태**: Approved (사용자 결정 완료)
- **Tier**: 1 (schema 변경 + 운영 데이터 cutoff 포함, Review Gate 영역)
- **Related**: ADR-005 LiveKit Multi-Node, ADR-007(신규) Egress Scaling, system-settings PR #92/95

## 1. 문제

현재 화상 강의 녹화는 강사가 `/channels/{classId}/video` 화면의 녹화 버튼을 눌러 수동 시작/정지하는 구조 (`POST/DELETE /api/v1/recording`). 결과:

- 강사 망각 시 녹화 누락 → 학생 다시보기 불가
- 강의 중 우발적 정지 가능
- 메타데이터가 `AuditLog.details` JSON에만 남아 정렬·필터·실패 추적이 어려움
- admin `/recordings` 페이지가 OCI S3 ListObjects 기반 — 강의/강사 join, 진행 중·실패 상태 표시 불가

목표: **화상 탭 강의는 자동 녹화 + S3 저장. 강사 개입 불필요. 응급 정지는 admin만.**

STT 전사는 본 spec에서 제외 (사용자가 별도 외부 시스템에서 처리).

## 2. 정책 (사용자 결정)

| 항목 | 결정 |
|---|---|
| 자동 녹화 범위 | **화상 탭(=`class-${classId}` LiveKit 룸)만**. VOICE 채널·DM·1:1 통화는 미녹화 |
| 강사 수동 시작/정지 | **불허** — UI 버튼 제거, `POST /api/v1/recording` 엔드포인트 제거, `DELETE`는 admin 전용으로 격하 |
| 응급 정지 | **admin /recordings 페이지에 응급 정지 버튼**. 사용 시 audit log 기록 |
| 동시 강의 | **10~20개 상정** — 현재 단일 호스트로는 불가. 인프라 분리 필요 (ADR-007 별건) |
| 기존 녹화 데이터 | **컷오프 — 운영 S3의 기존 객체 일괄 삭제, AuditLog의 RECORDING_START/STOP 흔적은 유지(감사용)**. 새 강의부터 신규 `Recording` DB 테이블에만 기록 |
| `recording.enabled = false` | kill switch — auto-egress 옵션 자체를 `createRoom`에 안 붙임. 기존 녹화는 admin 응급 정지로 처리 |

## 3. 아키텍처 변경

### 3-1. 자동 트리거 — Token 라우트에서 `createRoom` idempotent 호출

`/api/livekit/token` 라우트(현재 `class-${classId}` room name 생성):

```ts
// 의사 코드
const roomName = `class-${classId}`;
if (await isRecordingEnabled()) {
  const roomService = new RoomServiceClient(livekitHost, apiKey, apiSecret);
  try {
    await roomService.createRoom({
      name: roomName,
      egress: {
        room: {            // RoomEgress.Room — 첫 publisher join 시 자동 시작
          layout: 'grid',
          fileOutputs: [{
            fileType: EncodedFileType.MP4,
            filepath: `recordings/${classId}/{room_name}-{time}.mp4`,
            output: { case: 's3', value: createS3Upload() },
          }],
        },
      },
    });
  } catch (e) {
    if (!isAlreadyExistsError(e)) throw e; // 중복 호출 무시
  }
}
return token;  // 기존 흐름 그대로
```

- 첫 token 요청 시 룸 생성 + auto-egress 옵션 설정
- 같은 룸에 추가 token 요청은 `AlreadyExists` 무시
- LiveKit이 첫 publisher 발화 시점에 egress 자동 시작 → 빈 강의실에 녹화 안 됨
- 마지막 참가자 leave 후 자동 종료

### 3-2. Recording 모델

```prisma
model Recording {
  id           String          @id @default(uuid())
  egressId     String          @unique
  classId      String
  channelId    String?         // 화상 룸은 채널 단위가 아니라 클래스 단위라 nullable
  roomName     String          // 'class-{classId}'
  startedAt    DateTime
  endedAt      DateTime?
  durationMs   Int?
  fileKey      String?         // S3 key. 진행 중에는 null
  fileSize     BigInt?
  status       RecordingStatus @default(STARTING)
  errorReason  String?
  triggeredBy  RecordingTrigger @default(AUTO)
  createdAt    DateTime        @default(now())
  updatedAt    DateTime        @updatedAt

  class        Class           @relation(fields: [classId], references: [id], onDelete: Cascade)

  @@index([classId, startedAt(sort: Desc)])
  @@index([status])
  @@map("recordings")
}

enum RecordingStatus { STARTING ACTIVE ENDING COMPLETED FAILED ABORTED }
enum RecordingTrigger { AUTO ADMIN_EMERGENCY }  // ADMIN_EMERGENCY = admin 응급 정지로 끝낸 케이스
```

### 3-3. Webhook 핸들러 보강

`/api/v1/livekit/webhook` 현재 egress_started/_updated/_ended를 AuditLog로만 적재. 본 spec에서 추가:

| LiveKit 이벤트 | 처리 |
|---|---|
| `egress_started` | `Recording.upsert({ where: { egressId }, create: { …, status: STARTING }, update: {} })` |
| `egress_updated` (status=ACTIVE) | `Recording.update({ status: ACTIVE })` |
| `egress_updated` (status=ENDING) | `Recording.update({ status: ENDING })` |
| `egress_ended` | `Recording.update({ endedAt, durationMs, fileKey, fileSize, status: status==='COMPLETE'?COMPLETED:FAILED, errorReason })` |
| `egress_ended` after admin stop | `status = ABORTED` (DELETE 라우트가 미리 marker 남겨놓음) |

Idempotent — 같은 egressId 재수신 시 `update {}` 또는 status 전이 시점만 처리.

### 3-4. UI 변경

- `apps/web/src/features/video/components/VideoRoom.tsx` — 녹화 시작/정지 버튼 + `toggleRecording` 로직 제거
- `apps/web/src/app/api/v1/recording/route.ts` — `POST` 핸들러 제거. `DELETE`는 유지하되 `session.user.role !== 'ADMIN'` reject (강사도 거절)
- `apps/admin/src/app/recordings/page.tsx` — S3 ListObjects → DB query 기반으로 전환. 진행 중 녹화에 **응급 정지 버튼** 추가 (status=ACTIVE 행에만 표시, 클릭 시 `DELETE /api/v1/recording`으로 호출 → audit `action: 'RECORDING_EMERGENCY_STOP'`)
- 다운로드 URL은 OCI presigned URL helper 신규 작성

### 3-5. 운영 컷오프

배포 시점에 1회 실행:
- OCI bucket의 `recordings/` prefix 하위 객체 일괄 삭제 스크립트
- AuditLog는 보존 (감사용 기록 의의)
- 기존 admin /recordings 페이지가 deploy 직후 빈 페이지로 표시 — 정상 (DB도 비어 있음)

## 4. 회귀 위험 분석

| 케이스 | 변경 전 | 변경 후 | 영향 |
|---|---|---|---|
| 강사가 녹화 버튼 누르려는 시도 | POST 401/403 | UI 버튼 자체 없음 | 사용자 안내 필요 (release note) |
| 음성 채널 입장 | 녹화 안 됨 (그대로) | 녹화 안 됨 (token route는 voice channel용 createRoom 호출 안 함) | 영향 없음 |
| `recording.enabled` toggle false | 강사가 시작 시 RECORDING_DISABLED 에러 | 새 룸의 createRoom에 egress 미설정 → 자동 녹화 안 시작. 진행 중 녹화는 admin 응급 정지 필요 | kill switch 그대로 동작 |
| LiveKit egress capacity 초과 | 한 건 실패해도 다른 강의 영향 적음 | **같은 호스트면 SFU도 같이 영향** — capacity 초과 시 룸 자체 끊길 수 있음 | **ADR-007 인프라 분리 우선 진행 권장** |
| 기존 강사 권한 운영자 | RECORDING_START audit | 본인은 인지 못하다가 admin 응급 정지 시점에 알 수 있음 | release note + admin 페이지에 status 노출 |

## 5. Edge Case

- **빈 강의실 입장** — auto-egress trigger는 first publisher 시점이라 token만 발급된 상태에선 녹화 시작 안 됨. OK
- **2명이 동시 token 요청** — `createRoom` 첫 호출만 성공, 두 번째는 `AlreadyExists` 무시. 둘 다 token 받음. OK
- **LiveKit egress 워커가 재시작 중** — 현재 컨테이너 1대라 큐가 사라지지 않지만 재시작 중 시작된 강의는 녹화 누락 가능. 운영 모니터링 alert 필요 (ADR-007에서 다룸)
- **참가자 0명으로 다시 떨어짐** — LiveKit이 30초 후 자동 정리 (default `empty_timeout`). egress도 자동 종료 → `egress_ended` webhook → DB row update
- **webhook 누락** — 진행 중 status가 STARTING/ACTIVE/ENDING으로 영원히 남음. 후속 reconciliation cron(ADR-007 phase 1)으로 LiveKit `listEgress` API와 비교해 stale row를 FAILED 처리
- **admin 응급 정지 중 강사가 재입장** — egress 이미 stop됐으니 재입장은 새 토큰이 필요. createRoom은 같은 룸에 새 egress 옵션을 못 넣음(이미 ENDING). → 새 강의는 새 롬 이름이 필요할 수 있음. **별도 정책 결정**: 응급 정지 후 그 강의는 끝, 다음 강의는 새 룸. 본 spec에서는 그대로 진행.

## 6. 검증 계획

### 로컬 (web 3000 + admin 3002 + livekit + egress 컨테이너)

- 강사 token 요청 → DB Recording row가 status=STARTING으로 생성되는지 (webhook 통해)
- 강사 + 학생 1명 join → publisher track 발행 시 egress_started 받고 status=ACTIVE 전이
- 둘 다 leave → egress_ended → status=COMPLETED + fileKey/duration
- VOICE 채널 token 요청 → Recording row 안 생기는지
- recording.enabled=false 후 token 요청 → createRoom 시 egress 옵션 없음, 강의는 진행되지만 녹화 안 됨
- admin /recordings에 ACTIVE row 응급 정지 → status=ABORTED + audit RECORDING_EMERGENCY_STOP
- 강사가 DELETE /api/v1/recording 직접 호출 → 403 Admin only

### 운영

- cutoff 스크립트 실행 → S3 객체 0건 확인
- deploy → admin /recordings 빈 페이지 확인
- 첫 강의 시작(테스트 클래스) → DB row + S3 새 객체 정상
- recording.enabled toggle 검증
- 동시 2~3 강의에서 egress 컨테이너 CPU/메모리 모니터링 (Grafana). 한계 도달 신호 시 ADR-007 Phase 1로 즉시 진행

## 7. PR 분할

| PR | 내용 | Tier |
|---|---|---|
| **α** | Recording 모델 + migration + webhook 핸들러 보강 + admin /recordings DB 전환 + cutoff 스크립트 | 1 |
| **β** | token 라우트 auto-egress + VideoRoom 버튼 제거 + POST 라우트 제거 + DELETE admin 전용 + admin 응급 정지 UI | 1 |
| **γ (선택)** | `recording.autoDelete` cron wire-up | 2 |

α → β 순서. γ는 별 세션.

## 8. 미해결 / 별도 spec

- **ADR-007 Egress Scaling** — 본 spec과 분리. 코드만 적용해도 단일 호스트 capacity 한계로 동시 3+ 부터 불안정 우려. ADR-007에서 분리/horizontal scaling 전략 + 비용 + 마이그레이션 단계 정의.
- **응급 정지 후 같은 강의 재시작 정책** — 본 spec에선 "끝"으로 간주. 재시작이 필요하면 후속 spec.
- STT — 본 spec 제외.
