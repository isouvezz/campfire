# Phase 2 Chat Enhancement — Implementation Spec

> 세션이 끊기더라도 이어서 작업 가능하도록 각 태스크의 **수락 기준**, **UX 기준**, **성능 기준**을 구체적으로 정의합니다.
> 각 항목 완료 시 체크박스를 표시하고 ROADMAP.md도 갱신합니다.

---

## 핵심 원칙

### 성능 (Performance)

모든 채팅 기능은 아래 성능 기준을 만족해야 합니다:

| 지표 | 목표 | 비고 |
|---|---|---|
| 메시지 렌더링 | 1,000개 메시지 스크롤 시 60fps 유지 | 가상 스크롤 필수 |
| 메시지 전송 → 화면 표시 | < 100ms (로컬 낙관적), < 200ms (상대방 수신) | |
| 마크다운 파싱 | < 5ms per message | 파싱 결과 메모이제이션 |
| 이미지 로드 | lazy loading, placeholder 표시 | next/image 또는 Intersection Observer |
| 검색 결과 반환 | < 300ms (50만 메시지 기준) | PostgreSQL GIN 인덱스 |
| 번들 사이즈 | 채팅 관련 추가분 < 50KB gzip | 코드 스플리팅, 동적 import |
| 메모리 | 1시간 연속 사용 시 메모리 증가 < 50MB | 이벤트 리스너 누수 방지 |

### UX (디스코드 수준 기준)

모든 UI는 디스코드의 동일 기능을 참고하되, 다음 원칙을 적용합니다:

| 원칙 | 설명 |
|---|---|
| **즉각적 피드백** | 모든 액션에 낙관적 업데이트. 로딩 스피너가 아닌 즉시 반영 후 실패 시 롤백. |
| **키보드 퍼스트** | Enter 전송, Shift+Enter 줄바꿈, Escape 취소, 위화살표 최근 메시지 수정, Ctrl+K 검색 |
| **컨텍스트 메뉴** | 메시지 우클릭/hover 시 액션 버튼 (수정, 삭제, 반응, 스레드, 핀) |
| **부드러운 전환** | 채널 전환, 스레드 열기/닫기, 검색 패널 — 애니메이션 150ms ease |
| **안읽은 상태 명확** | 사이드바에 안읽은 채널 강조 + 개수 뱃지. 새 메시지 구분선. |
| **반응형** | 최소 768px까지 대응. 모바일에서 사이드바 드로어. |

---

## P0: 기존 채팅 완성도

### P0-1: 메시지 수정

- [x] **구현 완료**
- [x] **런타임 검증 완료**

**스펙:**
- 본인 메시지만 수정 가능
- 메시지 hover 시 연필 아이콘 표시 (디스코드 동일)
- 클릭 또는 `위 화살표` 키 → 인라인 수정 모드 (메시지 영역이 textarea로 전환)
- Enter 저장, Escape 취소
- 수정된 메시지에 "(수정됨)" 라벨 표시
- Socket.io `chat:message:edit` → 브로드캐스트 `chat:message:edited`

**DB 변경:**
- Message.updatedAt 이미 존재, 추가 스키마 불필요

**API:**
- `PATCH /api/v1/channels/:channelId/messages/:messageId` — `{ content }`
- Socket.io: `chat:message:edit` → `{ messageId, content }` + ack

**성능:**
- 인라인 수정 전환 시 리렌더 최소화 (해당 메시지만 리렌더)

**UX:**
- 디스코드: 수정 모드에서 원본 내용이 textarea에 채워짐, 포커스 자동 이동

---

### P0-2: 메시지 삭제

- [x] **구현 완료**
- [x] **런타임 검증 완료**

**스펙:**
- 본인 메시지 삭제 + 강사/Admin은 모든 메시지 삭제 가능
- hover 시 휴지통 아이콘
- 확인 모달: "이 메시지를 삭제하시겠습니까?" (디스코드 동일)
- 삭제된 메시지는 UI에서 즉시 제거 (낙관적)
- Soft delete (DB에 deletedAt 설정) — 감사 로그용

**DB 변경:**
- Message 모델에 `deletedAt DateTime?` 추가
- 메시지 조회 시 `deletedAt IS NULL` 필터

**API:**
- `DELETE /api/v1/channels/:channelId/messages/:messageId`
- Socket.io: `chat:message:delete` → `{ messageId }` + ack
- 브로드캐스트: `chat:message:deleted` → `{ messageId }`

**성능:**
- 삭제는 낙관적. ack 실패 시 메시지 복원.

---

### P0-3: 마크다운 렌더링

- [x] **구현 완료**
- [x] **런타임 검증 완료**

**스펙:**
- 지원 문법: **볼드**, *이탤릭*, ~~취소선~~, `인라인 코드`, 코드 블록 (```), 링크, 리스트
- 코드 블록: 언어별 구문 강조 (highlight.js 또는 shiki)
- 링크: 자동 감지 + 클릭 시 새 탭
- XSS 방지: sanitize 필수 (rehype-sanitize)

**라이브러리:**
- `react-markdown` + `remark-gfm` + `rehype-sanitize` + `rehype-highlight`
- 동적 import로 번들 최소화

**성능:**
- 파싱 결과 `useMemo`로 캐싱
- 코드 블록 구문 강조는 lazy load (보이는 메시지만)
- 1,000개 메시지 리스트에서 스크롤 jank 없어야 함

**UX:**
- 입력 시 마크다운 미리보기 없음 (디스코드 동일 — 전송 후 렌더링)
- 코드 블록에 "복사" 버튼

---

### P0-4: 읽음 표시 / 안읽은 메시지

- [x] **구현 완료**
- [x] **런타임 검증 완료**

**스펙:**
- 채널별 마지막 읽은 메시지 ID 저장
- 사이드바: 안읽은 채널 흰색 텍스트 + 좌측 흰 점 (디스코드 동일)
- 안읽은 메시지 수 뱃지 (멘션이 있으면 빨간색, 없으면 회색)
- 메시지 목록: "새 메시지" 구분선 표시
- 채널 진입 시 → 마지막 읽음 위치로 스크롤 → 하단까지 읽으면 읽음 갱신
- Socket.io: 채널 활성 상태에서 새 메시지 수신 시 자동 읽음 처리

**DB 변경:**
- 새 모델: `ChannelReadState` — userId, channelId, lastReadMessageId, lastReadAt
- 복합 유니크: (userId, channelId)

**API:**
- `POST /api/v1/channels/:channelId/read` — `{ messageId }`
- `GET /api/v1/classes/:classId/unread` — 채널별 안읽은 수 반환

**성능:**
- 안읽은 수 계산: `COUNT(*) WHERE id > lastReadMessageId` — 인덱스 활용
- 읽음 갱신은 디바운스 (500ms) — 빠르게 스크롤할 때 과다 요청 방지
- 사이드바 뱃지: WebSocket으로 실시간 갱신 (REST 폴링 아님)

---

### P0-5: 타이핑 인디케이터

- [ ] **구현 완료**
- [ ] **런타임 검증 완료**

**스펙:**
- 입력 중일 때 채널 하단에 "OOO님이 입력 중..." 표시
- 여러 명이면 "OOO, OOO님이 입력 중..."
- 3명 초과: "여러 명이 입력 중..."
- 입력 멈추고 3초 후 자동 해제

**Socket.io:**
- `chat:typing:start` → `{ channelId }` (서버가 브로드캐스트)
- `chat:typing:stop` → `{ channelId }`
- 클라이언트: 입력 시작 시 emit, 3초 디바운스로 stop

**성능:**
- typing 이벤트는 DB 저장 안 함 (메모리만)
- 서버: 채널별 typing 유저 Set 관리, 2초 쓰로틀

---

## P1: 핵심 소통 기능

### P1-1: 스레드 (답글)

- [ ] **구현 완료**
- [ ] **런타임 검증 완료**

**스펙:**
- 메시지에 "스레드 열기" 버튼 (hover 시 표시)
- 클릭 → 메인 영역 우측에 스레드 패널 슬라이드 (디스코드 동일)
- 스레드 내 메시지는 독립 목록 (커서 페이지네이션)
- 부모 메시지 아래에 "N개의 답글" 링크 표시
- 스레드 내에서도 마크다운, 파일 업로드, 반응 지원

**DB 변경:**
- Message 모델에 `threadId String?` (부모 메시지 ID) 추가
- 자기참조 관계: Message → Message (optional)
- 인덱스: `(threadId, createdAt)`

**API:**
- `GET /api/v1/messages/:messageId/thread` — 스레드 메시지 목록
- `POST /api/v1/messages/:messageId/thread` — 스레드에 답글

**Socket.io:**
- `chat:thread:message:send` → 스레드 룸에 브로드캐스트
- 부모 메시지가 있는 채널에도 "답글 수 갱신" 이벤트

**UX:**
- 스레드 패널: 너비 400px, 메인 채팅과 동시 표시
- 모바일: 전체 화면으로 스레드 표시

---

### P1-2: 파일 업로드

- [ ] **구현 완료**
- [ ] **런타임 검증 완료**

**스펙:**
- 드래그 앤 드롭 + 클립 아이콘 버튼
- 이미지: 인라인 미리보기 (max 400px width)
- 기타 파일: 아이콘 + 파일명 + 크기 표시
- 업로드 진행률 표시
- 파일 크기 제한: 25MB (설정 가능)
- 허용 타입: 이미지, PDF, 문서, 아카이브, 코드 파일

**Storage:**
- Phase 2에서는 로컬 파일 스토리지로 시작 (uploads/ 디렉토리)
- OCI Object Storage + Presigned URL은 프로덕션 배포 시 전환
- API: `POST /api/v1/upload` → 파일 저장 → URL 반환
- 메시지에 `attachments` 필드 추가

**DB 변경:**
- 새 모델: `Attachment` — id, messageId, fileName, fileSize, mimeType, url, createdAt

**성능:**
- 업로드: multipart/form-data, 스트림 처리
- 이미지: 썸네일 생성 (sharp), lazy loading
- 대용량 파일: 청크 업로드는 Phase 3

---

### P1-3: 이모지 반응

- [ ] **구현 완료**
- [ ] **런타임 검증 완료**

**스펙:**
- 메시지 hover 시 이모지 추가 버튼 (😀 아이콘)
- 클릭 → 이모지 피커 팝업 (자주 쓰는 이모지 + 전체 목록)
- 메시지 하단에 반응 뱃지 표시 (이모지 + 카운트)
- 뱃지 클릭 → 같은 이모지 토글 (추가/제거)
- 뱃지 hover → 반응한 사용자 목록 툴팁

**라이브러리:**
- `@emoji-mart/react` — 이모지 피커
- Unicode 이모지 사용 (커스텀 이모지 제외)

**DB 변경:**
- 새 모델: `Reaction` — id, messageId, userId, emoji, createdAt
- 복합 유니크: (messageId, userId, emoji)

**API:**
- `POST /api/v1/messages/:messageId/reactions` — `{ emoji }`
- `DELETE /api/v1/messages/:messageId/reactions/:emoji`

**Socket.io:**
- `chat:reaction:add` / `chat:reaction:remove` → 브로드캐스트

**성능:**
- 반응 목록: 메시지 조회 시 aggregation으로 한 번에 로드
- 이모지 피커: 동적 import (최초 사용 시 로드)

---

## P2: 검색·소통 확장

### P2-1: @멘션

- [ ] **구현 완료**
- [ ] **런타임 검증 완료**

**스펙:**
- 입력 중 `@` 타이핑 → 자동완성 팝업 (유저 목록, 역할 목록)
- `@user` → 파란색 하이라이트, 클릭 시 프로필
- `@강사`, `@전체` — 역할 기반 멘션
- 멘션된 사용자에게 안읽음 뱃지 빨간색으로 변경

**DB 변경:**
- Message에 `mentions` JSON 필드 (또는 별도 테이블)

---

### P2-2: 검색

- [ ] **구현 완료**
- [ ] **런타임 검증 완료**

**스펙:**
- `Ctrl+K` → 검색 모달 (디스코드 동일)
- 메시지 내용, 발신자, 채널, 날짜 범위 필터
- 검색 결과에서 클릭 → 해당 메시지 위치로 스크롤

**DB:**
- PostgreSQL FTS: `tsvector` 컬럼 + GIN 인덱스

---

### P2-3: DM (1:1 메시지)

- [ ] **구현 완료**
- [ ] **런타임 검증 완료**

**스펙:**
- 사이드바 상단에 DM 섹션
- 유저 클릭 → DM 채널 자동 생성 (없으면)
- 기존 채팅 UI 재활용 (Channel type: `DM`)

---

### P2-4: 핀 메시지

- [ ] **구현 완료**
- [ ] **런타임 검증 완료**

**스펙:**
- 메시지 컨텍스트 메뉴에서 "핀 고정"
- 채널 헤더에 핀 아이콘 → 핀 목록 패널

---

## 진행 추적

| 태스크 | 구현 | 런타임 검증 | PR |
|---|---|---|---|
| P0-1 메시지 수정 | ✅ | ✅ | |
| P0-2 메시지 삭제 | ✅ | ✅ | |
| P0-3 마크다운 | ✅ | ✅ | |
| P0-4 읽음 표시 | ✅ | ✅ | |
| P0-5 타이핑 인디케이터 | ⬜ | ⬜ | |
| P1-1 스레드 | ⬜ | ⬜ | |
| P1-2 파일 업로드 | ⬜ | ⬜ | |
| P1-3 이모지 반응 | ⬜ | ⬜ | |
| P2-1 @멘션 | ⬜ | ⬜ | |
| P2-2 검색 | ⬜ | ⬜ | |
| P2-3 DM | ⬜ | ⬜ | |
| P2-4 핀 메시지 | ⬜ | ⬜ | |

---

## 갱신 이력

| 일자 | 변경 |
|---|---|
| 2026-04-22 | 초안 작성 — P0~P2 상세 스펙 |
