# Lounge 채팅 (MMORPG 스타일) — Implementation Plan

> 작성일: 2026-05-13 / 작성: 자율 에이전트 (재헌 검토 대기)
> 베이스 spec: `docs/superpowers/specs/2026-05-12-lounge-spatial-audio-design.md`
> 베이스 commit: `8fc97e2` (휘발 chat 구현 — DataChannel + 말풍선) — 재활용

## 1. 목표

라운지 내에서 학생/강사 간 짧은 텍스트 채팅을 MMORPG 게임 스타일로 제공한다.
1. **말풍선**(현 휘발 구현 유지) — 캐릭터 머리 위 5초간
2. **채팅 로그 박스**(신규) — viewport 좌하단 floating overlay, 최근 N개 메시지 시간순
3. **DB 영구 보존** — 사후 모니터링/신고 대응 가능. 단 UI는 현재 입장자만 봄

## 2. 결정 사항 (사용자 검토 필요 — Q1~Q7)

### Q1. 메시지 보존 기간
- (a) **영구** — DB에 무기한 보존. 가장 안전, 다만 N년 후 누적 부담
- (b) **30일** — `createdAt > now - 30d` 만 조회. 백그라운드 cleanup cron 또는 GET 시 cutoff
- (c) **클래스 종료 시 삭제** — Class.endDate 이후 일괄 삭제

**제안: (b) 30일** — 사후 신고 대응에 충분, DB 부담 적정.

### Q2. 메시지 삭제 권한
- (a) **본인만** — 작성자가 자기 메시지 삭제 가능
- (b) **본인 + admin** — admin이 부적절 메시지 강제 삭제
- (c) **삭제 불가** — append-only

**제안: (b) 본인 + admin/관리권한자** — moderation 필요. 휴지통 아이콘은 메시지 hover 시 표시.

### Q3. 채팅 로그 UI 위치
- (a) **viewport 좌하단 overlay** (`absolute bottom-14 left-4 w-80 max-h-40`) — MMORPG 정통 스타일
- (b) **우측 NearbyVideoPanel 하단 영역** — 패널 통합
- (c) **별도 collapsible 탭** — `[근접][전체][채팅]`

**제안: (a) 좌하단 overlay** — 사용자가 명시한 MMORPG 형태와 일치. 비디오 패널과 분리되어 시각 부담 없음.

### Q4. 로그 박스 스타일
- 배경: `bg-black/40` 반투명
- 폭: 320px (모바일 280px)
- 최대 높이: 160px (~10줄), 초과 시 위로 스크롤
- 메시지: `[닉네임] 텍스트` 형식, 닉네임 role 색 (강사 yellow, 보조강사 cyan 등 chat 패턴 일관), 텍스트 white/zinc-100
- 폰트: 12px (작은 게임 UI)
- 자동 스크롤 to bottom on new message
- 컨트롤: 마우스 hover 시 표시되는 X 버튼 → 본인 메시지 삭제

### Q5. 메시지 표시 길이 / 줄바꿈
- **max 100자** (사용자 결정 — 300자는 말풍선 cap(48자)과 비율 차이가 커 무의미. 100자면 말풍선이 절반 표시 가능)
- 입력창: max 100, trim, 빈 메시지 무시
- 로그 박스: 자동 word-wrap, 별도 ellipsis 없음. 100자면 ~2-3줄.
- **말풍선은 16자/줄 × 최대 3줄 + ellipsis 유지** (= 캔버스 48자 cap). 화면 가림 방지.
- DB 컬럼: `VarChar(100)`

### Q6. 시간 표시
- (a) 표시 안 함 (가벼움)
- (b) hover 시 tooltip
- (c) 메시지 우측에 `HH:mm` 작게 (zinc-500)

**제안: (c)** — 채팅 history 기능이라면 시간 명확한 게 유용.

### Q7. 권한 / 가시성
- 라운지 enrollment 있는 사용자만 read/write
- 라운지 입장하지 않은 사용자(라운지 탭은 들어왔지만 입장 안 함): 채팅 못 봄, LoungePanel 화면만
- 발신자/수신자는 모두 라운지 입장자

## 3. 데이터 모델

### Prisma — 새 테이블

```prisma
model LoungeMessage {
  id        String   @id @default(cuid())
  classId   String   @map("class_id")
  userId    String   @map("user_id")
  text      String   @db.VarChar(100)
  createdAt DateTime @default(now()) @map("created_at")
  deletedAt DateTime? @map("deleted_at")  // soft delete (Q2: 본인+admin)

  class Class @relation(fields: [classId], references: [id], onDelete: Cascade)
  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([classId, createdAt(sort: Desc)])
  @@index([classId, deletedAt])
  @@map("lounge_messages")
}
```

Migration name: `add_lounge_messages`

Cleanup cron (Q1 (b) 30일 채택 시):
- 일 1회 `DELETE FROM lounge_messages WHERE created_at < NOW() - INTERVAL '30 days'`
- 별도 worker 또는 기존 cron 인프라 활용

## 4. 서버 API

### POST `/api/v1/classes/[classId]/lounge-chat`
- Auth: 401 if not signed in
- Enrollment 검증: 403 if not enrolled in class (admin 제외)
- Body: `{ text: string }`
- Validation:
  - trim, empty → 400
  - length > 100 → 400
- prisma.loungeMessage.create
- 응답: `{ data: { id, userId, userName, userRole, text, createdAt } }`
- 503 if rate limit hit (선택 — 서버측은 일단 생략, 클라이언트 500ms rate limit으로 충분)

### GET `/api/v1/classes/[classId]/lounge-chat?limit=50`
- Auth + enrollment 검증
- Query: `limit` (default 50, max 100), `before` (cursor, ISO date string)
- 조회: `WHERE classId = ? AND deletedAt IS NULL AND createdAt < before ORDER BY createdAt DESC LIMIT N`
- 응답: `{ data: { messages: [...], hasMore: boolean } }`

### DELETE `/api/v1/classes/[classId]/lounge-chat/[messageId]`
- Auth + 메시지 존재 검증
- 권한: 본인이거나 admin 또는 class management role
- Soft delete: `update deletedAt = now()`
- 응답: `{ data: { ok: true } }`
- DataChannel로 삭제 broadcast (`lounge:chat-delete`) — 다른 입장자들 로그에서도 즉시 사라짐

### GET `/api/v1/admin/lounge-chat` (admin 전용)
- Auth + `session.user.role === 'ADMIN'` 검증 (403 otherwise)
- Query:
  - `classId?` (선택, 클래스별 필터)
  - `userId?` (선택, 사용자별 필터)
  - `q?` (선택, text contains 검색, ILIKE)
  - `from?` `to?` (선택, ISO date 기간 필터)
  - `cursor?` (이전 페이지 끝 createdAt — ISO)
  - `limit` (default 50, max 200)
  - `includeDeleted?` (default false; true 시 soft-deleted 도 포함)
- 정렬: `createdAt DESC`
- 조회: 30일 보존 정책과 무관하게 DB에 남은 모든 row 조회 (운영자가 cleanup 전에 봐야 신고 대응 가능)
- 응답: `{ data: { messages: [{id, classId, className, userId, userName, userRole, text, createdAt, deletedAt}], hasMore, nextCursor } }`
- AuditLog 기록: 누가 어떤 classId/필터로 조회했는지 (개인정보 접근 추적)

## 5. 클라이언트 컴포넌트

### 신규
- `apps/web/src/features/lounge/components/LoungeChatLog.tsx`
  - 좌하단 floating overlay
  - 라운지 입장 시 GET으로 최근 50개 load + state 채움
  - DataChannel 수신 시 state append + 자동 scroll
  - hover 시 본인 메시지에 X 버튼 노출
  - X 클릭 → DELETE API 호출

### 수정
- `apps/web/src/features/lounge/components/LoungeRoom.tsx`
  - state: `chatMessages: ChatMessage[]` (append-only, max 200 in memory)
  - 라운지 입장 시 GET fetch
  - 송신: `handleSendChat` 안에서 POST + 기존 DataChannel publish + 본인 chatMessages에 즉시 add
  - DataChannel 수신: `lounge:chat` → chatMessages에 append (DB POST는 발신자가 수행, 수신자는 message만 받음)
  - LoungeChatLog 렌더 (mode==='full' && classId)
- `apps/web/src/features/lounge/controllers/PositionSyncController.tsx`
  - `lounge:chat` 메시지 payload에 `id, userId, text, createdAt` 추가 (현재는 text만)
  - 수신 시 LoungeRoom에 알리기 (현 `setRemoteChatBubble`을 풍부한 데이터로 확장)
  - 새 채널 `lounge:chat-delete` 처리 추가
- `apps/web/src/features/lounge/components/LoungeChatInput.tsx` — 변경 없음

### 타입
- `apps/web/src/features/lounge/lib/lounge-chat.ts` (신규)
```ts
export interface LoungeChatMessage {
  id: string;
  userId: string;
  userName: string;
  userRole: string;  // role color 적용
  text: string;
  createdAt: string;  // ISO
}
```

## 6. 메시지 흐름

```
[발신자]
  1. ChatInput Enter → text
  2. handleSendChat(text):
     a. setChatMessages([...prev, optimistic])
     b. setChatBubbles(self bubble immediate)
     c. POST /lounge-chat → server saves, returns {id, ...}
     d. broadcast DataChannel `lounge:chat` with {id, userId, text, createdAt}
     e. 만약 POST 실패: optimistic 메시지 보존? 또는 삭제 + toast 에러?
        → 안전: POST 실패 시 본인 로그에서 제거 + toast "전송 실패"
        → 다만 broadcast는 보내짐 (DataChannel은 SFU에 도달) — 다른 사용자는 봄. 한쪽 inconsistency.
        → 해결: POST 성공 후 broadcast (둘 다 성공해야 본인 + 원격 일관). 단점: 100~300ms 지연

[수신자]
  1. DataChannel `lounge:chat` 수신 → chatMessages append + bubble set
  2. UI 자동 갱신

[admin 삭제 시]
  1. UI에서 X 클릭 → DELETE API
  2. 서버: soft delete + DataChannel `lounge:chat-delete` broadcast (서버는 client SDK 없으므로
     실제론 발신자 client가 broadcast. admin이 다른 사람 메시지 삭제 시는 동일 client에서 broadcast)
  3. 수신자: chatMessages에서 해당 id 제거
```

## 7. 작업 단위 (subagent 가능)

총 6 task (~4h 추정):

### T1. Prisma model + migration (~15min)
- schema.prisma에 LoungeMessage 추가 (VarChar(100))
- migration 생성 (`add_lounge_messages`)
- prisma generate
- 운영 배포 시 migrate deploy로 적용

### T2. 서버 API 3개 — 사용자용 (~45min)
- POST/GET/DELETE `/api/v1/classes/[classId]/lounge-chat[/messageId]`
- 권한 헬퍼: enrollment 또는 `isManagementRole` / admin
- 단위 테스트: 401/403/400/200 각 케이스

### T3. 서버 API — admin 조회 (~30min)
- GET `/api/v1/admin/lounge-chat` (필터 + cursor pagination)
- `session.user.role === 'ADMIN'` 강제
- AuditLog 기록 (`LOUNGE_CHAT_ADMIN_VIEW`)
- 단위 테스트: 403(비-admin)/200/필터(classId/userId/q/from-to)

### T4. DataChannel payload 확장 (~30min)
- PositionSyncController에서 `lounge:chat` 데이터 형태 변경 (`{id, userId, text, createdAt}` 포함)
- 새 채널 `lounge:chat-delete` 추가
- LoungeRoom 수신 handler 갱신

### T5. LoungeChatLog UI (사용자 라운지 내) (~1h)
- 좌하단 overlay 컴포넌트
- 초기 load (GET) + 실시간 append
- 자동 scroll, hover delete (본인/권한자)
- 모바일 사이즈 대응 (작은 폭, 위치 조정)
- 시간 표시 `HH:mm` (메시지 우측)

### T6. Admin 라운지 채팅 페이지 (~1h)
- `apps/web/src/app/admin/lounge-chat/page.tsx` (또는 `apps/admin/...` 별도 admin 앱 구조 확인 후 위치 결정)
- 필터 UI: 클래스 select, 사용자 search input, 텍스트 검색, 기간 picker
- 결과 table: 시간 / 클래스 / 사용자(역할 색) / 메시지 / 삭제 표시
- cursor pagination ("더 보기")
- soft-deleted 메시지는 회색 + 취소선
- admin이 직접 삭제 가능 (X 버튼) — DELETE API 호출
- AppShell admin 사이드바 또는 `/admin` 라우트 navigation에 link 추가

### T7. 통합 wiring + 검증 (~30min)
- LoungeRoom에 LoungeChatLog mount
- 송신 흐름 POST + broadcast 결합
- 운영 배포 + 시각 검증 (단일 사용자 + 2 사용자 시나리오 + admin 페이지)

## 8. 작업 안 함 / 의도적 제외

- 채팅 검색 — out of scope
- 채팅 mention / 알림 — out of scope
- 채팅 emoji picker / 리액션 — out of scope
- 채팅 첨부 파일 / 이미지 — out of scope
- 라운지 외부 채팅(채팅 탭과의 통합) — out of scope, 별개 기능
- 메시지 수정 (edit) — out of scope, append-only + 삭제만
- typing indicator — out of scope

## 9. 운영 영향

- 새 테이블 1개 (`lounge_messages`)
- migration 1개 추가
- 라운지 입장 시 GET 1회 호출 (50개 row, ~5-10KB JSON)
- 메시지 전송 시 POST 1회 + DataChannel 1회 (DataChannel reliable 이미 사용 중)
- 30일 cleanup cron 추가 (선택, Q1 결정 후)

## 10. 사용자 결정 필요 항목 (재확인)

| 항목 | 제안값 | 다른 옵션 |
|---|---|---|
| Q1 보존 기간 | **30일** | 영구 / 클래스 종료 후 삭제 |
| Q2 삭제 권한 | **본인 + admin/관리권한자** | 본인만 / 삭제 불가 |
| Q3 UI 위치 | **좌하단 viewport overlay (MMORPG)** | 비디오 패널 통합 / 별도 탭 |
| Q4 시간 표시 | **메시지 우측 HH:mm** | 표시 X / hover tooltip |
| Q5 max 길이 | **100자** (사용자 결정) | — |
| Q6 로그 max 개수 | **상태에 200개, 화면에 ~10줄** | 다른 값 |
| Q7 가시성 | **라운지 입장자만** | (변경 X) |

## 11. 단계적 도입

Phase 2.5 (현 phase 보강):
- T1~T5 실행 = 본 plan 완성

Phase 3 (별도 — 본 plan 범위 외):
- 채팅 검색
- 멘션 / 알림 (라운지 외부에서 라운지 채팅 알림)
- 채팅 탭과의 통합 (모드별 채팅 cross-link)
