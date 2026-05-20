# 카메라 자동 캡쳐 시스템

## 배경

교육 운영 모니터링 목적으로 모든 사용자(채팅/강의/라운지 어디에 있든) 카메라 화면을 매 10분 자동 캡쳐 → OCI Object Storage 저장.

이전 Jitsi 기반 서비스에서 동일 기능 운영 중이었으며 (`prod-likelion-liveroom-storage/{className}/{YYYY-MM-DD}/{HHMM}/`), 캠프파이어에서 재구현.

## 정책 (확정)

| 항목 | 값 |
|---|---|
| 캡쳐 시간 | **KST 08:00 ~ 19:50** (매 10분 정각, 12시간 = 72회/일) |
| 캡쳐 시점 | 0, 10, 20, 30, 40, 50 분 (cron `0,10,20,30,40,50 8-19 * * *`, TZ=Asia/Seoul) |
| 동기화 | **서버 trigger** (모든 사용자 동일 시점) |
| 카메라 OFF | skip (capture row도 안 만듦) |
| 사용자 거부 | **불가** (강의 시작 전 약관 동의로 처리) |
| 인지 UI | 없음 (백그라운드) |
| JPEG quality | 0.9 |
| 해상도 | 원본 (1080p 또는 720p) |
| 저장소 | OCI Object Storage |
| 보관 기간 | **6개월** (OCI Lifecycle Policy + DB cron 병행) |
| 조회 UI | 추후 (Phase 2) |

## 저장 경로

```
captures/{classId}/{YYYY-MM-DD}/{HHMM}/{userId}.jpg
```

예시: `captures/cls-backend-5/2026-05-20/1010/user-abc123.jpg`

- bucket: 녹화본과 동일 OCI bucket
- prefix만 분리 (`recordings/` vs `captures/`)
- classId 결정: 사용자의 lastActiveClassId 쿠키 (이미 강의/라운지 진입 시 자동 set)
- lastActiveClassId 없으면 → 캡쳐 skip (안전망)

## 아키텍처

```
[apps/api node-cron: 매 :00,:10,...,:50 KST 08-19시]
       ↓
[Socket.io emit 'camera:capture-request' { jobId, timestamp }]
       ↓
[전체 active 사용자 client]
       ↓ 카메라 OFF → skip
       ↓ 카메라 ON → video element → canvas.drawImage → toBlob(jpeg, 0.9)
       ↓ POST /api/v1/camera-captures (multipart, jobId + classId + blob)
[apps/web]
       ↓ 인증 검증
       ↓ OCI Object Storage 업로드
       ↓ Prisma Capture row 생성
```

### 클라이언트 캡쳐 분기

| 위치 | 캡쳐 대상 |
|---|---|
| 채팅 (LiveKit 밖) | `useCameraStore.localStream`의 video |
| 강의 (LiveKit 안) | `localParticipant.getTrackPublication(Camera).track`의 video element |
| 라운지 (LiveKit 안) | 동일 |

`useCameraCapture` hook을 신규 작성. socket 이벤트 listen + 상황별 video source 선택 + 캡쳐 + upload.

## 데이터 모델

### `Capture` (신규 Prisma 모델)

```prisma
model Capture {
  id           String   @id @default(uuid())
  userId       String   @map("user_id")
  classId      String   @map("class_id")
  capturedAt   DateTime @map("captured_at")   // 캡쳐 시점 (UTC, 서버 trigger 시각)
  fileKey      String   @map("file_key")       // OCI object key
  fileSize     BigInt   @map("file_size")
  jobId        String   @map("job_id")         // 서버 trigger의 고유 id (dedupe용)
  createdAt    DateTime @default(now()) @map("created_at")

  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)
  class Class @relation(fields: [classId], references: [id], onDelete: Cascade)

  @@unique([userId, jobId])  // 같은 사용자가 같은 trigger에 중복 응답 방지 (multi-tab)
  @@index([capturedAt])      // cleanup cron용
  @@index([classId, capturedAt(sort: Desc)])  // 추후 조회 UI용
  @@map("captures")
}
```

### Class·User 모델 변경

- `Class.captures Capture[]`
- `User.captures Capture[]`
- relation만 추가, 컬럼 변경 없음

## API

### `POST /api/v1/camera-captures` (신규)

**요청** (multipart/form-data):
- `jobId: string` (서버 trigger의 고유 id)
- `classId: string`
- `image: File` (jpeg blob)

**처리**:
1. NextAuth `auth()`로 userId 결정
2. enrollment 검증 (userId가 classId에 enrolled인지)
3. dedupe — `(userId, jobId)` unique key. 이미 있으면 409 return.
4. OCI upload: `captures/{classId}/{YYYY-MM-DD}/{HHMM}/{userId}.jpg` (KST 기준 날짜·시각)
5. Prisma Capture row insert

**응답**: `{ data: { id, fileKey } }`

### 서버 cron (apps/api)

- node-cron 또는 systemd timer
- 표현식: `0,10,20,30,40,50 8-19 * * *` (TZ=Asia/Seoul)
- 매 트리거 시:
  - jobId 생성 (예: `cap-${YYYYMMDDHHmm}`)
  - `io.emit('camera:capture-request', { jobId, timestamp })`
  - 모든 active socket 사용자에게 broadcast

## 클라이언트

### `useCameraCapture` hook (신규)

`apps/web/src/features/camera/hooks/useCameraCapture.ts`

```ts
'use client';
import { useEffect } from 'react';
import { useSocket } from '@/lib/socket';
import { useCameraStore } from '../store';
import { useRoomContext } from '@livekit/components-react'; // 채팅에선 null 가능

export function useCameraCapture() {
  const localStream = useCameraStore((s) => s.localStream);
  const userEnabled = useCameraStore((s) => s.userEnabled);
  const isInRoom = useCameraStore((s) => s.isInRoom);
  const socket = useSocket();
  // ... LiveKit room context (optional)

  useEffect(() => {
    if (!socket) return;
    function onCaptureRequest({ jobId }: { jobId: string }) {
      // 1. 채팅인지 LiveKit인지 분기
      // 2. video element 결정
      // 3. canvas.drawImage → toBlob
      // 4. POST /api/v1/camera-captures
    }
    socket.on('camera:capture-request', onCaptureRequest);
    return () => { socket.off('camera:capture-request', onCaptureRequest); };
  }, [socket, localStream, userEnabled, isInRoom]);
}
```

mount 위치: 최상위 layout (모든 페이지에서 한 번씩). 채팅·강의·라운지 어디에 있든 동작.

### LiveKit 분기

- `isInRoom=false` → camera store stream
- `isInRoom=true` → LiveKit local participant video track의 mediaStreamTrack → MediaStream 래핑 → canvas

## 인프라

### node-cron 추가 (apps/api)

- `apps/api/src/lib/camera-capture-cron.ts` 신규
- apps/api boot 시 import + cron 시작
- TZ Asia/Seoul

### OCI Lifecycle Policy

OCI 콘솔/Terraform에서 bucket에 lifecycle rule 추가:
- prefix: `captures/`
- 조건: object age >= 180일
- action: DELETE

### DB cron (cleanup)

- 매일 03:00 KST 1회
- 6개월 이상 Capture row delete (cascade)
- OCI lifecycle이 이미 object 삭제하므로 DB만 정리

### 인프라 부담

| 항목 | 추정 |
|---|---|
| 1장 크기 | ~300KB (1080p jpeg @ 0.9) |
| 1000명 × 72회/일 × 300KB | **21.6 GB/day** |
| 월 누적 | ~650 GB/month |
| 6개월 cap (보관 한계) | ~4 TB peak |
| OCI Object Storage (~$10/TB) | ~$40/month peak |
| 매 trigger 동시 req | 1000명 × ~10초 spike = 100 req/sec |
| API 처리 | nginx + Next.js + Prisma. 100 req/sec burst OK |

## 보안

- 클라이언트 캡쳐라 가짜 이미지 업로드 가능 (불가피한 한계)
- NextAuth 인증으로 userId 검증 (위변조는 가능하지만 사용자 신원은 검증)
- enrollment 검증으로 enrolled class만 캡쳐 저장
- OCI object key는 server-side 결정 (클라이언트 입력 무시) — path traversal 방지

## 작업 phase

| Phase | 내용 | 시간 |
|---|---|---|
| 0 | spec 작성 (이 문서) | 완료 |
| 1 | Prisma `Capture` 모델 + migration | 1h |
| 2 | `POST /api/v1/camera-captures` endpoint + OCI 업로드 | 4-5h |
| 3 | apps/api node-cron + socket.io emit | 2-3h |
| 4 | 클라이언트 `useCameraCapture` hook + LiveKit 분기 | 3-4h |
| 5 | OCI Lifecycle Policy 설정 (운영자 작업) | 0.5h |
| 6 | DB cleanup cron (매일 03:00) | 1-2h |
| 7 | 테스트 + 배포 (단계별 검증) | 2-3h |
| **합** | | **~14-18h ≈ 2일** |

## 다음 액션 (도입 결정 시)

1. Phase 1-7 한 PR로 묶을지 분리할지 결정 (Phase 1-4가 핵심, 5-6은 후속)
2. OCI bucket lifecycle은 운영자 수동 설정 (Terraform 또는 콘솔)
3. Phase 1-4 구현 후 dev 검증 → 배포
