# 채널별 머문시간 추적 Phase 2 디자인

> Phase 1 ActivitySession 패턴을 채널 단위로 확장. TA가 수강생 카드 클릭 시 "오늘 어떤 채널에 얼마나 머물렀나"를 확인할 수 있게 한다.

**작성일:** 2026-05-12
**작성자:** Claude (재헌과의 brainstorming session 기반)
**상태:** spec 작성 완료, 사용자 리뷰 대기
**선행:** Phase 1 PR #221 운영 적용 완료
**관련 phase:** Task #123 (Phase 1, 완료) → #124 (이 문서) → #125 (rollup+report) → #126 (analytics)

---

## 1. 배경 & 목적

### 현재 상황 (Phase 1 운영 중)
- ActivitySession 테이블로 userId×classId 단위 활동 시간 추적
- "수강생 현황" 탭에서 멤버 그리드 + 현재 상태 + 오늘 누적 활동시간 표시
- 채널 granularity 정보는 부재 — TA가 "어디서 시간 보냈는지"는 알 수 없음

### 목적
1. **채널별 머문시간 기록** — 사용자가 어떤 채널을 얼마나 보고 있었는지
2. **TA 시각 확장** — Phase 1 멤버 카드 클릭 시 채널 breakdown 노출
3. **데이터 축적** — Phase 3 rollup이 활용할 raw 데이터 마련

### Non-goals (Phase 3~4로 미룸)
- 채널별 평균 dwell 통계 (Per-channel breakdown) — Phase 3에서 daily_user_stats 위에 구축
- 트렌드 차트, 알림 — Phase 4
- DM 채널 dwell 추적 (TA 가시성 정책 외 + privacy)
- Voice 채널 dwell (이미 voice_participants 테이블이 추적 — Phase 3 rollup에서 통합)

---

## 2. 결정 사항 (brainstorm 합의)

| # | 결정 항목 | 결정 |
|---|---|---|
| 1 | UI 표시 방식 | **A: Per-member breakdown** (Phase 1 탭 확장) |
| 2 | 채널 카드 click 동작 | **같은 카드 내 expand** (모바일 호환, 자연스러움) |
| 3 | 데이터 모델 라이프사이클 | **B (fine)** — Phase 1과 동일. 채널 전환 / IDLE / disconnect 마다 row |
| 4 | START 트리거 | `chat:channel:join` (explicit click only, batch 제외) + status=ONLINE + TEXT/ANNOUNCEMENT 채널 |
| 5 | END 트리거 | 다른 채널 join, IDLE/DND/INVISIBLE 전환, disconnect |
| 6 | 채널 범위 | TEXT + ANNOUNCEMENT만. DM/VOICE 제외 |
| 7 | 사용자 단위 활성 채널 | 1개 가정 (마지막 join wins). 멀티탭은 단순화 |
| 8 | API 확장 방식 | **별도 endpoint** `GET /api/v1/classes/[id]/activity/members/[userId]/channels` (lazy) |
| 9 | UI top N | 모든 채널 표시 (durationMs 내림차순). 5개 초과 시 스크롤 |
| 10 | 동시 expand | 1명만 (토글 동작) |

---

## 3. 아키텍처 개요

```
┌─ [api 신규 lib: channel-dwell-session.ts]
│  ├── in-memory state: Map<`${userId}:${channelId}`, OpenSession>
│  ├── activeChannelByUser: Map<userId, channelId>  // 사용자별 현재 활성 채널
│  ├── openSession(userId, channelId, classId) — ref count + 새 row
│  ├── closeSession(userId, channelId) — ref count 감소 + UPDATE
│  ├── recordChannelEnter(userId, channelId, classId) — 이전 채널 close + 새 채널 open
│  ├── closeAllForUser(userId) — IDLE/disconnect 시 강제 close
│  └── cleanupOrphans() — startup orphan close (24h cap)
│
├─ [api chat-handler.ts]
│  └── chat:channel:join 핸들러:
│      ├── (기존) recordChannelEnter (ActivitySession, 클래스 단위)
│      └── (신규) channelDwell.recordChannelEnter (ChannelDwellSession, 채널 단위)
│
├─ [api presence-handler.ts]
│  └── status update + disconnect:
│      ├── (기존) ActivitySession.closeAllForUser
│      └── (신규) ChannelDwellSession.closeAllForUser
│
├─ [api server.ts startup]
│  └── ChannelDwellSession.cleanupOrphans (활동 세션 cleanup 다음)
│
├─ [DB] channel_dwell_sessions 테이블
│
├─ [web API] GET /api/v1/classes/[classId]/activity/members/[userId]/channels
│  └── 그 사용자 오늘 채널별 dwell 통계
│
└─ [web UI] ClassActivityTab 멤버 카드 expand
   └── 클릭 → fetch 채널 breakdown → 카드 아래 영역에 채널 리스트 표시
```

---

## 4. 데이터 모델

### Prisma schema 추가

```prisma
model ChannelDwellSession {
  id         String    @id @default(uuid())
  userId     String    @map("user_id")
  channelId  String    @map("channel_id")
  classId    String    @map("class_id")
  startedAt  DateTime  @map("started_at")
  endedAt    DateTime? @map("ended_at")
  durationMs Int?      @map("duration_ms")
  createdAt  DateTime  @default(now()) @map("created_at")

  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  channel Channel @relation(fields: [channelId], references: [id], onDelete: Cascade)
  class   Class   @relation(fields: [classId], references: [id], onDelete: Cascade)

  @@index([userId, channelId, startedAt])
  @@index([userId, classId, startedAt])
  @@index([classId, startedAt])
  @@index([endedAt])
  @@map("channel_dwell_sessions")
}
```

`classId` denormalized (Channel.classId에서 derived 가능하지만 빈번한 클래스 단위 쿼리를 위해 컬럼 보관). User/Channel/Class에 reverse relation 추가.

### 인덱스 설계 근거
- `(userId, channelId, startedAt)` — "이 사용자×이 채널 오늘" 쿼리
- `(userId, classId, startedAt)` — "이 사용자 오늘 모든 채널 (한 클래스 내)" — TA 대시보드 breakdown 핵심 쿼리
- `(classId, startedAt)` — 클래스 전체 channel 활동 집계 (Phase 3 rollup용)
- `(endedAt)` — orphan cleanup

---

## 5. 라이프사이클

### START 트리거
- `chat:channel:join` 핸들러 내, 클래스 채널 join 성공 직후 (DM/forbidden 제외):
  - Channel.type이 TEXT 또는 ANNOUNCEMENT여야 함 (VOICE 제외)
  - 사용자가 다른 채널에 이미 열려있으면 그 채널 close 후 새 채널 open
  - 같은 채널이 이미 열려있으면 ref count 증가 (멀티탭)

### END 트리거
- **다른 채널 join**: 이전 채널 close + 새 채널 open (recordChannelEnter 내부 처리)
- **IDLE/DND/INVISIBLE 전환**: presence-handler에서 closeAllForUser 호출 — 사용자의 모든 열린 채널 세션 close
- **소켓 disconnect (last socket)**: presence-handler에서 closeAllForUser 호출

### in-memory state
- `openSessions: Map<string, { sessionId, refCount }>` — key = `${userId}:${channelId}`
- 사용자가 채널 A에 2탭 → openSessions에 1 entry, refCount=2

### 멀티탭 정책 변화 (Phase 1 대비)
- Phase 1 (class 단위): 한 user는 한 class에만 있다 — 자연스러움
- Phase 2 (channel 단위): 한 user가 탭 2개로 다른 채널 보는 경우 가능. 그러나 spec 단순화 위해 **마지막 join wins** — 이전 채널 close. 멀티탭 사용자는 통계가 약간 왜곡되지만 (실제 시간보다 적게), 대다수 single-tab 사용자에겐 정확

---

## 6. API

### 신규 endpoint

`GET /api/v1/classes/{classId}/activity/members/{userId}/channels`

**Auth:** 호출자가 ADMIN 또는 해당 클래스의 management+ (Phase 1과 동일). 본인 데이터 자기 조회는 Phase 1처럼 미지원.

**응답:**
```ts
{
  data: {
    channels: [
      {
        channelId: string;
        channelName: string;
        channelType: 'TEXT' | 'ANNOUNCEMENT';
        durationMs: number;  // 오늘 (KST) 누적
        lastSeenAt: string | null;  // 가장 최근 startedAt ISO
      },
      ...
    ];
  }
}
```

**정렬:** durationMs 내림차순. 채널 dwell 0인 채널은 응답에 포함하지 않음.

**TypeScript contract:** `packages/shared/src/contracts/index.ts`에 `ChannelDwellDto` + `MemberChannelDwellResponseDto` 추가.

---

## 7. UI 변경

### ClassActivityTab.tsx 확장

기존 멤버 카드를 clickable로 변환:
- 카드 click → expanded 상태 toggle
- 동시 1명만 expand (다른 카드 클릭 시 이전 카드 collapse)
- expand 상태에서 lazy fetch (위 endpoint)
- 로딩 중: spinner
- 빈 결과: "오늘 활동한 채널이 없습니다"
- 데이터: 채널 리스트
  - 각 채널: `#${channelName}` + `formatDuration(durationMs)` + `formatRelativeTime(lastSeenAt)`
  - durationMs 내림차순
  - 5개 초과 시 스크롤 (max-height 200px 정도)
- collapse 버튼 (X 아이콘) 또는 같은 카드 다시 click

### State 관리

기존 `members` state + 새 state:
- `expandedUserId: string | null` — 현재 펼친 사용자
- `channelDwellByUser: Map<userId, ChannelDwellDto[] | 'loading' | 'error'>` — fetch 결과 캐시

### 모바일 UX
- 카드 width 좁아 expand 시 layout shift 발생 가능
- `grid-cols-2` (sm 이상) / `grid-cols-1` (모바일) — 모바일은 자연스럽게 풀폭
- expanded 카드는 grid에서 row 전체 차지 (`sm:col-span-2`) — desktop 시 두 컬럼 폭 활용

---

## 8. Edge cases & 안전장치

| 상황 | 처리 |
|---|---|
| VOICE 채널 join | recordChannelEnter 호출 안 함 (channel.type 체크) |
| DM 채널 join | recordChannelEnter 호출 안 함 (DM은 chat-handler early return) |
| 사용자가 같은 채널에 빠르게 재진입 | 같은 채널 이미 열려있으면 ref count++, 새 row 생성 안 함 |
| 사용자가 다른 클래스의 채널로 이동 | 이전 채널 close + 새 채널 open. ActivitySession도 클래스 이동 처리 |
| 멀티탭 (다른 채널) | 마지막 join wins — 이전 채널 close. 통계 약간 왜곡 (수용 가능) |
| 페이지 새로고침 | 1~2초 gap, row 잠깐 끊김. SUM 합계 무영향 |
| api 크래시 | startup 시 cleanupOrphans — endedAt=null row close (24h cap) |
| 사용자 enrollment 삭제 | `onDelete: Cascade` |
| 채널 삭제 | `onDelete: Cascade` |
| ActivitySession close + ChannelDwellSession close 호출 순서 | 두 모듈 독립. 한쪽 실패해도 다른 쪽 정상 |
| 1일 너무 많은 row (사용자가 채널 50번 전환) | 1 user × 50 row × 100 user × 30 day = 150k rows/월 — PostgreSQL에 인덱스 한 줄로 처리 |

---

## 9. 테스트 전략

### Unit 테스트
- `channel-dwell-session.ts` (apps/api)
  - openSession: 새 row + state 등록
  - openSession (ref count): 이미 열려있으면 ref++
  - closeSession: ref count > 1 → 감소, ref count = 1 → UPDATE + state 제거
  - recordChannelEnter: 같은 채널 → no-op, 다른 채널 → 이전 close + 새 open
  - closeAllForUser: 한 사용자의 모든 채널 세션 close (다른 사용자 영향 X)
  - cleanupOrphans: 24h cap

- API endpoint
  - management+ 200, 일반 enrollment 403, admin 200
  - 응답 구조 (channel 정렬, type 매핑)
  - 채널 dwell 0 채널은 응답에 미포함

- `ClassActivityTab.tsx` (수동 검증 위주 — interaction)

### 통합/수동 검증 (배포 후)
- 본인 계정으로 채널 A 클릭 → 30초 후 채널 B 클릭 → 다시 채널 A 클릭
- DB channel_dwell_sessions에 3개 row 생성 확인
- management+ 계정으로 본인 카드 클릭 → 채널 breakdown 정상 노출
- IDLE 전환 후 dwell 정확히 close 되는지

---

## 10. 다음 phase 연결점

- **Phase 3 (rollup)**: `daily_user_stats` 테이블에 채널별 dwell 집계 컬럼 (JSON 또는 별도 daily_channel_stats). channel_dwell_sessions 90일 archive
- **Phase 4 (analytics)**: 채널별 트렌드, 죽은 채널 자동 식별, 참여도 낮은 학생 식별 (어느 채널에도 안 머무름)

이 spec은 Phase 2의 독립 가치를 보장 — 운영 1~2주 후 Phase 3~4 우선순위 재평가 가능.

---

## 11. 산출물

- `prisma/schema.prisma` — ChannelDwellSession model + 3 reverse relations
- `prisma/migrations/<timestamp>_add_channel_dwell_sessions/`
- `apps/api/src/lib/channel-dwell-session.ts` + test
- `apps/api/src/socket/chat-handler.ts` — chat:channel:join hook 확장 (TEXT/ANNOUNCEMENT 분기 + channelDwell.recordChannelEnter)
- `apps/api/src/socket/presence-handler.ts` — closeAllForUser 호출 추가
- `apps/api/src/server.ts` — startup cleanupOrphans 호출 추가
- `packages/shared/src/contracts/index.ts` — ChannelDwellDto + MemberChannelDwellResponseDto
- `apps/web/src/app/api/v1/classes/[classId]/activity/members/[userId]/channels/route.ts` — GET endpoint
- `apps/web/src/components/ui/ClassSettingsModal/tabs/ClassActivityTab.tsx` — click + expand + lazy fetch + 채널 리스트 렌더
- 단위 테스트 (channel-dwell-session, API route)

---

## 12. 검증 기준 (Definition of Done)

- `pnpm verify` exit 0
- 단위 테스트 모두 pass
- 운영 배포 후:
  - 본인 계정으로 채널 전환 3회 → DB channel_dwell_sessions에 row 3개 (마지막 row endedAt=null)
  - 5분 IDLE → 마지막 row endedAt 채워짐, durationMs 정확
  - management+ 계정으로 멤버 카드 클릭 → 채널 breakdown 정상 노출
  - 채널 dwell 0인 채널 (예: 사용자가 안 들어간 채널)은 응답에 미포함
