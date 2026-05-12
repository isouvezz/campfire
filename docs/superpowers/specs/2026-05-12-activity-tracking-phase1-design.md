# 활동 추적 Phase 1: Auto-IDLE + ActivitySession + TA 대시보드 디자인

> 자율 자습/프로젝트 시간에 TA·매니저가 수강생의 활동 상태를 모니터링할 수 있게 한다. Phase 1은 presence-level — "지금 누가 활동 중인가, 오늘 얼마나 활동했나"를 다룬다. 채널별 머문시간/리포트/분석은 Phase 2~4 후속.

**작성일:** 2026-05-12
**작성자:** Claude (재헌과의 brainstorming session 기반)
**상태:** spec 작성 완료, 사용자 리뷰 대기
**선행:** PR #214 (자동 메시지 스케줄러 동기화) 운영 완료
**관련 phase:** Task #123 (이 문서) → #124 (channel dwell) → #125 (rollup+report) → #126 (analytics)

---

## 1. 배경 & 목적

### 현재 상황
- 화상 강의 중에는 webcam으로 수강생 상태 파악 가능
- **자율 자습/프로젝트 시간**에는 TA가 학생 상태를 알 수단 없음
- 코드에 `User.status` 컬럼 (`ONLINE | IDLE | DND | INVISIBLE`)은 있지만 **자동 IDLE 전환 로직 부재** — 사용자가 직접 메뉴에서 자리비움을 선택해야만 바뀜
- presence-handler는 소켓 연결 = ONLINE, disconnect = offline만 처리. mid-session 활동 감지 없음

### 목적
1. **자동 IDLE 전환** — 5분 무활동 시 자동 자리비움, 활동 재개 시 자동 복귀 (Discord/Slack 표준)
2. **활동 세션 기록** — userId×classId×활성구간 단위 row로 저장. 누적 활동 시간 계산 가능
3. **TA 실시간 대시보드** — 클래스 설정 모달의 새 탭. 수강생 그리드에 현재 상태, 마지막 활동, 오늘 진입 시각, 오늘 누적 활동 시간 노출
4. **사용자 의도 우선** — DND/INVISIBLE 수동 설정자는 자동 IDLE 전환 제외

### Non-goals (Phase 2~4로 미룸)
- 채널별 머문시간 (Phase 2)
- 비디오 참여 시간 집계, 채팅 작성량, 리액션 등 micro-event aggregation (Phase 3)
- 트렌드 차트, 참여도 낮은 학생 자동 알림 (Phase 4)
- 개인정보 처리방침 업데이트 (Phase 3에서 일괄)
  - Phase 1은 기존 presence 데이터 모델 확장 범위라 기존 정책으로 커버

---

## 2. 결정 사항 (brainstorm 합의)

| # | 결정 항목 | 결정 |
|---|---|---|
| 1 | IDLE 임계값 | **5분** (Discord 표준) |
| 2 | 활동 감지 이벤트 | `mousemove`, `keydown`, `touchstart`, `scroll` (throttled 1초) + `visibilitychange` |
| 3 | 수동 상태 존중 | DND/INVISIBLE 명시 설정 시 자동 IDLE 전환 차단 |
| 4 | ActivitySession 라이프사이클 | **B (fine)** — ONLINE↔IDLE 토글마다 row. 누적은 SUM 쿼리 |
| 5 | "클래스 진입" 정의 | 해당 클래스 내 channel 첫 join (`chat:channel:join`) |
| 6 | 멀티탭 처리 | userId+classId 단위 in-memory state. 어느 탭이든 ONLINE이면 1 세션 유지 |
| 7 | 멀티클래스 처리 | 클래스 전환 시 이전 세션 close + 새 세션 open |
| 8 | 대시보드 위치 | 클래스 설정 모달의 새 탭 "수강생 현황" (현재 7탭 → 8탭) |
| 9 | 접근 권한 | `isManagementRole` (management+) |
| 10 | 업데이트 방식 | socket presence event 실시간 + 누적시간은 30초마다 polling refresh |
| 11 | 데이터 범위 | 현재 상태 + 마지막 활동 + 오늘 첫 진입 + 오늘 누적 활동시간 |
| 12 | 데이터 보존 | activity_sessions는 90일 후 archive (Phase 1에선 구현 X, Phase 3 rollup에서 처리) |

---

## 3. 아키텍처 개요

```
┌─ [브라우저 클라이언트]
│  ├── useAutoIdle hook (전역, app layout에 마운트)
│  │   ├── mousemove/keydown/touchstart/scroll listener (throttled 1초)
│  │   ├── visibilitychange listener
│  │   ├── 5분 idle 타이머 → status: ONLINE → IDLE
│  │   └── 활동 감지 → 즉시 status: IDLE → ONLINE
│  │
│  └── useClassEnter hook (클래스 페이지 마운트 시)
│      └── 첫 channel join → 자동으로 activity:class:enter emit
│
│  → socket.emit('user:status:update', { status: 'IDLE'|'ONLINE' })
│  → socket.emit('activity:class:enter', { classId })  // chat:channel:join에서 derived
│
├─ [api/socket/presence-handler.ts] — 기존 확장
│  ├── 'user:status:update' 수신 (기존)
│  │   └── + ActivitySession 라이프사이클 트리거
│  ├── 'activity:class:enter' 수신 (신규)
│  │   └── ActivitySession 시작
│  └── disconnect 시
│      └── 다른 소켓 없으면 ActivitySession close
│
├─ [api/lib/activity-session.ts] (신규)
│  ├── inMemoryState: Map<`${userId}:${classId}`, OpenSession>
│  ├── openSession(userId, classId)
│  ├── closeSession(userId, classId, endedAt)
│  ├── onStartup(): orphan rows close
│  └── DB I/O는 batched (debounced 1초)
│
├─ [DB] activity_sessions 테이블 (신규)
│
├─ [web/api/v1/classes/{classId}/activity/route.ts] (신규)
│  └── GET — 멤버별 현재 상태 + 오늘 활동 통계 dashboard payload
│
└─ [web/.../tabs/ClassActivityTab.tsx] (신규)
   └── 그리드 UI + socket presence 구독 + 30초 polling refresh
```

---

## 4. 데이터 모델

### Prisma schema 추가

```prisma
model ActivitySession {
  id          String   @id @default(uuid()) @db.Uuid
  userId      String   @map("user_id") @db.Uuid
  classId     String   @map("class_id")
  startedAt   DateTime @map("started_at")
  endedAt     DateTime? @map("ended_at")        // null = 현재 active
  durationMs  Int?     @map("duration_ms")       // endedAt 시점에 계산 저장
  createdAt   DateTime @default(now()) @map("created_at")

  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)
  class Class @relation(fields: [classId], references: [id], onDelete: Cascade)

  @@index([userId, classId, startedAt])
  @@index([classId, startedAt])
  @@index([endedAt])  // orphan 찾기용
  @@map("activity_sessions")
}
```

User/Class에 reverse relation 추가.

### 인덱스 설계 근거
- `(userId, classId, startedAt)` — 대시보드의 "이 사용자 오늘 row" 조회
- `(classId, startedAt)` — 클래스 전체 오늘 통계
- `(endedAt)` — startup orphan cleanup (`WHERE endedAt IS NULL`)

---

## 5. Auto-IDLE 클라이언트 로직

### 위치
- `apps/web/src/hooks/useAutoIdle.ts` (신규)
- 루트 layout 또는 채팅·화상 진입 가능한 컴포넌트에 1회 마운트

### 동작
```ts
const IDLE_THRESHOLD_MS = 5 * 60 * 1000; // 5분
const THROTTLE_MS = 1000; // 활동 이벤트 throttle

// 상태:
// - lastActivityAt: number
// - currentStatus: 'ONLINE' | 'IDLE'
// - userOverride: 'DND' | 'INVISIBLE' | null  // 사용자 명시 설정

// 활동 감지 (throttled):
// - mousemove, keydown, touchstart, scroll → lastActivityAt = now()
//   currentStatus === IDLE이면 socket.emit('user:status:update', { status: 'ONLINE' })

// 5분 타이머 (setInterval 1초마다 체크):
// - now - lastActivityAt >= 5분 && currentStatus === ONLINE && !userOverride
//   → socket.emit('user:status:update', { status: 'IDLE' })

// document.visibilitychange:
// - hidden 진입 → lastActivityAt 그대로 유지 (5분 후 IDLE 전환)
// - visible 복귀 → lastActivityAt = now() (즉시 ONLINE)

// 사용자가 UserStatusPopup에서 명시 설정:
// - DND → userOverride = DND, 자동 전환 차단
// - INVISIBLE → userOverride = INVISIBLE, 자동 전환 차단
// - ONLINE/IDLE 직접 선택 → userOverride = null (자동 전환 다시 활성)
```

### 사용자 의도 존중 — userOverride 결정
- `User.status`가 DND 또는 INVISIBLE이면 `userOverride` 설정
- 사용자가 UserStatusPopup에서 ONLINE을 선택하면 `userOverride = null`로 리셋 후 자동 전환 재개
- 이 hook은 ONLINE↔IDLE 전환만 담당. DND/INVISIBLE 토글은 기존 UserStatusPopup 로직 그대로

### Throttle
`mousemove` 같은 고빈도 이벤트는 1초 throttle. 1초 내 첫 이벤트만 lastActivityAt 갱신 + (필요 시) ONLINE 전환 emit.

---

## 6. ActivitySession 라이프사이클

### "시작" 트리거
1. **클래스 채널 첫 join** — `chat:channel:join` 수신 시, 채널의 classId 추출. 사용자+classId 조합으로 in-memory state 없으면 새 row INSERT + state 추가
2. **IDLE → ONLINE 전환** — 사용자가 어떤 클래스에 있다면, 그 클래스의 새 ActivitySession row 시작

### "종료" 트리거
1. **ONLINE → IDLE 전환** — 현재 열린 row UPDATE { endedAt: now, durationMs: now - startedAt }
2. **다른 클래스로 이동** — 이전 클래스 row close
3. **소켓 disconnect (해당 클래스에 다른 탭 없음)** — row close
4. **타임아웃 cleanup** — startup 시 endedAt=null인 row를 `started_at + 24시간`으로 close (orphan)

### 멀티탭
- in-memory state는 `userId+classId` 단위. 어떤 탭이든 살아있으면 OpenSession 유지
- 소켓 disconnect 시 같은 user+class의 다른 소켓이 io.sockets에 있는지 확인. 없을 때만 close

### 멀티클래스
- 사용자가 클래스 A에서 클래스 B로 이동 (channel join 이벤트로 감지) → A 세션 close, B 세션 open

### 페이지 새로고침
- 소켓 disconnect 즉시 close → 새로고침 후 reconnect 시 새 row. 약 1~2초 gap은 row 1개로 흡수 못 함 → 누적 합계가 약간 (1~2초) 적게 잡힘. 무시할 수준
- 동일 user+class에 매우 짧은 간격(<10초)에 close + open이 일어나면 row가 짧게 잘릴 수 있음. 다음 phase에서 grace period 도입 검토 (현재 spec out-of-scope)

### 서버 크래시 / 재시작
- startup 시 `endedAt IS NULL`인 row 전부 조회 → `endedAt = startedAt + min(24h, now - startedAt)`로 close
- 24h cap은 잘못된 long-running orphan 방지

---

## 7. TA 대시보드 UI

### 위치
- `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab.tsx` (신규)
- TAB_IDS에 `'activity'` 추가 (현재 7탭 → 8탭)
- 권한: `isManagementRole`로 게이트 (자동 메시지 탭과 동일 패턴)

### 데이터 API
`GET /api/v1/classes/{classId}/activity`

응답:
```ts
{
  data: {
    members: [
      {
        userId: string;
        name: string;
        avatarUrl: string | null;
        role: EnrollmentRole;
        status: 'online' | 'idle' | 'dnd' | 'offline';
        statusMessage: string | null;
        statusEmoji: string | null;
        // 오늘 (KST 기준 00:00~now)
        firstEnteredAt: string | null;  // ISO, 오늘 첫 ActivitySession.startedAt
        activeMs: number;                // 오늘 모든 closed row의 durationMs SUM + 현재 열린 row의 (now - startedAt)
        lastActivityAt: string;          // 마지막 ONLINE 전환 시각 (= 가장 최근 startedAt)
      },
      ...
    ];
  }
}
```

### 그리드 UI
- 각 멤버를 카드로:
  - 아바타 + 이름 (역할 배지)
  - 상태 dot (online=green, idle=yellow, dnd=red, offline=gray) + 텍스트
  - 사용자 status message가 있으면 1줄로
  - "오늘 누적: 2h 14m" (active 인 동안에는 실시간 증가)
  - "첫 진입: 09:42 KST"
  - "마지막 활동: 3분 전"

### 정렬
1. status가 `idle` (TA가 신경 써야 할 첫째)
2. status가 `online`
3. status가 `dnd`
4. status가 `offline`
- 같은 status 내에선 이름 가나다순

### 업데이트
- 마운트 시 GET 1회
- `presence:update` 소켓 이벤트로 status/statusMessage 실시간 반영
- 30초마다 GET 재호출로 누적시간 sync (active한 사용자의 `activeMs` 누적은 클라에서 setInterval로 보간 표시)

### 빈 상태
- enrollment 없는 클래스는 "수강생이 아직 없습니다"
- 모두 오프라인이면 그대로 회색 그리드 표시 (감추지 않음 — 미접속 학생 식별 목적)

---

## 8. API/Socket 계약

### 신규 socket 이벤트
| 방향 | 이벤트 | payload | 동작 |
|---|---|---|---|
| client → server | `user:status:update` | `{ status: 'IDLE' \| 'ONLINE' }` (기존) | + 현재 클래스가 있으면 ActivitySession 라이프사이클 트리거 |
| client → server | `activity:class:enter` | `{ classId }` | 사용자가 클래스 페이지 진입 (chat:channel:join에서 derived 가능 — 별도 emit 필요한지 후술) |

`chat:channel:join`에서 channel.classId를 추출해 ActivitySession을 시작할 수 있으므로 별도 `activity:class:enter` 이벤트는 불필요. 단, DM 채널은 classId=null이라 제외.

**결정:** `activity:class:enter` 신규 이벤트는 만들지 않고, presence-handler가 `chat:channel:join`을 가로채 처리.

### REST API
- `GET /api/v1/classes/{classId}/activity` — 위 응답 형태

### 권한
- API: `isManagementRole(enrollment.role)` || ADMIN
- 본인 활동 데이터는 자기 자신도 접근 가능? Phase 1에선 management+ 만. (학생 본인이 자기 누적시간 보는 기능은 Phase 4에서 검토)

---

## 9. Edge cases & 안전장치

| 상황 | 처리 |
|---|---|
| 사용자가 DND 상태에서 5분 이상 무활동 | 자동 IDLE 전환 안 함 (userOverride 존중) |
| 사용자가 활동 중인데 INVISIBLE | DM 등 다른 표시는 영향. ActivitySession은 기록 진행 (감춤은 broadcast 단계에서만) |
| 사용자가 ONLINE 클래스 A에서 클래스 B로 빠르게 이동 (1초 내) | A 세션 close, B 세션 open. row 2개 — durationMs 짧을 수 있지만 SUM 합계엔 무영향 |
| 동일 user가 동일 클래스에 2탭 열어둠 | userId+classId 단위 1 세션. 첫 탭 join 시 open, 마지막 탭 disconnect 시 close |
| 페이지 새로고침 | 1~2초 gap, row 2개 (예전 row close + 새 row open). 합계 약간 적게 잡힘 (무시) |
| api 컨테이너 크래시 | 재시작 시 orphan row close (`endedAt = startedAt + min(24h, now - startedAt)`) |
| 사용자 enrollment 삭제 | `onDelete: Cascade`로 activity_sessions row 자동 삭제 |
| 클래스 삭제 | `onDelete: Cascade` |
| Redis adapter 끊김 | presence broadcast 영향 가능. ActivitySession DB 쓰기는 redis와 무관해 정상 동작 |
| 시간대 | startedAt/endedAt은 UTC 저장, "오늘" 계산은 KST 기준 (`DATE(started_at AT TIME ZONE 'Asia/Seoul') = CURRENT_DATE AT TIME ZONE 'Asia/Seoul'`) |
| DST 등 | 한국은 DST 없음. 무영향 |

---

## 10. 테스트 전략

### Unit 테스트
- `useAutoIdle` hook (apps/web)
  - 5분 무활동 시 IDLE 전환 emit
  - mousemove 발생 시 즉시 ONLINE 전환 emit
  - userOverride === 'DND'면 자동 전환 차단
  - visibilitychange hidden → visible 시 lastActivityAt 갱신
  - throttle 동작 (1초 내 여러 mousemove → emit 1회)

- `activity-session.ts` (apps/api)
  - openSession: in-memory state 추가 + DB INSERT
  - closeSession: row UPDATE (endedAt, durationMs) + state 제거
  - 멀티탭: 동일 user+class 두 번째 open은 ref count 증가, close는 ref count 감소
  - 클래스 이동: 이전 close + 새 open
  - orphan cleanup: startup 시 endedAt=null row 전부 close

- API GET endpoint
  - management+ 권한 있는 사용자 200
  - 일반 enrollment 403
  - admin 200
  - 응답 구조 (activeMs 계산 정확성, 정렬 순서)

### 통합 테스트
- 시나리오: 클래스 진입 → 활동 → 5분 idle → 활동 재개 → 클래스 이동 → 종료
- DB activity_sessions에 row 3~4개 생성됨을 확인
- SUM(durationMs) = 예상 활동 시간 ±1초

### 수동 검증 (배포 후)
- 본인 계정으로 클래스 진입, 5분 대기 → status가 idle로 표시되는지 사이드바·아바타 확인
- 다른 계정에서 management+ 권한으로 대시보드 진입 → 본인이 idle로 보이는지
- 활동 재개 (마우스 흔들기) → online으로 즉시 복귀

---

## 11. 다음 phase 연결점

- **Phase 2 (channel dwell)**: ActivitySession은 클래스 단위, ChannelDwellSession은 채널 단위. 같은 `chat:channel:join`을 listen하지만 다른 테이블에 기록
- **Phase 3 (rollup)**: nightly job이 activity_sessions를 일별 집계 → daily_user_stats 테이블 작성. activity_sessions 90일 archive
- **Phase 4 (analytics)**: daily_user_stats 위에 1주/1달 트렌드, 참여도 자동 알림

이 spec은 Phase 1의 독립 가치를 보장 — Phase 2~4가 안 들어가도 TA는 "지금 누가 활동 중인가, 오늘 누가 얼마나 활동했나"를 즉시 답변 가능.

---

## 12. 산출물

- `prisma/schema.prisma` — ActivitySession model + relation
- `prisma/migrations/<timestamp>_add_activity_sessions/`
- `apps/api/src/lib/activity-session.ts` — 라이프사이클 + DB I/O
- `apps/api/src/socket/presence-handler.ts` — 확장 (status update에 라이프사이클 트리거)
- `apps/api/src/socket/chat-handler.ts` — `chat:channel:join` 수신에 ActivitySession.open hook
- `apps/api/src/server.ts` — startup orphan cleanup 호출
- `apps/web/src/hooks/useAutoIdle.ts` — 신규 hook
- `apps/web/src/app/(layout files)` — useAutoIdle 마운트
- `apps/web/src/app/api/v1/classes/[classId]/activity/route.ts` — GET endpoint
- `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab.tsx` — 대시보드 UI
- `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab/_lib.ts` — 정렬·포맷 유틸
- `apps/web/src/components/ui/ClassSettingsModal/_lib.ts` — TAB_IDS 확장
- `apps/web/src/components/ui/ClassSettingsModal.tsx` — 새 탭 wire
- 단위 테스트 (useAutoIdle, activity-session, ClassActivityTab/_lib, API route)

---

## 13. 검증 기준 (Definition of Done)

- `pnpm verify` exit 0
- 단위 테스트 모두 pass
- 운영 배포 후:
  - 본인 계정 5분 무활동 → idle 자동 전환 확인
  - 활동 재개 → online 즉시 복귀 확인
  - management+ 계정에서 새 탭 진입 → 멤버 그리드 정상 노출
  - DB에 ActivitySession row가 시나리오대로 쌓임을 psql로 확인
  - 누적 시간 표시값 = SUM 쿼리 결과와 일치
