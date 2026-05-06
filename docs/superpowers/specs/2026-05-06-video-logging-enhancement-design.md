# 화상 로깅 보강 — Design

- **작성일**: 2026-05-06
- **작성자**: Claude (재헌 위임 자율 작업)
- **상태**: Approved (점검 후속, Q1~Q5 사용자 결정)
- **Tier**: 2 (운영 관측성 / 신규 보안 영향 없음)

## 1. 문제

화상 운영 트러블슈팅 자료 부족.

- LiveKit 서버 자체 metric 0건 수집 (Prometheus scrape 미설정).
- `egress_updated` webhook drop — 녹화 진행/실패 추적 불가.
- 클라이언트 측 사고(ICE failure, getUserMedia 거부, socket disconnect) console에만 남음 — 사용자 보고 시 사후 추적 불가.
- Connection quality 변화 SDK 이벤트 활용 0 — "왜 끊겼나" 분석 불가.
- AuditLog 무한 누적 — 디스크 / Postgres 성능 위험.

## 2. 정책 (사용자 결정)

- **묶음 분할**: α(Prometheus) → β(webhook 풍부화) → γ(ClientLog + 클라 push) → δ(retention cron) 4 PR.
- **클라 로그 저장처**: 신규 `ClientLog` 테이블 (AuditLog와 의도 분리, SQL 검색 친화).
- **Retention**: AuditLog + ClientLog 모두 90일.
- **재시작 타이밍**: 사용자 미사용 중이라 즉시 가능.
- **`egress_updated` 가드**: status 전이 시점만 audit (STARTING/ACTIVE/ENDING/COMPLETE/FAILED).

## 3. PR α — LiveKit Prometheus

### 변경
| 파일 | 변경 |
|---|---|
| `infra/docker/livekit.yml` | `prometheus_port: 6789` 추가 |
| `infra/docker/docker-compose.prod.yml` | livekit 서비스에 `expose: ["6789"]` (외부 차단) |
| `infra/prometheus/prometheus.yml` | scrape job `livekit` (target `livekit:6789`) |
| `infra/prometheus/rules/campfire.yml` | LiveKit alert: `LiveKitDown`, `LiveKitNoRoomsLong`(1h), `EgressFailureRate` |

### 사이드이펙트
- LiveKit 컨테이너 재시작 → 진행 중 화상 세션 즉시 끊김. 사용자 미사용 중이라 무관.
- prometheus 메트릭 cardinality 폭증 가능성 — 초기 1주 prom 디스크 모니터링.

## 4. PR β — webhook egress_updated + details 풍부화

### 변경
| 파일 | 변경 |
|---|---|
| `apps/web/src/app/api/v1/livekit/webhook/route.ts` | `mapAction`에 `egress_updated` 추가 (`VIDEO_EGRESS_UPDATED`) — status 전이 시점만 audit |
| 동일 | track payload에 `mimeType/width/height/codec/simulcast`, egress payload에 `duration/fileSize/url` 포함 |
| `apps/admin/src/app/audit/page.tsx` | 새 action label "녹화 상태 변경" 추가 |

### Status 전이 가드 구현
in-memory `Map<egressId, lastStatus>` — 동일 status 반복 시 audit skip. LiveKit이 emit하는 status 종류 (`EGRESS_STARTING`, `ACTIVE`, `ENDING`, `COMPLETE`, `FAILED`) 모두 captured.

### 사이드이펙트
- AuditLog row 증가량 작음 (egress 1건당 4~5 row).
- webhook DB write 1회 추가 — latency 영향 무의미.

## 5. PR γ — ClientLog + 클라 push (C+D 통합)

### Schema (Prisma migration)

```prisma
model ClientLog {
  id        String   @id @default(uuid())
  userId    String?  @map("user_id")
  level     String   // 'error' | 'warn' | 'info'
  source    String   // 'video' | 'voice' | 'socket' | 'media'
  message   String   @db.VarChar(500)
  context   Json?    // userAgent, roomName, errorCode, quality, duration, etc.
  createdAt DateTime @default(now()) @map("created_at")

  user      User?    @relation(fields: [userId], references: [id])

  @@index([createdAt(sort: Desc)])
  @@index([userId])
  @@index([source])
  @@map("client_logs")
}
```

### Endpoint — `POST /api/v1/client-log`
- 인증 필수 (auth).
- Zod 스키마: `{ level, source, message, context? }`.
- Rate limit: 사용자당 30/분 (in-memory, IP 기반은 추가 추후).
- message 길이 500 cap, context는 PII sanitize (이메일·전화 패턴 redact는 클라에서).

### 클라이언트 helper — `apps/web/src/lib/client-logger.ts`
```ts
export const clientLog = {
  error: (source: Source, message: string, context?: Record<string, unknown>) => push('error', source, message, context),
  warn:  ...,
  info:  ...,
};
```
- POST 실패해도 silent (재귀 방지).
- 5초 debounce buffer — 같은 (source, level, message) 5초 내 중복 drop.

### push 지점
- `apps/web/src/features/video/components/VideoRoom.tsx`:
  - `room.on('disconnected')` — 사유 push (`source='video', level='error'`)
  - `room.on('mediaDevicesError')` — getUserMedia 거부
  - `room.on('signalConnected')` 후 reconnect 횟수 push
- `apps/web/src/features/chat/hooks/useSocket.ts`:
  - `socket.on('disconnect')` — 사유가 transient 외(`io server disconnect`, `parse error`)면 push
- `apps/web/src/features/video/components/ParticipantsPanel.tsx` (또는 별도 hook):
  - `useConnectionQualityIndicator` — `POOR` 5초 이상 지속 시 push (debounce timer). 회복 시점도 push.

### admin UI — `apps/admin/src/app/client-log/page.tsx`
- audit 페이지와 동일 구조 (cursor pagination, level/source/userId filter).
- 향후 Grafana 대시보드 panel로 timeline 시각화 가능 (별도 작업).

### 사이드이펙트
- DB row 증가 — 90일 retention으로 통제.
- 클라 번들 사이즈 증가 (lazy import 가능).
- spam 위험 — rate limit + debounce.

## 6. PR δ — Retention cron

### 변경
| 파일 | 변경 |
|---|---|
| `infra/scripts/cleanup-old-logs.sh` (신규) | psql로 90일 이전 audit_logs / client_logs DELETE |
| `infra/docker/docker-compose.prod.yml` | (선택) 별도 cron 컨테이너 또는 호스트 cron tab 등록 안내 README |

또는 Postgres `pg_partman` 사용해 파티셔닝하는 게 정석이지만 도입 비용 큼 → 단순 DELETE 스크립트로 시작.

### Cron 등록
호스트 `crontab -e`:
```
0 3 * * * /opt/campfire/infra/scripts/cleanup-old-logs.sh >> /var/log/campfire-cleanup.log 2>&1
```
매일 새벽 3시 실행. 로그 파일은 logrotate.

### 사이드이펙트
- 첫 실행 시 누적된 row가 많으면 DELETE lock 길어질 수 있음 (현재 audit_logs row 수 적으니 OK). 안전을 위해 batch DELETE (`LIMIT 10000`) 루프.

## 7. Edge case

- **LiveKit 재시작 중 webhook drop**: LiveKit이 retry 메커니즘 가지고 있음 (`docs.livekit.io` 확인). 단기간 누락 수용.
- **클라 로그 endpoint 미인증 호출**: 401 반환. 클라 helper도 silent 실패.
- **Prometheus scrape 실패**: `LiveKitDown` alert로 즉시 감지.
- **ClientLog cardinality**: source는 enum 5개 이내, level은 3개 — 안전.

## 8. 검증

PR별 (각 PR 본문에 정리):
- α: prom UI에서 `livekit_*` metric 노출 확인
- β: 녹화 한 건 시작/종료 후 admin /audit에서 status 전이 4~5건 row 확인
- γ: 채팅 socket disconnect 강제 → ClientLog row 생성 확인
- δ: 91일 이전 row가 있는 시드 만들고 스크립트 실행 → 삭제 확인

## 9. 비목표

- LiveKit recording 동의/공지 (사용자가 별도 사전 동의로 cover)
- Loki 텍스트 검색 UI 통합 (별도 작업)
- pg_partman 파티셔닝 (DELETE 비용 커지면 그때)
- LiveKit Cloud Analytics (self-hosted라 해당 없음)
