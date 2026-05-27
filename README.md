<div align="center">

# 🏕️ Campfire

**멋쟁이사자처럼 내부 비대면 교육 운영 통합 플랫폼**

채팅 · 강의(화상) · 라운지(spatial audio) · 녹화 · 자동 메시지 · 활동 추적 — 단일 코드베이스 · 단일 데이터 모델 · 단일 인증.

[![Phase](https://img.shields.io/badge/Phase-2_Beta-orange)](./ROADMAP.md)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue)](./LICENSE)
[![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=nextdotjs)](https://nextjs.org)
[![LiveKit](https://img.shields.io/badge/LiveKit-Selfhost-red?logo=livekit)](https://livekit.io)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791?logo=postgresql&logoColor=white)](https://postgresql.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://typescriptlang.org)

</div>

---

## 한 줄 요약

기존 **Jitsi + Rocket.Chat** 조합의 운영 부담(JVB 다중 인스턴스 ops·Rocket.Chat 커스터마이징 재이식 비용·라이선스 matrix)을 **자체 구축**으로 해소한 학원 교육 플랫폼.

| 항목 | 값 |
|---|---|
| 동시 운영 클래스 (피크) | **10개** |
| 클래스당 인원 | **50~100명** |
| 피크 동접 | **500~1,000명** (여유 1,200) |
| 운영 인프라 | OCI — app host (A1.Flex **8 OCPU/48 GB**, web×2) + **managed PostgreSQL (HA 2노드)** + livekit (16 OCPU/64 GB) + egress (24 OCPU/32 GB) |
| 현재 단계 | **Phase 2 Beta** → 1,000 동접 production 준비(DB HA 분리·앱 스케일업·알림 연동 완료, 2026-05) |

---

## ✨ 핵심 기능

### 💬 채팅
Socket.io + Redis Adapter cluster, PostgreSQL 영구 보존. Discord형 채널 구조.
- 채널 타입 5종 (TEXT / ANNOUNCEMENT / DM / VOICE / PRIVATE)
- 멘션 (`@user`, `@role`, `@channel`) · 스레드 · 이모지 반응 · FTS 검색 · 핀 메시지
- OCI Object Storage 첨부 (Presigned URL)
- per-class **자동 메시지 봇** (node-cron + AutoMessage 스케줄러, in-memory 즉시 sync)

### 🎥 강의 (화상)
LiveKit 셀프호스팅 SFU + `@livekit/components-react`. `mode='pip'`로 탭 전환해도 연결 유지.
- 화면 공유 (모든 참가자 허용 — ADR-006)
- 손들기 · 손짓 reaction · 메가폰
- **권한자 도구** — 메가폰 / 조감 grid (7열 전체 카메라) / 녹화
- **녹화** — LiveKit Egress 별도 호스트, OCI Object Storage 저장
- **Activity Tracking** Phase 1~3.1 — Auto-IDLE, ChannelDwellSession, 기간별 리포트 + CSV

### 🏖️ 라운지 (spatial audio) — *현재 진입점 비활성*
> 운영 판단으로 진입점(설정 탭·어드민 nav)을 비활성화한 상태(컴포넌트·백엔드 코드는 보존, `docs/lounge-disabled.md`). 아래는 구현된 기능.

조별 활동용 MMORPG형 spatial 라운지. Canvas 2D + Web Audio + Kenney CC0 자산.
- **공간 음성/비디오** — PannerNode (desktop) / GainNode (mobile) + 거리 hysteresis + 0.5s debounce
- **위치 동기화** — LiveKit DataChannel LOSSY 100ms broadcast, 클라이언트 linear interpolation 60fps
- **EarshotRadius** — 본인 주변 청취 반경 반투명 원 표시
- **권한자 도구** — 메가폰 / 조감 grid / 영역 청취 (drag) / viewport zoom out / 맵 커스텀 업로드
- **모든 권한 클릭-walk** — 모바일 학생 주요 이동 수단 (350 px/sec 점진 이동)
- **MMORPG 채팅** — 캐릭터 위 말풍선 5초 + 좌하단 로그 박스 + DB 영구 (30일) + Admin 페이지
- **강의 ↔ 라운지 상호 배타** (양방향 가드 + PiP pill 탭 전환 유지)

### 🛡️ 운영 안전망
- **30일 cleanup cron** (라운지 채팅, KST 03:00 매일)
- **DataChannel spoofing 가드** — 수신 측 `participant.identity` 강제 override
- **권한자 도구 AuditLog** — LOUNGE_WALK_* / LOUNGE_MEGAPHONE_* / LOUNGE_AREA_LISTEN_* / RECORDING_*
- **Prometheus + Grafana 대시보드 2개** (campfire-overview, livekit-cluster)
- **AlertManager → Slack `#campfire-alerts`** (critical/warning) — 알림 룰 ~20개(SFU CPU·packet drop·**HostDown·DiskSpaceLow·RedisDown** 등)
- **DB 고가용성** — OCI managed PostgreSQL HA(primary+standby, 자동 페일오버) + PgBouncer 풀러, 자동 백업/PITR
- **앱 티어 스케일업** — 8 OCPU + web×2 (1,000 동접 connect 부하 0% 실패 실측)
- **LoadTest 시나리오 A~F** — 500명 강의 packet loss <0.2%, web 1,000 동접(k6) 검증
- **LiveKit Multi-node 사전 준비** — Terraform `count` 상향 + nginx upstream + Runbook (~30분 절차)

---

## 🏗️ 아키텍처

```mermaid
graph TD
    User["사용자 브라우저"] -->|"HTTPS 443 (campfire.likelion.net)"| nginx
    subgraph web["app host — A1.Flex 8 OCPU / 48 GB"]
        nginx["nginx reverse proxy"]
        webapp["campfire-web ×2 (Next.js) :3000"]
        api["campfire-api (Socket.io) :3001"]
        admin["campfire-admin :3002"]
        pgb["PgBouncer (transaction)"]
        redis["Redis 7 (AOF)"]
        prom["Prometheus + Grafana + Loki + AlertManager"]
    end
    subgraph db["OCI managed PostgreSQL (HA)"]
        pg["primary + standby"]
    end
    subgraph lk["livekit-1 — 16 OCPU / 64 GB"]
        livekit["LiveKit SFU :7880"]
    end
    subgraph egress["egress-1 — 24 OCPU / 32 GB"]
        egw["LiveKit Egress Worker"]
    end
    nginx -->|"DNS LB"| webapp
    nginx --> api
    nginx --> admin
    nginx -->|proxy /livekit/| livekit
    webapp --- pgb
    api --- pgb
    pgb -->|"TLS verify-full"| pg
    webapp --- redis
    api --- redis
    livekit -->|webhook| nginx
    egw -->|Redis queue| redis
    egw -->|업로드| oci[("OCI Object Storage")]
    prom -.->|alerts| slack(["Slack #campfire-alerts"])
```

---

## 🧱 기술 스택

<table>
<tr>
<td><b>Frontend</b></td>
<td>
  Next.js 15 App Router · TypeScript strict · Zustand · Tailwind CSS · shadcn/ui
</td>
</tr>
<tr>
<td><b>Backend</b></td>
<td>
  Next.js API Routes (apps/web) · Fastify (apps/api: Socket.io, cron) · NextAuth v5 (JWT)
</td>
</tr>
<tr>
<td><b>Realtime</b></td>
<td>
  Socket.io 4.x + Redis Adapter (chat) · LiveKit selfhost SFU (video, lounge)
</td>
</tr>
<tr>
<td><b>Data</b></td>
<td>
  OCI managed PostgreSQL 16 (HA) · PgBouncer · Prisma 6.x · Redis 7 · OCI Object Storage
</td>
</tr>
<tr>
<td><b>Observability</b></td>
<td>
  Prometheus · Grafana · Loki + Promtail · AlertManager · node-exporter · cAdvisor
</td>
</tr>
<tr>
<td><b>Infrastructure</b></td>
<td>
  OCI A1.Flex (ARM) · Terraform · Docker Compose · nginx · cloud-init
</td>
</tr>
<tr>
<td><b>Tooling</b></td>
<td>
  Turborepo · pnpm workspace · ESLint · Vitest · Playwright · k6 · lk perf load-test
</td>
</tr>
</table>

---

## 📁 디렉토리 구조

```
campfire/
├── apps/
│   ├── web/              Next.js 15 (frontend + API Routes)
│   │   └── src/features/
│   │       ├── chat/     채팅 (Socket.io 통합)
│   │       ├── video/    강의 탭 (LiveKitRoom)
│   │       └── lounge/   라운지 (Canvas 2D + spatial audio)
│   ├── api/              Fastify (Socket.io + cron + Prometheus exporter)
│   ├── admin/            Next.js Admin Dashboard (별도 nginx path)
│   └── desktop/          Electron 데스크톱 (Phase A~I, DRAFT)
├── packages/
│   ├── shared/           공유 타입 · 이벤트 계약 · 권한 헬퍼
│   ├── ui/               shadcn/ui 기반 공유 컴포넌트
│   ├── tsconfig/         공유 tsconfig
│   └── eslint-config/    공유 ESLint 설정
├── prisma/
│   ├── schema.prisma     단일 schema (모든 도메인)
│   └── migrations/       순방향 SQL 마이그레이션
├── infra/
│   ├── terraform/        OCI 인프라 (web/livekit/egress·managed PG·VCN·원격 state)
│   │                     ※ 단일 소스를 likelion-campus/axp-infra-terraform로 이관 중
│   ├── docker/           Docker Compose · LiveKit · Egress config
│   ├── nginx/            reverse proxy + LiveKit upstream
│   ├── prometheus/       scrape config + alert rules (~20개)
│   ├── grafana/          provisioning + dashboards (overview, livekit-cluster)
│   ├── loadtest/         lk perf 시나리오 A~E + k6 web 시나리오
│   ├── deploy.sh         단일 배포 스크립트
│   └── scripts/          health-check 등
└── docs/
    ├── adr/              아키텍처 결정 기록 (ADR 001~009)
    ├── runbook/          노드 추가 절차 등
    └── superpowers/      AI 자율 개발 — specs/, plans/
```

---

## 🚀 개발 셋업

### 사전 요구사항

```bash
node ≥ 20    # nvm use 권장
pnpm ≥ 9
docker compose  # 로컬 Postgres·Redis
```

### 로컬 부팅

```bash
# 1. 클론 + 의존성
git clone https://github.com/likelion-campus/campfire.git
cd campfire
pnpm install

# 2. 로컬 Postgres + Redis
docker compose -f infra/docker/docker-compose.dev.yml up -d

# 3. Prisma 마이그레이션 + seed
pnpm prisma migrate dev
pnpm tsx prisma/seed.ts

# 4. 개발 서버
pnpm dev                  # web + api + admin 동시 (turbo)

# 5. 접속
open http://localhost:3000
```

### 주요 명령어

| 명령 | 설명 |
|---|---|
| `pnpm dev` | 모든 앱 dev mode |
| `pnpm lint` | 모든 패키지 ESLint |
| `pnpm typecheck` | 모든 패키지 `tsc --noEmit` |
| `pnpm test` | 모든 패키지 vitest |
| `pnpm verify` | lint + typecheck + test 일괄 |
| `pnpm build` | 모든 패키지 build |
| `pnpm --filter @campfire/web exec prisma studio` | DB GUI |

---

## 🚢 운영 / 배포

### 단일 배포 스크립트

```bash
# 로컬에서 직접 실행 — rsync + docker build + migrate + health check
bash infra/deploy.sh <SERVER_IP>
```

`deploy.sh`가 처리하는 단계:
1. cloud-init 완료 확인
2. 소스 rsync (`.git`/`.env`/`node_modules` 제외)
3. `.env` 자동 생성 (없으면)
4. nginx.conf의 `__LIVEKIT_PRIVATE_IP(S)__` 자동 치환
5. 로컬 빌드 → **OCI-layout rsync 델타 전송**(바뀐 layer만) → `docker load` + `up -d`
6. `prisma migrate deploy` (managed PG에 `DIRECT_URL` 직결)
7. health check (컨테이너·엔드포인트·migration drift 검사)
8. 디스크 정리 (build cache 3일+ / dangling images)

### LiveKit 노드 추가 (~30분)

```bash
# infra/terraform/terraform.tfvars
livekit_host_count = 2  # 1 → 2

terraform apply
# .env LIVEKIT_PRIVATE_IPS=10.0.1.188,<NEW_IP>
bash infra/deploy.sh <WEB_IP>
```

상세: [`docs/runbook/livekit-add-node.md`](./docs/runbook/livekit-add-node.md)

### 부하 테스트

```bash
cd infra/loadtest
source .env.loadtest
./livekit-load-b-200p.sh           # 강의 200명
./livekit-load-c-5x100p.sh         # 5 강의 × 100명
./livekit-load-lounge-100p.sh      # 라운지 100명
```

[2026-05-08](./docs/loadtest-results-2026-05-08.md) · [2026-05-27 (1,000 동접·스케일업)](./docs/loadtest-results-2026-05-27.md) 실측 결과

---

## 📚 문서

### 거버넌스
- [`CLAUDE.md`](./CLAUDE.md) — AI 에이전트 진입점
- [`CONSTITUTION.md`](./CONSTITUTION.md) — 불변 최상위 규칙
- [`CONVENTIONS.md`](./CONVENTIONS.md) — 코딩 규칙
- [`PROJECT_CONTEXT.md`](./PROJECT_CONTEXT.md) — 프로젝트 맥락 · 결정 배경

### 진행 상황
- [`ROADMAP.md`](./ROADMAP.md) — Phase 1/2/3 항목별
- [`WORKLOG.md`](./WORKLOG.md) — 일일 작업 로그
- [`ESCALATION.md`](./ESCALATION.md) — 미해결 블로킹

### 아키텍처 결정
- [`docs/adr/`](./docs/adr/) — ADR 001~009
- [`docs/superpowers/specs/`](./docs/superpowers/specs/) — 기능 spec
- [`docs/superpowers/plans/`](./docs/superpowers/plans/) — 구현 plan

### 운영
- [`docs/runbook/`](./docs/runbook/) — LiveKit 노드 추가 절차 등
- [`docs/loadtest-results-2026-05-08.md`](./docs/loadtest-results-2026-05-08.md) · [`...2026-05-27.md`](./docs/loadtest-results-2026-05-27.md) — 부하 테스트 결과

---

## 🗺️ Roadmap

```
┌──────────────────────────────────────────────────────────────┐
│ Phase 0  Foundation         ━━━━━━━━━━━━━━━━━━━━━━━ ✅ 완료  │
│ Phase 1  POC (4주)          ━━━━━━━━━━━━━━━━━━━━━━━ ✅ 완료  │
│ Phase 2  Beta (4~6개월)     ━━━━━━━━━━━━━━━━━━░░░░░ 🔄 진행 │
│   2.1 Chat P0 ~ 2.8 Quality                                  │
│   라운지 Phase 1~3                                           │
│   Activity tracking Phase 1~3.1                              │
│   LiveKit Multi-node prep                                    │
│ Phase 3  Production         ░░░░░░░░░░░░░░░░░░░░░░░ 🔲 TBD  │
│   파일럿 클래스 1개 → 전체 확대                              │
│   500/1000명 부하 검증                                       │
│   Chaos engineering / LMS 연동                               │
└──────────────────────────────────────────────────────────────┘
```

---

## 📜 라이선스

본 저장소의 자체 코드는 Apache 2.0 라이선스를 따릅니다.

외부 의존성 라이선스:
- LiveKit (Apache 2.0)
- Kenney spatial-audio assets (Apache 2.0) — `apps/web/public/lounge/`
- shadcn/ui (MIT)
- 그 외 npm 의존성 각자 라이선스 준수

---

<div align="center">

**Made by AXP Dev Team · 멋쟁이사자처럼**

[GitHub](https://github.com/likelion-campus/campfire) · [Notion 문서](https://www.notion.so/likelion/36044860a4f480138c0bfade8e97264d)

</div>
