# Roadmap

> 이 문서는 프로젝트 전체 작업 경로입니다.
> AI 에이전트는 **위에서부터 순서대로** 진행하되, 막힌 항목은 스킵하고 다음 독립 항목으로 이동합니다.
> 각 체크박스는 **하나의 PR 단위**에 해당합니다.
> 완료 시 AI가 체크, 프로젝트 오너가 확인 후 머지.

## Phase 0: Project Foundation (Week 0)

> 이 단계는 프로젝트 오너가 주도. AI는 초안 작성을 보조.

- [x] PRD 작성 완료 (`docs/prd.md`)
- [x] 아키텍처 문서 작성 (`docs/architecture.md`)
- [x] 핵심 ADR 3개 이상 작성
  - [x] ADR-001: Monorepo 구조 (Turborepo)
  - [x] ADR-002: 인증 방식 (NextAuth + JWT)
  - [x] ADR-003: 실시간 통신 스택 (Socket.io + Redis Adapter)
  - [x] ADR-004: 화상 미디어 서버 (LiveKit)
- [x] CONVENTIONS.md 확정
- [ ] 강사 2명, 수강생 3명 인터뷰 완료 → 인사이트 문서화
- [x] 리포지토리 초기화 및 CI/CD 스켈레톤 구성

---

## Phase 1: POC (4 weeks)

### Week 1: Foundation

- [x] Monorepo 셋업 (Turborepo + pnpm workspace)
  - `apps/web` (Next.js 14)
  - `apps/api` (Next.js API Routes, Phase 2에 NestJS 전환)
  - `packages/shared` (공유 타입·유틸)
  - `packages/ui` (공유 컴포넌트)
  - `infra/` (Docker Compose)
- [x] TypeScript strict, ESLint, Prettier, Husky, Commitlint 구성
- [x] GitHub Actions CI: typecheck + lint + test
- [x] Docker Compose 로컬 환경
  - PostgreSQL 16
  - Redis 7
  - LiveKit Server
- [x] Prisma 초기 스키마 (User, Class, Enrollment)
- [x] NextAuth 기반 로그인/로그아웃
- [x] 보호된 라우트와 인증 컨텍스트
- [x] 기본 레이아웃 (사이드바 + 탭 영역)

**Week 1 DoD**: 로그인 → 클래스 목록 조회 → 클래스 입장 → 빈 화면 렌더링

### Week 2: Chat Core

- [x] Channel, Message Prisma 스키마
- [x] Socket.io 서버 셋업 + Redis Adapter
- [x] `packages/shared/src/events/chat.ts` 이벤트 계약 정의
- [x] 채널 CRUD API
- [x] 메시지 전송 (낙관적 업데이트 + 실패 롤백)
- [x] 메시지 수신 브로드캐스트
- [x] 메시지 히스토리 조회 (커서 기반 페이지네이션)
- [x] 가상 스크롤 적용 (`@tanstack/react-virtual`)
- [x] 채팅 UI (Discord형: 서버 → 채널 → 메시지)
- [x] Presence 기본 (온라인/오프라인)

**Week 2 DoD**: 2명이 같은 채널에서 실시간 채팅 가능. 히스토리 50개+ 로드.

### Week 3: Video Integration

> ⚠ Review Gate 영역. 프로젝트 오너 적극 개입 구간.

- [x] LiveKit 서버 Docker 구성 (TURN 포함)
- [x] Token 생성 API (`/api/livekit/token`)
- [x] 화상 탭 UI (LiveKit React SDK)
- [x] 발표자/참가자 뷰 전환
- [x] 화면 공유 (강사 전용)
- [x] 마이크·카메라 토글
- [x] 참가자 목록
- [x] 탭 전환 상태 관리 (채팅 ↔ 화상)
  - 화상 탭 → 채팅 탭: 화상 연결 유지 (PiP)
  - 채팅 탭 → 화상 탭: 재구독

**Week 3 DoD**: 강사 1 + 수강생 5명이 화상 세션 참여. 화면 공유 동작.

### Week 4: Integration & Load Test

- [x] 50 CCU k6 부하 테스트 스크립트
- [x] LiveKit 50명 참가자 부하 테스트 (`livekit-cli load-test`)
- [x] 관측 기본: Prometheus + Grafana (로컬)
- [x] 주요 지표 대시보드
  - CCU (채팅/화상)
  - 메시지 처리량
  - 메시지 전송 p95 지연
  - WebRTC 연결 성공률
- [x] 에러 트래킹 (Sentry 연동)
- [x] POC 데모 시나리오 문서화
- [ ] POC 회고 및 Phase 2 진입 판단 회의

**Phase 1 DoD**:
- 강사 1 + 수강생 50명 3시간 세션 **3회 연속** 무장애 완료
- 메시지 p95 지연 < 200ms
- 화상 연결 성공률 > 95%
- 강사·수강생 대표 3명 이상 "쓸 만하다" 피드백

---

## Phase 2: Beta (예상 4~6개월)

> 디스코드 기반 채팅 고도화 + 화상 확장 + 메타버스.
> 채팅은 디스코드를 기준으로 교육에 불필요한 기능(커스텀 이모지, 스티커, 포럼 채널, 서버 부스트)을 제외.
> 봇 시스템(알림봇, AI봇)과 그룹 화상룸(사이드바 보이스 채널)은 포함.

### 2.1 Chat P0 — 기존 채팅 완성도

- [x] 메시지 수정
- [x] 메시지 삭제
- [x] 마크다운 렌더링 (코드 블록, 볼드, 이탤릭, 링크)
- [x] 읽음 표시 / 채널별 안읽은 메시지 인디케이터
- [x] 타이핑 인디케이터

### 2.2 Chat P1 — 핵심 소통 기능

- [x] 스레드 (답글) — 메시지에 스레드 열기, 사이드패널에서 표시
- [x] 파일 업로드 (OCI Object Storage + Presigned URL)
  - 이미지 인라인 미리보기
  - 파일 종류별 아이콘
  - 업로드 진행률
- [x] 이모지 반응 — 메시지에 이모지 추가/제거, 카운트 표시

### 2.3 Chat P2 — 검색·소통 확장

- [x] @멘션 (@user, @role, @channel)
  - 자동완성 팝업
  - 멘션 알림
- [x] 검색 (PostgreSQL FTS)
  - 메시지 내용 검색
  - 발신자, 채널, 날짜 필터
- [x] DM (1:1 메시지)
  - 사이드바 DM 섹션
  - 기존 채팅 UI 재활용
- [x] 핀 메시지 — 채널 상단에 고정, 핀 목록 패널

### 2.4 봇 시스템 (P3)

- [x] `GlobalRole`에 `BOT` 타입 추가
- [x] 봇 전용 내부 API (API 키 인증으로 채널에 메시지 전송)
- [x] 메시지 UI에 "BOT" 배지 표시
- [x] 알림봇 (클래스 시작, 과제 마감 등 자동 알림)
- [ ] AI봇 (스레드에 답글, 향후 확장)

### 2.5 보이스 채널 — 그룹 화상룸 (P4)

> 사이드바에 Discord 방식 음성/화상 채널. 학생 프로젝트팀별 화상룸 지원.

- [x] 사이드바에 음성/화상 채널 섹션 추가
  - 참여자 목록 실시간 표시 (누가 어디 있는지)
  - 전체 강의실 + 조별 프로젝트룸
- [x] 보이스 채널 CRUD (강사/조교가 생성)
- [x] 클릭 → PiP 형태로 화상 표시 (채팅 유지)
- [x] 확대 → 전체화면 (기존 화상 탭과 동일)
- [x] 기존 화상 탭은 "전체 강의실 전체화면" 역할 유지

### 2.6 Video Enhancement

- [x] 브레이크아웃 룸 (강사가 수강생을 소룸으로 이동)
- [x] 녹화 (LiveKit Egress)
- [x] 출석 자동 체크 (화상 참여 기록 기반)
- [x] 강사 도구 (전체 음소거, 강제 이동, 손들기)

### 2.7 Metaverse Tab

- [ ] Phaser.js 2D 맵 렌더링
- [ ] 사전 제작 맵 3종 (로비, 팀플방, 네트워킹)
- [ ] 아바타 이동·충돌
- [ ] 좌표 동기화 (Socket.io)
- [ ] 근접 음성 (LiveKit Spatial Audio)
- [ ] 간단한 상호작용 (이모트, 화이트보드)

### 2.8 Platform

- [x] 관리자 페이지
- [ ] LMS 연동 (수강 이력, 과제)
- [x] 알림 (웹푸시, 이메일)
- [x] 모바일 웹 대응 (채팅·화상)
- [ ] 백엔드 NestJS 전환
- [ ] 프로덕션 인프라 (OCI, Terraform)
- [x] 감사 로그

### 2.9 Quality

- [x] 접근성 WCAG 2.1 AA
- [x] 보안 감사
- [x] 부하 테스트 400 CCU
- [ ] 장애 주입 테스트 (Chaos)

---

## Phase 3: Production (TBD)

- [ ] 프로덕션 배포
- [ ] 실제 클래스 운영 (파일럿 1개 → 전체 확대)
- [ ] 운영 대시보드 고도화
- [ ] 비용 최적화

---

## Milestone Gates

각 게이트 통과 없이는 다음 Phase 진입 금지.

| Gate | 조건 | 판단자 |
|---|---|---|
| Phase 1 → Phase 2 | POC DoD 충족 + 회고 Go 결정 | 프로젝트 오너 + 이해관계자 |
| Phase 2 → Phase 3 | 400 CCU 부하 테스트 통과 + 보안 감사 통과 | 프로젝트 오너 |

---

## Update History

- 2026-04-22: 초안 작성
