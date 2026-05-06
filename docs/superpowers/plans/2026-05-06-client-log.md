# ClientLog + 클라 push — Implementation Plan

> **For agentic workers:** Inline execution by 자율 위임. PR γ of 4-PR bundle.

**Goal:** 클라이언트 측 사고(ICE 실패, GUM 거부, 연결 품질 저하 등)를 서버 DB로 push해 사후 트러블슈팅 가능하게.

**Spec:** `docs/superpowers/specs/2026-05-06-video-logging-enhancement-design.md` §5

---

## Task 1: 브랜치 + Prisma migration

- [ ] `git checkout -b feat/client-log main`
- [ ] `prisma/schema.prisma`에 ClientLog 모델 추가:
  ```prisma
  model ClientLog {
    id        String   @id @default(uuid())
    userId    String?  @map("user_id")
    level     String
    source    String
    message   String   @db.VarChar(500)
    context   Json?
    createdAt DateTime @default(now()) @map("created_at")

    user      User?    @relation(fields: [userId], references: [id])

    @@index([createdAt(sort: Desc)])
    @@index([userId])
    @@index([source])
    @@map("client_logs")
  }
  ```
- [ ] `User` 모델 `relations` 섹션에 `clientLogs ClientLog[]` 추가
- [ ] `pnpm db:migrate -- --name add_client_logs` (또는 `prisma migrate dev`) — 새 migration 파일 생성
- [ ] 검증: `pnpm db:generate` 후 `pnpm typecheck` PASS

---

## Task 2: 신규 endpoint `POST /api/v1/client-log`

- [ ] Create `apps/web/src/app/api/v1/client-log/route.ts`
  - 인증: `auth()` 필수, 미인증 401
  - Zod 스키마: `{ level: 'error'|'warn'|'info', source: 'video'|'voice'|'socket'|'media', message: string (1~500), context?: Record<string, unknown> }`
  - Rate limit: in-memory `Map<userId, { count, resetAt }>` — 사용자당 30/분, 초과 시 429
  - DB insert + 200 응답
- [ ] 검증: typecheck

---

## Task 3: 클라 helper `apps/web/src/lib/client-logger.ts`

- [ ] Create with API:
  ```ts
  type Source = 'video' | 'voice' | 'socket' | 'media';
  type Level = 'error' | 'warn' | 'info';
  export const clientLog: {
    error: (source: Source, message: string, context?: Record<string, unknown>) => void;
    warn: ...;
    info: ...;
  };
  ```
- [ ] 5초 dedupe buffer: 같은 (level, source, message) 5초 내 중복 drop (Map<key, lastAt>).
- [ ] sanitizeContext: email/phone 패턴 redact (`[REDACTED]`).
- [ ] fetch 실패 silent (재귀 방지).

---

## Task 4: push 지점 추가

- [ ] `apps/web/src/features/video/components/VideoRoom.tsx`:
  - `room.on(RoomEvent.Disconnected, (reason) => clientLog.error('video', 'room disconnected', { reason: String(reason), roomName }))`
  - `room.on(RoomEvent.MediaDevicesError, (e) => clientLog.error('media', 'media device error', { name: e.name, message: e.message }))`
  - `room.on(RoomEvent.SignalConnected, () => /* reconnect 횟수 추적 */)`
- [ ] `apps/web/src/features/chat/hooks/useSocket.ts`:
  - `socket.on('disconnect', (reason) => { if (reason !== 'io client disconnect') clientLog.warn('socket', 'socket disconnected', { reason }); })`
- [ ] `apps/web/src/features/video/components/ParticipantsPanel.tsx` (LocalParticipant row):
  - `useConnectionQualityIndicator` 변화 감지 — `POOR` 진입 후 5초 이상 지속 시 `clientLog.warn('video', 'connection quality poor', { duration_ms })`
  - 회복 시 `info` 레벨로 push

---

## Task 5: admin `/client-log` 페이지

- [ ] Create `apps/admin/src/app/api/v1/admin/client-log/route.ts` — cursor pagination, level/source/userId filter
- [ ] Create `apps/admin/src/app/client-log/page.tsx` — audit 페이지와 동일 구조 (테이블, 필터, JSON details viewer)
- [ ] admin sidebar에 "클라이언트 로그" 링크 추가

---

## Task 6: 정적 검증

- [ ] `pnpm typecheck` PASS
- [ ] `pnpm lint` PASS
- [ ] `pnpm build` PASS
- [ ] `pnpm --filter @campfire/web test:unit` PASS

---

## Task 7: 런타임 검증

- [ ] dev 서버 기동 (web + api)
- [ ] 채팅 화면에서 `clientLog.info('socket', 'manual test')` console에서 호출 → 200 응답 + DB row 확인
- [ ] socket 강제 disconnect (network tab) → useSocket이 push → DB 확인
- [ ] (선택) admin /client-log 페이지에서 row 검색 확인

---

## Task 8: 커밋 + PR

```bash
git add -A
git commit -m "feat: clientlog 모델 + 클라 push helper + admin 검색 페이지"
git push -u origin feat/client-log
gh pr create ...
```
