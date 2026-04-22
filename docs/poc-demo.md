# POC Demo Guide

> Phase 1 POC 데모 시나리오 및 환경 구동 가이드

---

## 1. 환경 구동

### 1.1 사전 요구사항

- Node.js 20+
- pnpm 10+
- Docker & Docker Compose

### 1.2 인프라 시작

```bash
# PostgreSQL, Redis, LiveKit, Prometheus, Grafana 시작
docker compose -f infra/docker/docker-compose.yml up -d
```

### 1.3 DB 초기화

```bash
cp .env.example .env
# .env의 AUTH_SECRET 값을 임의 문자열로 변경

pnpm install
pnpm db:generate
pnpm db:push          # 스키마를 DB에 적용
pnpm db:seed          # 테스트 계정 + 샘플 데이터
```

### 1.4 앱 서버 시작

```bash
# 터미널 1: 프론트엔드
pnpm --filter @campfire/web dev

# 터미널 2: API (Socket.io) 서버
pnpm --filter @campfire/api dev
```

### 1.5 접속

| 서비스 | URL |
|---|---|
| 프론트엔드 | http://localhost:3000 |
| API 서버 | http://localhost:3001 |
| API 헬스체크 | http://localhost:3001/health |
| API 메트릭 | http://localhost:3001/metrics |
| Grafana | http://localhost:3100 (admin/admin) |
| Prometheus | http://localhost:9090 |

---

## 2. 테스트 계정

| 역할 | 이메일 | 비밀번호 | 클래스 역할 |
|---|---|---|---|
| 관리자 | admin@likelion.org | password123 | - |
| 강사 | instructor@likelion.org | password123 | INSTRUCTOR (Frontend 부트캠프 7기) |
| 수강생 | student@likelion.org | password123 | STUDENT (Frontend 부트캠프 7기) |

---

## 3. 데모 시나리오

### 시나리오 1: 수강생 채팅

1. 브라우저에서 http://localhost:3000 접속
2. student@likelion.org / password123 로그인
3. 사이드바에서 "Frontend 부트캠프 7기" 클래스 확인
4. #일반 채널 선택
5. 메시지 입력 후 전송
6. 메시지가 즉시 목록에 표시 (낙관적 업데이트)

### 시나리오 2: 실시간 채팅 (2명)

1. 브라우저 탭 1: student@likelion.org 로그인 → #일반 채널
2. 브라우저 탭 2 (시크릿 모드): instructor@likelion.org 로그인 → #일반 채널
3. 한쪽에서 메시지 전송 → 상대방 화면에 실시간 수신 확인
4. Socket.io 기반 실시간 브로드캐스트 동작 검증

### 시나리오 3: 화상 강의

1. instructor@likelion.org로 로그인
2. **화상 탭** 클릭
3. "화상 참여" 버튼 클릭
4. LiveKit VideoConference UI 표시 확인
5. 카메라/마이크 토글 확인
6. 다른 탭에서 student@likelion.org로 같은 클래스 화상 참여
7. 강사 화면에 참가자 표시 확인

### 시나리오 4: 탭 전환 연결 유지

1. 화상 탭에서 화상 참여 상태
2. **채팅 탭**으로 전환
3. 채팅 화면 표시 + 화상 연결은 유지됨 (끊기지 않음)
4. 다시 **화상 탭**으로 전환 → 영상 바로 표시

### 시나리오 5: 관측 대시보드

1. http://localhost:3100 (Grafana) 접속
2. "Campfire Overview" 대시보드 선택
3. Socket.io 연결 수, 메시지 처리량, p95 지연 확인

---

## 4. 부하 테스트

### REST API 부하 테스트

```bash
# k6 설치: https://k6.io/docs/get-started/installation/
k6 run infra/k6/chat-rest.js
```

### WebSocket 부하 테스트

```bash
k6 run infra/k6/chat-websocket.js
```

### 성능 목표 (Phase 1 DoD)

| 지표 | 목표 | 측정 |
|---|---|---|
| 채팅 메시지 p95 지연 | < 200ms | k6 + Prometheus |
| 화상 연결 성공률 | > 95% | LiveKit 대시보드 |
| 동시 접속 | 50명 안정 | k6 50 VU 시나리오 |

---

## 5. 알려진 제한 사항

- Socket.io 부하 테스트: k6는 Socket.io 프로토콜을 네이티브 지원하지 않음. 정밀 테스트는 artillery 권장.
- LiveKit 부하 테스트: `livekit-cli load-test` 별도 실행 필요.
- 화면 공유: 강사(INSTRUCTOR) 계정만 가능.
- 메타버스 탭: Phase 2 — 현재 비활성.
