# System Architecture

> **프로젝트**: Campfire — 멋쟁이사자처럼 내부 교육 플랫폼
> **작성일**: 2026-04-22
> **상태**: Draft — Phase 1 기준 설계. Phase 2 진입 시 갱신.
> **관련**: PROJECT_CONTEXT.md, ADR-001~004

---

## 1. 개요

Campfire는 채팅(Discord형) + 화상(Zoom형) + 메타버스(Zep형)를 탭 기반으로 통합한 교육 플랫폼입니다. Phase 1에서는 채팅과 화상을, Phase 2에서 메타버스를 추가합니다.

### 설계 원칙

1. **레이어 독립성**: 채팅·화상·메타버스가 독립적으로 장애 격리
2. **타입 안전 전구간**: 클라이언트 ↔ 서버 간 계약을 `packages/shared`로 공유
3. **수평 확장**: Socket.io Redis Adapter로 소켓 서버 다중화 가능
4. **점진적 출시**: 메타버스 없이도 Phase 1 가치 전달 가능

---

## 2. 고수준 아키텍처

```
                          ┌──────────────┐
                          │   Client     │
                          │  (Next.js)   │
                          └──────┬───────┘
                                 │
                    ┌────────────┼────────────┐
                    │            │            │
                    ▼            ▼            ▼
             ┌──────────┐ ┌──────────┐ ┌──────────────┐
             │ REST API │ │Socket.io │ │ LiveKit SDK  │
             │ (HTTP)   │ │ (WS)    │ │ (WebRTC)     │
             └────┬─────┘ └────┬─────┘ └──────┬───────┘
                  │            │              │
                  ▼            ▼              ▼
         ┌─────────────────────────┐  ┌──────────────┐
         │    Next.js API Routes   │  │ LiveKit SFU  │
         │  (REST + Socket.io)     │  │   Server     │
         └────────┬────────────────┘  └──────────────┘
                  │
          ┌───────┼───────┐
          ▼       ▼       ▼
     ┌────────┐┌──────┐┌────────┐
     │PostgreSQL││Redis ││Prisma  │
     │  16     ││  7   ││ORM     │
     └────────┘└──────┘└────────┘
```

### 통신 프로토콜

| 용도 | 프로토콜 | 기술 |
|---|---|---|
| CRUD (클래스, 채널, 유저) | HTTP REST | Next.js API Routes |
| 실시간 메시징, Presence | WebSocket | Socket.io 4.x |
| 화상·음성·화면공유 | WebRTC | LiveKit |

---

## 3. 모노레포 구조

> 상세: ADR-001

```
/
├── apps/
│   ├── web/                     # 프론트엔드 (Next.js 14 App Router)
│   └── api/                     # 백엔드 (Next.js API Routes → Phase 2 NestJS)
├── packages/
│   ├── shared/                  # 프론트·백 공유
│   │   └── src/
│   │       ├── contracts/       # API 요청/응답 타입
│   │       ├── events/          # Socket.io 이벤트 계약
│   │       └── schemas/         # Zod 검증 스키마
│   └── ui/                      # 공유 UI 컴포넌트 (shadcn/ui 기반)
├── infra/
│   ├── docker/                  # Docker Compose, Dockerfile
│   └── k6/                      # 부하 테스트 스크립트
└── docs/                        # 문서 (ADR, PRD, 이 파일)
```

### 패키지 의존 방향

```
apps/web  ──→  packages/shared
apps/web  ──→  packages/ui
apps/api  ──→  packages/shared
packages/ui ──→ packages/shared (타입만)
```

**역방향 의존 금지**: `packages/shared`는 `apps/*`를 참조하지 않음.

---

## 4. 프론트엔드 아키텍처 (apps/web)

### 4.1 기술 스택

| 영역 | 기술 |
|---|---|
| 프레임워크 | Next.js 14 (App Router) |
| 언어 | TypeScript (strict mode) |
| 상태 관리 | Zustand (클라이언트 전역), TanStack Query (서버 상태) |
| 스타일링 | Tailwind CSS + shadcn/ui |
| 실시간 | Socket.io Client |
| 화상 | LiveKit React SDK (@livekit/components-react) |
| 폼 | react-hook-form + Zod |
| 가상 스크롤 | @tanstack/react-virtual |

### 4.2 Feature 모듈 구조

각 도메인(auth, chat, video, metaverse)은 `features/` 아래 독립 모듈로 구성:

```
features/chat/
├── components/          # ChatMessage, ChatInput, ChannelList ...
├── hooks/               # useSendMessage, useMessages, usePresence ...
├── stores/              # chatStore (Zustand)
├── api/                 # REST API 호출 함수
└── types/               # 로컬 타입 (shared 확장)
```

### 4.3 상태 관리 전략

```
┌─────────────────────────────────────────────────┐
│                   React Tree                     │
│                                                  │
│  ┌──────────┐  ┌──────────────┐  ┌───────────┐  │
│  │ Zustand   │  │ TanStack     │  │ useState  │  │
│  │ Store     │  │ Query Cache  │  │ (local)   │  │
│  │           │  │              │  │           │  │
│  │ - 현재탭   │  │ - 클래스 목록 │  │ - 입력값  │  │
│  │ - 소켓상태 │  │ - 채널 목록   │  │ - UI토글  │  │
│  │ - 연결상태 │  │ - 유저 프로필 │  │           │  │
│  └──────────┘  └──────────────┘  └───────────┘  │
│                                                  │
│  ┌──────────────────────────────────────────┐    │
│  │ Socket.io Events → Zustand/Query 동기화   │    │
│  └──────────────────────────────────────────┘    │
└─────────────────────────────────────────────────┘
```

| 상태 유형 | 관리 도구 | 예시 |
|---|---|---|
| 서버 상태 (CRUD) | TanStack Query | 클래스 목록, 채널 목록, 유저 프로필 |
| 실시간 상태 | Zustand + Socket 이벤트 | 메시지, Presence, 타이핑 |
| 전역 클라이언트 | Zustand | 현재 탭, 소켓 연결 상태, 사이드바 토글 |
| 로컬 UI | useState/useReducer | 입력값, 드롭다운 열림 상태 |

### 4.4 라우팅

```
/                          → 리다이렉트 (/login 또는 /class)
/login                     → 로그인 페이지
/class                     → 클래스 목록 (대시보드)
/class/[classId]           → 클래스 메인 (채팅 기본)
/class/[classId]/video     → 화상 탭
/class/[classId]/metaverse → 메타버스 탭 (Phase 2)
```

---

## 5. 백엔드 아키텍처 (apps/api)

### 5.1 Phase 1: Next.js API Routes

Phase 1에서는 Next.js API Routes로 빠르게 진행하고, Phase 2에서 NestJS로 전환을 검토합니다.

```
apps/api/src/
├── modules/
│   ├── auth/              # 인증·인가
│   ├── class/             # 클래스 CRUD
│   ├── channel/           # 채널 CRUD
│   ├── message/           # 메시지 CRUD
│   ├── presence/          # Presence 관리
│   └── livekit/           # LiveKit 토큰 생성
├── common/
│   ├── middleware/         # 인증 미들웨어, 에러 핸들러
│   ├── errors/            # AppError 클래스
│   └── logger/            # Pino 구조화 로깅
├── config/                # 환경 변수 래퍼
└── socket/                # Socket.io 서버 셋업, 이벤트 핸들러
```

### 5.2 API 설계

**REST API** (CRUD 작업):

| 메서드 | 경로 | 설명 |
|---|---|---|
| POST | `/api/v1/auth/login` | 로그인 |
| POST | `/api/v1/auth/logout` | 로그아웃 |
| GET | `/api/v1/classes` | 클래스 목록 |
| GET | `/api/v1/classes/:id` | 클래스 상세 |
| GET | `/api/v1/classes/:id/channels` | 채널 목록 |
| POST | `/api/v1/classes/:id/channels` | 채널 생성 |
| GET | `/api/v1/channels/:id/messages` | 메시지 히스토리 |
| POST | `/api/v1/livekit/token` | LiveKit 토큰 발급 |

**Socket.io** (실시간):

| 이벤트 | 방향 | 설명 |
|---|---|---|
| `chat:message:send` | Client → Server | 메시지 전송 |
| `chat:message:received` | Server → Client | 메시지 수신 브로드캐스트 |
| `chat:message:sent` | Server → Client (ack) | 전송 확인 |
| `presence:update` | Server → Client | 온라인 상태 변경 |
| `presence:join` | Client → Server | 채널 입장 |
| `presence:leave` | Client → Server | 채널 퇴장 |

### 5.3 인증 흐름

> 상세: ADR-002

```
Client                 API Server              DB
  │                       │                     │
  │  POST /auth/login     │                     │
  │──────────────────────▶│                     │
  │                       │  verify credentials │
  │                       │────────────────────▶│
  │                       │◀────────────────────│
  │  Set JWT (httpOnly)   │                     │
  │◀──────────────────────│                     │
  │                       │                     │
  │  GET /classes (+ JWT) │                     │
  │──────────────────────▶│                     │
  │                       │  verify JWT         │
  │                       │  fetch data         │
  │  200 { data: [...] }  │                     │
  │◀──────────────────────│                     │
```

### 5.4 Socket.io 연결 흐름

> 상세: ADR-003

```
Client                Socket.io Server         Redis
  │                       │                     │
  │  connect (JWT)        │                     │
  │──────────────────────▶│                     │
  │                       │  verify JWT         │
  │                       │  subscribe adapter  │
  │                       │────────────────────▶│
  │  connected            │                     │
  │◀──────────────────────│                     │
  │                       │                     │
  │  join room (channelId)│                     │
  │──────────────────────▶│                     │
  │                       │  join Redis channel │
  │                       │────────────────────▶│
  │                       │                     │
  │  chat:message:send    │                     │
  │──────────────────────▶│                     │
  │                       │  persist to DB      │
  │                       │  broadcast via Redis│
  │                       │────────────────────▶│
  │  chat:message:received│                     │
  │◀──────────────────────│ (all room members)  │
```

---

## 6. 데이터 아키텍처

### 6.1 ER 다이어그램 (Phase 1 Core)

```
┌──────────┐     ┌──────────────┐     ┌──────────┐
│  User    │     │  Enrollment  │     │  Class   │
├──────────┤     ├──────────────┤     ├──────────┤
│ id       │◀───┤│ userId       │     │ id       │
│ email    │     │ classId      │────▶│ name     │
│ name     │     │ role         │     │ desc     │
│ password │     │ enrolledAt   │     │ createdAt│
│ role     │     └──────────────┘     │ updatedAt│
│ createdAt│                          └────┬─────┘
│ updatedAt│                               │
└──────────┘                               │
                                           │
                  ┌──────────────┐         │
                  │  Channel     │◀────────┘
                  ├──────────────┤
                  │ id           │
                  │ classId      │
                  │ name         │
                  │ type         │
                  │ createdAt    │
                  └──────┬───────┘
                         │
                         │
                  ┌──────────────┐
                  │  Message     │
                  ├──────────────┤
                  │ id           │
                  │ channelId    │
                  │ userId       │
                  │ content      │
                  │ createdAt    │
                  │ updatedAt    │
                  └──────────────┘
```

### 6.2 주요 모델

**User**
- `id`: UUID (PK)
- `email`: unique
- `name`: 표시명
- `passwordHash`: bcrypt
- `globalRole`: `ADMIN | USER` (시스템 전역)
- `createdAt`, `updatedAt`

**Class**
- `id`: UUID (PK)
- `name`: 클래스명
- `description`: 설명
- `createdAt`, `updatedAt`

**Enrollment**
- `id`: UUID (PK)
- `userId` → User (FK)
- `classId` → Class (FK)
- `role`: `STUDENT | INSTRUCTOR | TA` (클래스 내 역할)
- `enrolledAt`
- Unique constraint: `(userId, classId)`

**Channel**
- `id`: UUID (PK)
- `classId` → Class (FK)
- `name`: 채널명
- `type`: `TEXT | ANNOUNCEMENT` (Phase 1)
- `createdAt`

**Message**
- `id`: UUID (PK)
- `channelId` → Channel (FK)
- `userId` → User (FK)
- `content`: text (max 2000자)
- `createdAt`, `updatedAt`

### 6.3 인덱스 전략

| 테이블 | 인덱스 | 용도 |
|---|---|---|
| Message | `(channelId, createdAt DESC)` | 메시지 히스토리 커서 페이지네이션 |
| Enrollment | `(userId, classId) UNIQUE` | 중복 등록 방지 + 조회 |
| Enrollment | `(classId)` | 클래스별 수강생 목록 |
| Channel | `(classId)` | 클래스별 채널 목록 |

---

## 7. 인프라 아키텍처

### 7.1 로컬 개발 환경 (Docker Compose)

```
┌─────────────────────────────────────────┐
│           Docker Compose                 │
│                                          │
│  ┌──────────┐  ┌──────┐  ┌───────────┐  │
│  │PostgreSQL│  │Redis │  │LiveKit    │  │
│  │  :5432   │  │:6379 │  │Server     │  │
│  └──────────┘  └──────┘  │:7880(HTTP)│  │
│                          │:7881(RTC) │  │
│                          └───────────┘  │
└─────────────────────────────────────────┘

로컬 프로세스:
  apps/web   → localhost:3000
  apps/api   → localhost:3001
```

### 7.2 프로덕션 (Phase 2+ OCI)

```
┌─────────────────────────────────────────────────┐
│                    OCI                           │
│                                                  │
│  ┌──────────┐  ┌──────────┐  ┌──────────────┐   │
│  │ Web App  │  │ API +    │  │ LiveKit SFU  │   │
│  │ (Next.js)│  │ Socket.io│  │              │   │
│  │ Container│  │ Container│  │ Container    │   │
│  └────┬─────┘  └────┬─────┘  └──────┬───────┘   │
│       │              │               │           │
│       │         ┌────┴──────┐        │           │
│       │         │ Redis     │        │           │
│       │         │ (Adapter +│        │           │
│       │         │  Cache)   │        │           │
│       │         └───────────┘        │           │
│       │              │               │           │
│       │         ┌────┴──────┐        │           │
│       │         │PostgreSQL │        │           │
│       │         │           │        │           │
│       │         └───────────┘        │           │
│       │                              │           │
│  ┌────┴──────────────────────────────┴──┐        │
│  │            Load Balancer             │        │
│  └──────────────────────────────────────┘        │
└─────────────────────────────────────────────────┘
```

프로덕션 인프라 상세는 Phase 2 진입 시 별도 ADR로 결정.

---

## 8. 화상 아키텍처

> 상세: ADR-004

### 8.1 LiveKit 통합 구조

```
Client A ──WebRTC──▶ ┌──────────────┐ ◀──WebRTC── Client B
                     │  LiveKit SFU │
Client C ──WebRTC──▶ │   Server     │ ◀──WebRTC── Client D
                     └──────┬───────┘
                            │
                     ┌──────┴───────┐
                     │  API Server  │
                     │ (Token 발급)  │
                     └──────────────┘
```

### 8.2 화상 연결 흐름

1. 클라이언트가 `POST /api/v1/livekit/token` 요청 (JWT 인증)
2. API 서버가 LiveKit Access Token 생성 (Room, Identity, 권한 설정)
3. 클라이언트가 LiveKit SDK로 Room 연결
4. SFU가 미디어 라우팅 (publish/subscribe)
5. 탭 전환 시: 트랙 mute/unmute로 대역폭 관리

### 8.3 권한 모델

| 역할 | 카메라 | 마이크 | 화면공유 | 참가자 관리 |
|---|---|---|---|---|
| Instructor | O | O | O | O |
| TA | O | O | X | X |
| Student | O | O | X | X |

---

## 9. Presence 아키텍처

### 9.1 구조

```
Client             Socket.io Server           Redis
  │                       │                     │
  │  connect              │                     │
  │──────────────────────▶│                     │
  │                       │  SET user:online    │
  │                       │────────────────────▶│
  │                       │  PUBLISH presence   │
  │                       │────────────────────▶│
  │                       │                     │
  │                       │◀──── (subscribers)  │
  │  presence:update      │                     │
  │◀──────────────────────│                     │
  │                       │                     │
  │  disconnect           │                     │
  │──────────────────────▶│                     │
  │                       │  DEL user:online    │
  │                       │────────────────────▶│
  │                       │  PUBLISH presence   │
  │                       │────────────────────▶│
```

### 9.2 상태

Phase 1: `online` | `offline` (단순)
Phase 2: `online` | `away` | `dnd` | `offline` + 마지막 활동 시각

---

## 10. 보안 아키텍처

### 10.1 인증

- NextAuth (Auth.js) + JWT
- 토큰: httpOnly 쿠키 전송 (XSS 방어)
- Socket.io: 연결 시 JWT 검증 미들웨어

### 10.2 인가 (RBAC)

```
globalRole (시스템 전역)    classRole (클래스 내)
  ADMIN ──────────────────── 전체 관리
  USER ───┬── INSTRUCTOR ── 클래스 관리, 화면공유
          ├── TA ─────────── Q&A 보조
          └── STUDENT ────── 수강
```

### 10.3 입력 검증

- 모든 API 입력: Zod 스키마 검증
- Socket.io 이벤트 페이로드: Zod 스키마 검증
- 스키마는 `packages/shared/src/schemas`에 단일 소스

### 10.4 비밀 관리

- 환경 변수는 `config/` 모듈 경유만 허용
- `.env`는 gitignore, `.env.example`만 커밋
- LiveKit API Key/Secret: 서버 사이드에서만 사용

---

## 11. 관측성 (Phase 1 기본)

### 11.1 로깅

- Pino 구조화 로깅
- 요청 ID 추적 (correlation ID)
- 로그 레벨: 개발 `debug`, 프로덕션 `info`

### 11.2 메트릭 (Week 4)

- Prometheus exporter
- 주요 메트릭:
  - `campfire_chat_messages_total` (counter)
  - `campfire_chat_message_latency_ms` (histogram)
  - `campfire_socket_connections_current` (gauge)
  - `campfire_video_participants_current` (gauge)

### 11.3 대시보드 (Week 4)

- Grafana 로컬 (Docker Compose)
- CCU, 메시지 처리량, p95 지연, WebRTC 연결 성공률

### 11.4 에러 트래킹 (Week 4)

- Sentry 연동
- 소스맵 업로드 (빌드 시)

---

## 12. 기술 결정 요약

| 결정 | ADR | 상태 |
|---|---|---|
| Monorepo (Turborepo + pnpm) | ADR-001 | Accepted |
| 인증 (NextAuth + JWT) | ADR-002 | Proposed (PR #1) |
| 실시간 (Socket.io + Redis) | ADR-003 | Proposed (PR #2) |
| 화상 (LiveKit 셀프호스팅) | ADR-004 | Proposed (PR #3) |

---

## 13. 갱신 이력

| 일자 | 변경 |
|---|---|
| 2026-04-22 | 초안 작성 — Phase 1 기준 전체 구조 |
