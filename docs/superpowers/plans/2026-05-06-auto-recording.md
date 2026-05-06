# 화상 강의 자동 녹화 — Implementation Plan

- **Spec**: `docs/superpowers/specs/2026-05-06-auto-recording.md`
- **ADR**: `docs/adr/007-egress-scaling.md` (인프라 별건)
- **상태**: Approved
- **Tier**: 1 (schema + 운영 cutoff)

## PR 분할

### PR α — Recording 모델 + Webhook 정합 + S3 cutoff (반나절 ~ 1일)

**파일**:
- `prisma/schema.prisma` — `Recording` 모델 + enum 2개 추가
- `prisma/migrations/{timestamp}_add_recording/migration.sql`
- `apps/web/src/app/api/v1/livekit/webhook/route.ts` — egress_started/_updated/_ended 핸들러에 Recording upsert/update 로직 추가 (기존 AuditLog 적재는 유지)
- `apps/admin/src/app/recordings/page.tsx` — S3 listing → DB query로 전환
- `apps/admin/src/app/api/v1/admin/recordings/route.ts` — DB query 기반 API + presigned URL helper
- `apps/admin/src/lib/oci-presigned-url.ts` (신규) — OCI presigned URL 생성 helper
- `infra/scripts/cutoff-recordings.sh` (신규) — S3 객체 일괄 삭제 스크립트
- `apps/web/src/app/api/v1/recording/__tests__/recording.test.ts` (가능하면) 또는 webhook unit test

**검증**:
- `prisma migrate dev` 로컬에서 정상 적용
- mock egress webhook payload(started/updated/ended)로 webhook handler 테스트 — Recording row가 정확히 STARTING → ACTIVE → COMPLETED 전이
- admin /recordings 빈 상태 표시 (DB 빈 상태)
- admin /recordings 페이지에서 ACTIVE / COMPLETED / FAILED 행 시각화

**운영 적용**:
- migration deploy (자동) — Recording 테이블만 신규
- cutoff 스크립트 별도 1회 실행 (사용자 확인 후)

### PR β — 자동 트리거 + 수동 UI 제거 + admin 응급 정지 (반나절)

**파일**:
- `apps/web/src/app/api/livekit/token/route.ts` — `recording.enabled` 체크 + RoomServiceClient.createRoom + `egress.room` 옵션 + AlreadyExists 무시
- `apps/web/src/app/api/v1/recording/route.ts` — POST 핸들러 제거. DELETE는 `session.user.role !== 'ADMIN'`일 때 403, audit `RECORDING_EMERGENCY_STOP` 기록 + 진행 중 Recording row를 status=ABORTED로 marker 남김
- `apps/web/src/features/video/components/VideoRoom.tsx` — 녹화 시작/정지 버튼 + toggleRecording state 제거
- `apps/admin/src/app/recordings/page.tsx` — status=ACTIVE 행에 응급 정지 버튼 추가, 클릭 시 confirm dialog → DELETE /api/v1/recording 호출
- (선택) audit action enum에 `RECORDING_EMERGENCY_STOP` 명시

**검증**:
- 로컬: 강사 token 요청 → LiveKit 룸 정보에서 egress 옵션 확인 (`livekit room info` CLI), 첫 publisher join 시 egress_started webhook → DB row 생성
- VOICE 채널 token 요청에는 createRoom 호출 안 됨 (token route에 `class-${classId}` room name 분기)
- recording.enabled=false 후 token 요청 → createRoom egress 옵션 없음 → publisher join에도 녹화 안 시작
- 강사가 DELETE 직접 호출 → 403
- admin /recordings에서 ACTIVE row 응급 정지 → audit + status=ABORTED + LiveKit egress 정지

**운영 적용**: NO_CACHE=1 deploy, health check, 테스트 클래스에서 강의 1건 시작 → 종료 후 admin /recordings에 COMPLETED row 확인

## 의존성

- PR α 머지 후 PR β 진행 (β는 Recording 모델을 admin 응급 정지에서 사용)
- ADR-007 Phase 1 (egress 호스트 분리)은 본 PR α/β와 독립적으로 진행 — 단, **운영 적용 전 사용자에게 동시 강의 1~2건 제한 정책 안내** 필요

## 위험 요소

| 항목 | 영향 | 완화 |
|---|---|---|
| webhook 누락 → DB row 영원히 STARTING/ACTIVE | admin /recordings에 stale row | reconciliation cron(ADR-007 Action Item) — 본 PR 범위 외, 별 작업 |
| 단일 호스트 capacity 초과 | 강의 자체 끊길 위험 | 동시 강의 정책 안내 + 운영 capacity alert (ADR-007 Phase 1 우선 진행 권장) |
| cutoff 스크립트 실수 | 의도치 않은 객체 삭제 | dry-run flag 필수, 사용자 확인 후 실 삭제 |
| createRoom AlreadyExists 처리 누락 | 첫 호출만 성공, 두 번째부터 500 에러 | 명시 try/catch + LiveKit 에러 코드 확인 |

## 검증 체크리스트

- [ ] PR α: Recording 모델 migration, webhook handler 단위 테스트, admin DB query 전환
- [ ] PR α: cutoff 스크립트 dry-run + 운영 실 삭제
- [ ] PR β: token route auto-egress, VideoRoom 버튼 제거, DELETE admin only, 응급 정지 UI
- [ ] 로컬 시나리오 5건 (강사 join / 학생 join / leave / VOICE 토큰 / recording.enabled=false / 응급 정지) 모두 통과
- [ ] 운영 deploy + 1차 강의 테스트 (사용자 진행)
- [ ] WORKLOG 갱신
