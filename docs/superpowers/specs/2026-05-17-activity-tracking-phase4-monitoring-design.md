# Activity Tracking Phase 4 — Monitoring 정밀화 + 시각화 — Design

- **작성일**: 2026-05-17
- **상태**: Draft (재헌 검토 대기)
- **Tier**: 1 (Prisma migration, presence·socket lifecycle, 다중 인스턴스 영향)
- **Related**: spec/plan `2026-05-12-activity-tracking-phase1` / `channel-dwell-tracking-phase2` / `activity-report-phase3` / `lounge-spatial-audio-design`
- **선행 감사**: 2026-05-17 Explore agent 보고서 (대화 로그)

---

## 1. 문제

Phase 1~3로 ActivitySession + ChannelDwellSession + 리포트가 운영 적용됐지만 데이터 정확성·커버리지·시각화 모두 결함:

### 1.1 정확성
- **DB `User.status` stale** — 브라우저 강제 종료·네트워크 단절·서버 크래시로 disconnect 이벤트 유실 시 in-memory `onlineUsers`만 비워지고 DB는 ONLINE 유지. `ClassActivityTab`이 30s polling으로 stale 값 표시 → 미접속자 파란불 (사용자 보고 버그).
- **다중 인스턴스 미지원** — `onlineUsers`가 process in-memory. Redis adapter로 스케일아웃 시 다른 인스턴스가 잘못된 상태 표시.

### 1.2 커버리지 누락
| 활동 | 추적 | 결함 |
|---|---|---|
| TEXT/ANNOUNCEMENT 채널 | ✅ | OK |
| 음성 채널 입장/체류 | ❌ | `voice-handler.ts`에 hook 없음 |
| 라운지 입장/체류 | ❌ | LiveKit room이라 ChannelDwellSession 대상 외 |
| DM 활동 | ❌ | `chat-handler.ts:21-26` early return |
| 채널 batch join 초기 로딩 | ❌ | `chat:channels:join-batch`에서 hook 미호출 |
| 라운지 좌표 (사후 분석) | ❌ | DataChannel만, 서버 저장 없음 |

### 1.3 시각화 부재
- 차트 라이브러리 의존 없음 (`recharts/chart.js/d3` 미설치)
- 시각화는 표·숫자만. 추세·패턴·이상 즉시 식별 불가
- "현재 누가 어디 있나" 실시간 모니터링 화면 없음

### 1.4 신규 기능 가이드 부재
- 라운지 같은 신규 트랙 도입 시 모니터링 hook을 챙기지 않아 데이터 누락 반복

---

## 2. 정책 (사용자 결정 필요)

| 항목 | 옵션 | 권장 | 확정 |
|---|---|---|---|
| **Presence 정확성 회복 방식** | (a) 클라이언트 60s heartbeat ping + 서버 90s timeout (b) socket disconnect 즉시 DB 반영 (c) Redis로 상태 share | (a)+(b) 조합 — heartbeat로 stale 차단, disconnect 즉시 DB OFFLINE. Redis는 Phase 5에서 | ☐ |
| **새 SessionType 모델 통합 vs 분리** | (a) 통합 `Session` 테이블 + `type` enum (chat/voice/lounge/dm) (b) 타입별 분리 (`VoiceSession`/`LoungeSession`/`DmSession`) | (a) 통합 — 리포트 집계 단순, 인덱스 효율 | ☐ |
| **라운지 좌표 서버 저장** | (a) 매 broadcast 저장 (LOSSY 100ms × N user, 큰 쓰기 부하) (b) 입장/이탈 시점만 (c) 30s 샘플 | (b)+(c) — 입장 좌표 + 30s 샘플 last_position 갱신, heatmap 가능 | ☐ |
| **시각화 차트 라이브러리** | (a) recharts (SVG, 가벼움, React-friendly) (b) chart.js (Canvas, 빠름) (c) 직접 SVG | (a) recharts — 5종 차트 다 커버, 번들 ~80KB | ☐ |
| **모니터링 페이지 위치** | (a) `/admin/monitoring` 전역 어드민 (b) 클래스 설정 모달의 새 탭 (c) 둘 다 | (c) — 클래스 운영은 모달, 전사 모니터링은 admin | ☐ |
| **기존 데이터 backfill** | (a) 시도 (b) Phase 4 도입 시점부터 수집, 과거 데이터는 그대로 | (b) — backfill 데이터 신뢰 낮음 | ☐ |
| **UI 자동 새로고침 주기** | 현재 30s polling. 옵션: (a) 유지 (b) 10s (c) socket push로 실시간 | (c) — socket 이벤트로 push, polling은 fallback | ☐ |

---

## 3. 데이터 모델 변경

### 3.1 User 보강 — Presence heartbeat
```prisma
model User {
  ...
  status              UserStatus @default(ONLINE)
  statusUpdatedAt     DateTime?  @map("status_updated_at")
  lastHeartbeatAt     DateTime?  @map("last_heartbeat_at")  // 신규
}
```

- 클라이언트 useSocket이 60s마다 `presence:heartbeat` emit
- 서버 presence-handler가 `lastHeartbeatAt = now()` 갱신
- cron(또는 lazy on read) — `now() - lastHeartbeatAt > 90s` AND `status != OFFLINE` → OFFLINE 강제

### 3.2 통합 ActivitySession 확장
기존 `activity_sessions` 그대로 유지 + `dwell_sessions` 통합 신설:

```prisma
model DwellSession {
  id          String       @id @default(cuid())
  userId      String       @map("user_id")
  classId     String       @map("class_id")
  type        DwellType    // CHAT_CHANNEL | VOICE_CHANNEL | LOUNGE | DM | VIDEO_LECTURE
  targetId    String?      @map("target_id")  // channelId | loungeRoomName | dmChannelId | null(video)
  startedAt   DateTime     @default(now()) @map("started_at")
  endedAt     DateTime?    @map("ended_at")
  metaJson    Json?        @map("meta_json")   // 라운지 입장 좌표 등

  user        User         @relation(fields: [userId], references: [id], onDelete: Cascade)
  class       Class        @relation(fields: [classId], references: [id], onDelete: Cascade)

  @@index([userId, startedAt])
  @@index([classId, type, startedAt])
  @@map("dwell_sessions")
}

enum DwellType {
  CHAT_CHANNEL
  VOICE_CHANNEL
  LOUNGE
  DM
  VIDEO_LECTURE
}
```

기존 `channel_dwell_sessions`는 backfill 안 함. Phase 4 적용 시점 이전 데이터는 그대로 두고, 신규 집계는 `dwell_sessions` 기준.

### 3.3 LoungePosition — 사후 분석용 좌표 샘플
```prisma
model LoungePosition {
  id          String   @id @default(cuid())
  userId      String   @map("user_id")
  classId     String   @map("class_id")
  x           Int
  y           Int
  capturedAt  DateTime @default(now()) @map("captured_at")

  @@index([classId, capturedAt])
  @@index([userId, capturedAt])
  @@map("lounge_positions")
}
```

- 라운지 입장 시 1회 + 30s 간격 마지막 좌표 PATCH (upsert로 마지막 row 유지)
- 보존 7일 (cron으로 30일 전 row 삭제)

---

## 4. Lifecycle Hook 일관성 매트릭스

모든 entry/exit 지점에서 ActivitySession + DwellSession hook 강제. 표는 spec ↔ 구현 1:1 비교 기준.

| Entry/Exit | 트리거 | ActivitySession | DwellSession | 비고 |
|---|---|---|---|---|
| chat:channel:join (TEXT/ANNOUNCEMENT) | socket | open | open(CHAT_CHANNEL) | 기존 OK |
| chat:channels:join-batch (초기 로딩) | socket | open(첫 채널 기준) | open per channel | **신규 hook 필요** |
| chat:channel:join (DM) | socket | open(class=null 허용?) | open(DM) | **DM 정책 결정 필요** |
| chat:channel:join (VOICE) | socket | open | open(VOICE_CHANNEL) | **신규** |
| voice room leave | socket | (유지) | close(VOICE_CHANNEL) | **신규** |
| lounge join (token 발급 → LiveKit connect) | LiveKit webhook `participant_joined` | open | open(LOUNGE) + LoungePosition 입장 좌표 | **신규** |
| lounge leave | LiveKit webhook `participant_left` | (유지) | close(LOUNGE) | **신규** |
| lounge 30s 좌표 샘플 | client 30s setInterval | — | — | **LoungePosition upsert** |
| video lecture join | LiveKit webhook + AuditLog VIDEO_JOIN | (유지) | open(VIDEO_LECTURE) | **DwellSession으로 통합** |
| video lecture leave | webhook | — | close(VIDEO_LECTURE) | 기존 페어 매칭 대체 |
| presence change (ONLINE→IDLE/DND/INVISIBLE) | socket | closeAll | closeAll | 기존 OK |
| socket disconnect (마지막) | socket | closeAll | closeAll | 기존 OK, **DB User.status도 OFFLINE 즉시 set** |
| heartbeat timeout (90s) | cron/lazy | closeAll | closeAll | **신규**, User.status → OFFLINE |

### 4.1 LiveKit webhook 활용
- 라운지·강의 룸은 LiveKit webhook(`participant_joined/left`)로 lifecycle 관리 → 클라이언트 disconnect race 회피
- webhook payload의 `room.name`과 `participant.identity`로 classId·userId 역추적

### 4.2 DM 정책 결정 필요
DM 활동을 클래스 단위로 묶을 수 없음 (DM은 양자간). 옵션:
- (a) DM 활동을 DwellSession에 기록하되 `classId=null` 허용 → 전사 모니터링만 표시
- (b) 양자의 enrollments 교집합 클래스 중 첫 번째에 귀속 (자의적)
- (c) DM은 추적 안 함

권장 (a). 운영자가 "이 사용자가 DM 중" 정도 알 수 있게.

---

## 5. UI / 시각화

### 5.1 차트 라이브러리 — recharts
- 번들 ~80KB gzipped, Tree-shakeable
- SVG 기반, 다크 테마 친화
- 5종 차트 모두 지원: LineChart, BarChart, ScatterChart, custom heatmap(Cell+Rectangle)

### 5.2 시각화 5종

| 차트 | 위치 | 데이터 소스 | 인사이트 |
|---|---|---|---|
| **요일×시간 heatmap (7×24)** | 클래스 활동 리포트 | DwellSession 집계 | 주간 활동 패턴, 강사 스케줄 |
| **일별 시계열 라인** | 활동 리포트 | 일별 누적 활동시간 | 추세, 활동 감소 학생 식별 |
| **채널 popularity bar (수평)** | 활동 리포트 | DwellSession.type별 비중 | 죽은 채널, 인기 트랙 |
| **현재 위치 카드 (실시간 grid)** | 수강생 현황 | DwellSession (endedAt=null) + LoungePosition + User.status | "지금 누가 어디 있나" 한눈 |
| **멤버 timeline (gantt)** | 멤버 상세 패널 | DwellSession 시각 막대 | 출석·이탈 패턴 미시 분석 |

### 5.3 "현재 위치 카드" 상세

수강생 현황 탭을 카드 grid로 재편 (현재는 표). 카드당:
```
┌─ 김학생 ●ONLINE────────────┐
│ 📍 #일반 채널 (45분째)      │
│ 또는                        │
│ 📍 라운지 garden (1시간) ▢  │  ← 라운지면 mini 좌표
│ 또는                        │
│ 📍 강의실 (2시간 33분)       │
│                             │
│ 오늘 누적 4시간 12분         │
│ 마지막 활동 방금             │
└─────────────────────────────┘
```

- 실시간: socket `dwell:update` event로 push
- polling fallback 30s

### 5.4 전사 어드민 모니터링 (`/admin/monitoring`)
- 전 클래스 동접 현황
- 클래스별 활성 사용자 수 시계열
- LiveKit 룸 활성 수 (강의/라운지)
- Alert 임계 (e.g., 동접 0인데 강의 룸 active = 좀비 룸)

---

## 6. 마이그레이션 전략

| 항목 | 전략 |
|---|---|
| 기존 `activity_sessions` | 유지, 그대로 사용 (Phase 1~3 호환) |
| 기존 `channel_dwell_sessions` | 유지, Phase 4 이후 미사용 (legacy 데이터로 보관 → 90일 후 삭제 검토) |
| 신규 `dwell_sessions` | Phase 4 적용 시점부터 수집 |
| User 컬럼 추가 | `lastHeartbeatAt` nullable, 기본 null |
| `lounge_positions` | 신규 테이블 |
| 리포트 API | 기존 endpoint 유지, 응답에 새 필드 추가 (Lounge/Voice/DM 시간) |
| UI | 기존 탭 유지, "현재 위치" + 시각화 차트 신규 추가 |

backfill 안 함. Phase 4 도입 후 30일 누적 후 시각화 정상 의미 도출.

---

## 7. 신규 기능 도입 시 모니터링 체크리스트

새 활동 영역(채널 타입·탭·룸)을 도입할 때 PR review에서 다음 항목 강제:

```
[ ] DwellType enum에 추가했는가
[ ] entry/exit lifecycle hook 등록 (socket handler 또는 LiveKit webhook)
[ ] ActivitySession.openSession 호출 (가능한 entry)
[ ] Presence 영향 정의 (이 활동이 ONLINE 유지 신호인가)
[ ] /api/v1/classes/[id]/activity/report 집계 query에 포함
[ ] "현재 위치 카드" UI에 노출 케이스 추가
[ ] E2E test: 입장 → DB DwellSession row 생성 → 이탈 → endedAt 채워짐
[ ] Spec/Plan에 모니터링 섹션 명시
```

CLAUDE.md "Forbidden / Required" 섹션과 `docs/superpowers/checklists/` 에 추가.

---

## 8. 성공 지표 / DoD

| 항목 | 목표 |
|---|---|
| 미접속자 ONLINE 표시 | 0% (heartbeat timeout으로 90s 내 OFFLINE 전환) |
| 라운지/음성/DM 활동 리포트 누락 | 0건 (DwellSession에 type별 row 존재 확인) |
| 라운지 좌표 사후 조회 | 입장 좌표 + 30s 샘플 last_position 가능 |
| 시각화 5종 노출 | 모두 적용, 클래스 활동 리포트에서 30일 데이터 의미 확인 |
| 신규 기능 도입 누락 방지 | CLAUDE.md 체크리스트 + 1회 이상 PR review 적용 |

---

## 9. Phase 분할

| Phase | 범위 | 출시 우선순위 |
|---|---|---|
| **4a (정확성)** | Presence heartbeat, DwellSession 신설, lifecycle hook 매트릭스 완성, LiveKit webhook 활용, orphan cleanup 주기화 | **1순위** — 데이터 신뢰 회복 |
| **4b (시각화)** | recharts 도입, 시각화 5종, "현재 위치 카드", `/admin/monitoring` | 2순위 |
| **4c (가이드)** | 모니터링 체크리스트 CLAUDE.md/PR template 반영 | 3순위, 4a/4b 적용 후 |

각 phase 별도 plan 문서로.

---

## 10. 비범위 (이번 spec 제외)

- 알림 (3일 무활동 push/Slack) — 별도 트랙
- attendance 자동 마킹 — 별도 트랙
- 다중 인스턴스(Redis-share onlineUsers) — Phase 5, 부하 증가 시 도입
- 데이터 export 자동화 (현재 CSV 다운로드 충분)
- 학생 본인이 보는 자기 활동 리포트 — 별도 spec

---

## 11. Open Questions

1. DwellSession `classId=null` (DM 전용) 허용 vs DM 전용 별도 테이블?
2. LoungePosition 좌표 샘플 주기 30s 적정? (10s = 시각화 정밀, 부하 ↑)
3. "현재 위치 카드" 다른 클래스 활동(예: 다른 클래스의 라운지)도 표시? 또는 현재 클래스 한정?
4. 어드민 모니터링 페이지 권한 — globalRole=ADMIN만? 또는 클래스 매니저도?
5. heartbeat 60s가 너무 잦으면 모바일 배터리 영향 — 90s/120s 고려?

---

검토 후 결정 항목(§2 표) 채우고 plan 작성으로 넘어감.
