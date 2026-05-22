# Admin 부하 테스트 패널 — 설계

> **상태**: 설계 1차안 (검토 대기)
> **작성일**: 2026-05-21
> **연관 문서**:
> - `docs/runbook/loadtest-generator-vm.md` (기존 generator VM 셋업 가이드)
> - `infra/terraform-loadtest/main.tf` (기존 1대 declarative)

---

## 1. 목적

운영자가 admin 패널에서 **클래스/음성채널 + 인원 + 지속시간 + 실행 봇**을 직접 입력해 부하 테스트를 트리거하고, 진행 상황·잔여 capacity를 한 화면에서 보게 한다. SSH로 generator VM에 들어가 셸 스크립트를 수동 실행하던 현재 방식의 운영자 부담을 제거한다.

## 2. 범위 (1차)

| 시나리오 | 룸 이름 컨벤션 | 필수 publish | 옵션 |
|---|---|---|---|
| 강의실 (video) | `class-{classId}` | video + audio | — |
| 음성채널 (voice) | `voice-{channelId}` | audio | **카메라 ON 체크박스** (켜면 video도 publish) |

**범위 외**: 라운지 시나리오 — 운영 리드 결정에 따라 본 패널에서 제외.

## 3. 봇 fleet (4대, 모두 OCI A1.Flex 16 OCPU / 32 GB)

| 호스트명 | Public IP | 비고 |
|---|---|---|
| loadtest-1 | 130.162.141.243 | 기존, terraform-loadtest/main.tf로 관리 중 |
| loadtest-2 | 217.142.146.128 | 신규 |
| loadtest-3 | 132.145.85.248 | 신규 |
| loadtest-4 | 193.122.99.124 | 신규 |

- **봇당 capacity cap**: 350 publishers (스펙 16 OCPU 기준 안전 cap; runbook §11 1000 publisher 1대 가능하지만 마진 확보)
- **총 fleet capacity**: 1400 publishers
- 모두 같은 VCN (campfire-vcn). admin → agent 통신은 **public IP**로 (필요 시 OCI security list에서 web-1 source IP만 허용 ingress 추가; 단기엔 bearer token 인증으로 충분)
- terraform 갱신 — 신규 3대는 console 또는 ad-hoc terraform으로 띄운 상태. `infra/terraform-loadtest/main.tf`를 `count = 4` + locals로 재구성하는 작업은 본 작업 범위에 포함 (state import 필요)

## 4. 아키텍처

```
┌──────────────────────────────────────────────────────┐
│ Admin (Next.js /admin)                                │
│   /load-test                                          │
│     ├─ 봇 카드 4개 (idle / running / 잔여 cap)        │
│     ├─ 새 테스트 폼                                    │
│     └─ 진행 중 테스트 목록 (Stop)                      │
└─────────────────┬────────────────────────────────────┘
                  │ Admin API (apps/admin/src/app/api/v1/admin/loadtest/*)
                  │   ├─ GET  /bots               — 봇 목록 + 상태
                  │   ├─ POST /jobs               — 신규 job 생성
                  │   ├─ GET  /jobs               — 진행 중·최근 완료 job
                  │   └─ DELETE /jobs/:id         — 실행 중지
                  │
                  │ HTTPS (bearer token; 운영 VCN public IP)
                  │ Authorization: Bearer ${LOADTEST_AGENT_SECRET}
                  ▼
        ┌─────────────────────────────────────┐
        │ loadtest-agent (×4)                  │
        │   Node 20 HTTP daemon, port 8080     │
        │   systemd unit: loadtest-agent.service│
        │   엔드포인트:                          │
        │     POST /jobs   — fork lk perf load-test
        │     GET  /status — { runningJobs, capacity, hostStats }
        │     DELETE /jobs/:id — SIGTERM → SIGKILL
        │     GET  /jobs/:id/log — tail logfile
        └─────────────────────────────────────┘
```

### 4-1. 통신 인증

- 단일 공유 시크릿 `LOADTEST_AGENT_SECRET` — admin 컨테이너 env, generator VM `.env.loadtest-agent`에 동일 값. 24-byte random.
- 모든 agent 엔드포인트는 `Authorization: Bearer ${LOADTEST_AGENT_SECRET}` 필요 — 실패 시 401.
- **1차 범위**: bearer token만으로 인증. agent는 운영 부하 테스트용이라 외부 공격면 노출 위험은 낮음.
- **향후 작업** (§15에 등재): OCI security list ingress 제한으로 web-1 source IP만 8080 포트 접근 허용 (방어 심층화). 운영 부담 안정화 후 진행.

### 4-2. 봇 레지스트리

DB 테이블로 관리. 봇 추가 시 코드 변경 없이 seed/admin UI로 등록 가능.

## 5. 데이터 모델 (Prisma 추가)

```prisma
model LoadtestBot {
  id           String   @id                                  // 'loadtest-1' .. 'loadtest-4'
  name         String                                        // 'loadtest-1 (기존)' 같은 displayname
  publicIp     String   @map("public_ip")                    // '130.162.141.243'
  privateIp    String?  @map("private_ip")
  agentPort    Int      @default(8080) @map("agent_port")
  capacityMax  Int      @default(350) @map("capacity_max")
  enabled      Boolean  @default(true)
  notes        String?  @db.Text
  createdAt    DateTime @default(now()) @map("created_at")
  updatedAt    DateTime @updatedAt @map("updated_at")

  jobs         LoadtestJob[]

  @@map("loadtest_bots")
}

enum LoadtestJobKind {
  CLASSROOM
  VOICE
}

enum LoadtestJobStatus {
  PENDING       // admin이 POST /jobs 직후
  RUNNING       // agent가 fork 성공
  COMPLETED     // duration 만료 후 정상 종료
  FAILED        // agent 응답 실패 또는 lk 비정상 종료
  STOPPED       // 사용자가 중단
}

model LoadtestJob {
  id                String              @id @default(cuid())
  botId             String              @map("bot_id")
  kind              LoadtestJobKind
  targetId          String              @map("target_id")   // classId 또는 voiceChannelId
  roomName          String              @map("room_name")   // 'class-loadtest-1' 또는 'voice-xxx'
  publisherCount    Int                 @map("publisher_count")
  videoEnabled      Boolean             @default(true) @map("video_enabled")
  durationSec       Int                 @map("duration_sec")
  status            LoadtestJobStatus   @default(PENDING)
  startedAt         DateTime?           @map("started_at")
  endedAt           DateTime?           @map("ended_at")
  agentPid          Int?                @map("agent_pid")    // agent가 fork한 lk 프로세스 PID (참고용)
  errorMessage      String?             @map("error_message") @db.Text
  createdBy         String              @map("created_by")   // userId
  createdAt         DateTime            @default(now()) @map("created_at")
  updatedAt         DateTime            @updatedAt @map("updated_at")

  bot               LoadtestBot         @relation(fields: [botId], references: [id])

  @@index([botId, status])
  @@index([createdAt])
  @@map("loadtest_jobs")
}
```

**잔여 capacity 계산** (DB 측):
```sql
SELECT bot.id, bot.capacity_max - COALESCE(SUM(j.publisher_count), 0) AS remaining
FROM loadtest_bots bot
LEFT JOIN loadtest_jobs j ON j.bot_id = bot.id AND j.status = 'RUNNING'
WHERE bot.enabled
GROUP BY bot.id;
```

## 6. Agent 데몬 사양 (`loadtest-agent`)

### 6-1. 런타임

- Node 20 LTS (ARM64). generator VM Ubuntu 22.04에 `nvm install 20`.
- 의존: 표준 라이브러리만. `child_process.spawn`으로 `lk` fork. http 모듈로 서버.
- 코드 위치: `infra/loadtest/agent/` (모노레포에 포함, generator VM에는 scp 또는 git pull)
- 단일 파일 가능 — 200~300줄.

### 6-2. systemd unit

`/etc/systemd/system/loadtest-agent.service`:

```
[Unit]
Description=Campfire loadtest agent
After=network-online.target

[Service]
Type=simple
User=ubuntu
WorkingDirectory=/home/ubuntu/loadtest/agent
EnvironmentFile=/home/ubuntu/loadtest/.env.loadtest-agent
ExecStart=/home/ubuntu/.nvm/versions/node/v20/bin/node /home/ubuntu/loadtest/agent/server.mjs
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

### 6-3. `.env.loadtest-agent`

```
PORT=8080
AGENT_SECRET=<24-byte random, admin과 동일>
LIVEKIT_URL=wss://152.70.246.166/livekit/
LIVEKIT_API_KEY=campfire_xxx
LIVEKIT_API_SECRET=xxx
LK_BIN=/usr/local/bin/lk
LOG_DIR=/home/ubuntu/loadtest/logs
```

### 6-4. HTTP 엔드포인트

**POST `/jobs`**
```json
// 요청
{
  "id": "ckl3...",        // admin이 생성한 cuid (멱등 키)
  "kind": "CLASSROOM" | "VOICE",
  "roomName": "class-loadtest-1",
  "publisherCount": 50,
  "videoEnabled": true,
  "durationSec": 600
}

// 응답 (200)
{ "status": "started", "pid": 12345, "logPath": "/home/ubuntu/loadtest/logs/ckl3.log" }
// 또는 (409) {"error":"capacity_exceeded","remaining":150}
```

agent 내부 처리:
1. 멱등 키(id) 중복 시 기존 job 정보 반환
2. 현재 running pid들의 publisherCount 합 + 신규 요청 합 ≤ capacityMax 검증 → 초과 시 409
3. `lk perf load-test --room {roomName} --video-publishers {N or 0} --audio-publishers {N} --subscribers 0 --duration {durationSec}s --num-per-second 10` fork
4. stdout/stderr → `logs/{id}.log` redirect
5. pid·시작 시각 메모리(`runningJobs` Map)에 기록
6. child exit 핸들러: status를 결과(COMPLETED/FAILED)로 갱신 + admin에 webhook (선택; 1차에선 polling으로 충분)

**GET `/status`**
```json
{
  "botId": "loadtest-1",
  "capacityMax": 350,
  "runningJobs": [
    { "id": "ckl3...", "roomName": "class-loadtest-1", "publisherCount": 50,
      "startedAt": "2026-05-21T10:00:00Z", "elapsedSec": 120 }
  ],
  "remainingCapacity": 300,
  "host": { "loadAvg1": 0.7, "memUsedMb": 4200 }
}
```

**DELETE `/jobs/:id`**
- 해당 pid에 SIGTERM 5초 후 SIGKILL. logfile은 보존.

**GET `/jobs/:id/log?tail=200`**
- 로그 마지막 N줄 반환 (text/plain). 1차에선 polling 형 tail; SSE는 향후.

### 6-5. 동시 실행 정책

- 같은 봇에서 같은 roomName으로 동시 job 허용 (운영자 책임). 단 capacity는 봇 총합 기준 강제.
- 같은 룸에 여러 봇이 들어가는 패턴(예: 봇1에 200명 + 봇2에 200명 같은 room) — 1차에선 unblock, 로그로만 경고.

## 7. Admin API 엔드포인트

**위치**: `apps/admin/src/app/api/v1/admin/loadtest/`

| 메서드 | 경로 | 동작 |
|---|---|---|
| GET | `/bots` | `LoadtestBot` 전체 + 각 봇에 GET `/status` 호출해 실시간 remaining·runningJobs 머지 (Promise.allSettled, 5초 cache) |
| GET | `/jobs?status=RUNNING&limit=50` | DB `LoadtestJob` 목록 |
| POST | `/jobs` | 검증 → DB insert(status=PENDING) → agent POST /jobs → status=RUNNING/FAILED 업데이트 |
| DELETE | `/jobs/:id` | 권한 확인 → agent DELETE /jobs/:id → DB status=STOPPED |
| GET | `/jobs/:id/log` | agent GET /jobs/:id/log proxy |
| GET | `/targets?kind=CLASSROOM\|VOICE` | 타겟 후보 목록 (Class 또는 Channel where type=VOICE) — `loadtest-` prefix 또는 별 플래그로 필터 |

전부 NextAuth 세션 + `session.user.role === 'ADMIN'` 게이트.

### 7-1. 입력 검증 (POST /jobs)

```ts
const Schema = z.object({
  botId: z.string().min(1),
  kind: z.enum(['CLASSROOM', 'VOICE']),
  targetId: z.string().min(1),
  publisherCount: z.number().int().min(1).max(350),
  videoEnabled: z.boolean(),
  durationMin: z.number().int().min(1).max(120),
});
```

서버 측 추가 검증:
1. `LoadtestBot.enabled = true` 여부
2. 해당 봇 잔여 capacity ≥ publisherCount (DB + agent 양쪽 확인)
3. kind=CLASSROOM이면 `Class` 존재 + 룸명 `class-${targetId}`. kind=VOICE면 `Channel` where id=targetId AND type=VOICE → 룸명 `voice-${targetId}`. (camera ON은 audio-publishers + video-publishers 모두 N, OFF면 video=0)
4. videoEnabled — kind=CLASSROOM이면 강제 true, kind=VOICE면 사용자 입력 그대로

## 8. Admin UI

### 8-1. 사이드바

```ts
// AdminSidebar.tsx NAV_ITEMS에 추가:
{ id: 'load-test', label: '부하 테스트', href: '/load-test', icon: FlaskConical, badge: 0 }
```

`server-health` 아래에 위치 (관측·검증 도구 인접). lucide 아이콘: `FlaskConical`.

### 8-2. 페이지 `/load-test`

레이아웃 (3섹션, 세로):

```
┌─ 봇 현황 ──────────────────────────────────────────────┐
│  [loadtest-1] idle    잔여 350/350    [enable toggle] │
│  [loadtest-2] running 잔여 150/350    [enable toggle] │
│  [loadtest-3] idle    잔여 350/350    [enable toggle] │
│  [loadtest-4] idle    잔여 350/350    [enable toggle] │
└────────────────────────────────────────────────────────┘

┌─ 새 테스트 ────────────────────────────────────────────┐
│  시나리오: [◉ 강의실  ◯ 음성채널]                       │
│  타겟:     [class-loadtest-1 ▼]                        │
│  카메라:   (강의실은 자동 ON, 음성채널일 때만 ☐ 표시)   │
│  인원:     [  50  ] 명                                  │
│  지속시간: [  10  ] 분                                  │
│  실행 봇:  [◉ loadtest-1] [◯ loadtest-2 (150 잔여)] ... │
│                                                         │
│            [ 테스트 시작 ]                              │
└────────────────────────────────────────────────────────┘

┌─ 진행 중 ─────────────────────────────────────────────┐
│  Bot         | Room               | N   | 경과   | 상태  │
│  loadtest-2  | class-loadtest-1   | 200 | 02:35  | RUNNING [Stop] [로그] │
│  ...                                                    │
└────────────────────────────────────────────────────────┘

┌─ 최근 완료 (마지막 20개) ──────────────────────────────┐
│  Bot         | Room               | N   | 시작   | 종료  | 상태       │
│  loadtest-1  | voice-loadtest-1   | 100 | 09:30  | 09:40  | COMPLETED │
│  ...                                                                  │
└──────────────────────────────────────────────────────────────────────┘
```

### 8-3. 컴포넌트 분해 (`apps/admin/src/app/load-test/`)

- `page.tsx` — 서버 컴포넌트, 초기 fetch (`bots`, `runningJobs`, `recentJobs`, `targets`).
- `_components/BotFleetCard.tsx` — 봇 카드 (5초 polling).
- `_components/NewTestForm.tsx` — 폼 + zod 검증 + 봇 잔여 cap 빨강 로직.
  - `inputErrorClass = remainingForSelectedBot < publisherCount ? 'border-red-500' : ''`
  - 메시지: `"선택한 봇 잔여 cap 부족 (현재 잔여 ${remaining}명)"`
- `_components/RunningJobsTable.tsx` — 진행 중 테이블 + Stop 버튼 + 로그 모달.
- `_components/RecentJobsTable.tsx` — 최근 완료 테이블.
- `_lib.ts` — 시간 포맷, lucide 아이콘 매핑, kind→룸명 합성 helper.
- `_lib.test.ts` — 룸명 합성·잔여 cap 계산 단위 테스트.

### 8-4. 데이터 fetching 패턴

- 초기 로드: 서버 컴포넌트 `fetch('/api/v1/admin/loadtest/bots')` + `... /jobs?status=RUNNING`.
- 실시간: client 컴포넌트에서 `useEffect` polling (5초 간격, `setInterval`). SWR/TanStack Query 도입은 별 sprint.

## 9. 타겟 후보 seed

### 9-1. 강의실 — 기존 `prisma/seed-loadtest-classes.ts` 재사용
- 이미 `loadtest-1` ~ `loadtest-N` 생성 + 운영자 enrollment(MANAGER) 등록.

### 9-2. 음성채널 — 신규 `prisma/seed-loadtest-voice-channels.ts`
- `Channel` 모델에 `type=VOICE`, ID = `voice-loadtest-1` ~ `voice-loadtest-N`.
- 어느 classId에 묶을지는 운영자 클래스 1개(예: `loadtest-1`)에 일괄 묶기. ChannelMember에 운영자 등록.
- 멱등 (upsert).

### 9-3. Admin /targets 엔드포인트
- 강의실: `Class.findMany({ where: { id: { startsWith: 'loadtest-' } } })`
- 음성채널: `Channel.findMany({ where: { type: 'VOICE', id: { startsWith: 'voice-loadtest-' } } })`
- 실 운영 클래스/채널은 노출 안 함 (실수 방지).

## 10. 봇 레지스트리 seed (`prisma/seed-loadtest-bots.ts`)

`infra/loadtest/agent/`와 짝으로:

```ts
const BOTS = [
  { id: 'loadtest-1', name: 'loadtest-1 (기존)', publicIp: '130.162.141.243' },
  { id: 'loadtest-2', name: 'loadtest-2',      publicIp: '217.142.146.128' },
  { id: 'loadtest-3', name: 'loadtest-3',      publicIp: '132.145.85.248'  },
  { id: 'loadtest-4', name: 'loadtest-4',      publicIp: '193.122.99.124'  },
];
// upsert with capacityMax=350, enabled=true
```

## 11. 운영 환경 변수

**admin (`apps/admin`)**:
- `LOADTEST_AGENT_SECRET` — agent와 동일 값. 누락 시 admin 라우트 503 + "agent secret unconfigured" 명확 에러.

**generator VM (4대 모두)**:
- `/home/ubuntu/loadtest/.env.loadtest-agent` — §6-3 참조.

## 12. 보안·금지 영역 체크

CONSTITUTION §1.2 Review Gate 영역과 비교:

- ✅ **Prisma migrations** — LoadtestBot/LoadtestJob **신규 테이블 추가**. CONSTITUTION §1.2 **Tier 2 (비파괴적 — 자율 진행 가능)** 분류. 컬럼 삭제·타입 변경·데이터 이동 없음. ESCALATION 작성 불필요. WORKLOG에는 기록.
- ✅ NextAuth core — 미수정 (기존 `globalRole === 'ADMIN'` 게이트만 재사용)
- ✅ Socket.io room/event — 미수정
- ✅ LiveKit token/webhook — 미수정 (admin이 직접 token 발급 안 함, agent가 `lk perf` 호출하면 `LIVEKIT_API_KEY/SECRET`로 클라이언트 측 토큰 자동 생성)
- ✅ .env — 운영 .env 미수정. 신규 키 `LOADTEST_AGENT_SECRET` 추가만 환경별로 배포 시 작업.
- ✅ deploy.sh — 미수정

## 13. 단계별 작업 (구현 순서)

작업 단위 — 본 spec 승인 후 별 plan 문서로 분해.

1. **Phase A — Agent 단독 동작**: `infra/loadtest/agent/server.mjs` + systemd unit 작성. **기존 1대(loadtest-1)에 배포**해 curl로 POST /jobs / GET /status / DELETE /jobs/:id 검증.
2. **Phase B — Prisma 스키마 + seed**: `LoadtestBot`, `LoadtestJob` 모델 + 마이그레이션 + `seed-loadtest-bots.ts` + `seed-loadtest-voice-channels.ts`.
3. **Phase C — Admin API**: `/api/v1/admin/loadtest/{bots,jobs,targets}` 엔드포인트 + zod 검증 + agent 호출 + Vitest 단위 테스트.
4. **Phase D — Admin UI**: `/load-test` 페이지 + 사이드바 항목 + 컴포넌트 4종 + 5초 polling + 빨강 cap 경고.
5. **Phase E — 나머지 봇 3대 agent 배포**: loadtest-2/3/4에 동일 systemd unit 배포. seed에서 enabled=true.
6. **Phase F — terraform-loadtest 갱신**: `count = 4` 또는 4개 별 resource 블록. state import. (선택, 봇 수동 프로비저닝 상태 정리용)
7. **Phase G — Playwright E2E**: admin 로그인 → 폼 입력 → 빨강 경고 → 봇 변경 → 실행 → 진행 중 표시 → Stop → 종료 확인.

각 phase 종료마다 `pnpm verify` 통과 + 해당 도메인 audit script 검증.

## 14. Definition of Done

- `pnpm verify` exit 0
- Admin UI에서 4개 봇 표시 + 실시간 잔여 cap 표시
- 강의실/음성채널 시나리오 폼 입력 → 실제 봇에서 `lk perf` fork → LiveKit 대시보드(Grafana)에 publisher 증가 관찰
- 인원 input > 봇 잔여 cap → 빨강 border + 메시지 + 제출 버튼 disabled
- Stop 버튼 → 봇 프로세스 SIGTERM → 30초 내 LiveKit 룸 정리 확인
- 음성채널 카메라 ON 토글 → agent 명령에 `--video-publishers N` 포함 확인 (로그 검증)
- 음성채널 카메라 OFF → `--video-publishers 0 --audio-publishers N` 확인
- LoadtestJob 레코드 status 전이 (PENDING → RUNNING → COMPLETED 또는 STOPPED) 정확
- Vitest 단위 테스트: 룸명 합성, 잔여 cap 계산, agent 클라이언트 mock 응답 처리, 권한 거부 (non-ADMIN)
- 라운지 시나리오는 UI에 노출되지 않음 (강의실/음성채널 2종만 표시)

## 15. 향후 작업 (별 sprint)

- **agent 네트워크 보안 강화** — OCI security list에서 web-1 source IP만 8080 포트 ingress 허용. 현재는 모든 source 허용 + bearer token만 — public IP 노출 면적 줄이는 후속 작업. 트리거 조건: 운영 부담 안정화(2026 Q3 추정) 또는 봇 fleet 5대 이상 확장 시.
- 24h soak 테스트 시작·중지 UI
- 다중 봇 자동 분산 ("1400명 한꺼번에 분배" 같은 매크로)
- 로그 SSE stream
- Grafana annotation 자동 마킹 (현재 셸 스크립트는 함, agent에도 옮길 것)
- agent ↔ admin webhook (job 완료 시 push) — 현재는 polling으로 충분
- 봇 자체 헬스 모니터링 (load·mem·disk) admin 상시 표시 — 현재는 server-health 페이지에 위임 가능
