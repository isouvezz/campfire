# Escalation Log

> AI 에이전트가 막혔을 때 기록하고, 프로젝트 오너가 응답하는 채널입니다.
> CONSTITUTION.md 2절(Escalation Protocol)에 해당하는 상황에서 사용.
> AI는 기록 후 **다른 독립적인 작업으로 이동**하고 여기서 기다리지 않습니다.

---

## Status Legend
- 🔴 `Open` - 응답 대기
- 🟡 `In Discussion` - 논의 중
- 🟢 `Resolved` - 해결됨 (참고용 보존)
- ⚫ `Cancelled` - 취소됨

## Tags
- `[URGENT]` - 즉시 응답 필요 (블로킹 범위 큼)
- `[REVIEW-GATE]` - Review Gate 영역 승인 요청
- `[ADR-NEEDED]` - 새 ADR이 필요한 결정

---

## Template

```
## #N [YYYY-MM-DD] 제목
**Status**: 🔴 Open
**Tags**: [TAG1] [TAG2]
**Raised by**: AI (session ID or context)
**Related**: ROADMAP 항목, PR 번호, 관련 ADR

### Context
무엇을 하려 했고, 왜 멈췄는지 명확히.

### The Question
구체적인 질문 또는 결정 요청.

### Options
- **Option A**: 설명 / 장점 / 단점
- **Option B**: 설명 / 장점 / 단점
- **Option C**: 설명 / 장점 / 단점

### Recommendation
AI의 권장안과 이유.

### Impact if Delayed
응답이 늦어지면 영향받는 작업.

### Workaround
대기 중 AI가 진행할 수 있는 독립 작업.

---

### Response (프로젝트 오너 작성)
**Date**: YYYY-MM-DD
**Decision**: 선택한 옵션 또는 새로운 방향
**Rationale**: 이유
**Follow-up**: 후속 조치 (ADR 작성, CONVENTIONS 갱신 등)
```

---

## Active Issues

## #12 [2026-06-05] 채널 알림 ALL 레벨 enum + channelId 인덱스 — 운영 적용 승인 요청
**Status**: 🔴 Open
**Tags**: [REVIEW-GATE]
**Raised by**: AI (session: feat/notif-level-all, Task 1)
**Related**: `prisma/migrations/20260605120000_channel_notif_all/migration.sql`, 브랜치 `feat/notif-level-all`

### Context
채널 알림 레벨에 `ALL`(모든 메시지 알림) 값을 추가하는 스키마 변경을 생성했습니다(**DB 미적용 상태**):
- `ChannelNotifLevel` enum에 `ALL` 값 추가 (`ALTER TYPE ... ADD VALUE`)
- `channel_notification_settings` 테이블에 `channel_id` 인덱스 추가
- 기존 데이터 변경 없음(ADD VALUE + CREATE INDEX만), 데이터 손실 위험 없음

**⚠️ 트랜잭션 주의**: Postgres `ALTER TYPE ... ADD VALUE`는 동일 트랜잭션 내에서 해당 값을 바로 사용할 수 없습니다. Prisma `migrate deploy`는 마이그레이션마다 독립 트랜잭션으로 적용하므로 이 마이그레이션 단독 파일로 안전합니다.

### The Question
이 마이그레이션을 운영에 적용해도 될지 승인 요청.

### Impact if Delayed
구현 코드(ALL 레벨 알림 전송 로직)는 빌드 가능하나, 실제 동작/배포는 마이그레이션 적용 전까지 불가.

---

## #11 [2026-06-04] 채널 알림 레벨 마이그레이션 운영 적용 승인 요청
**Status**: 🔴 Open
**Tags**: [REVIEW-GATE]
**Raised by**: AI (session: feat/channel-notif-level, Task 1)
**Related**: `prisma/migrations/20260604120000_channel_notification_setting/migration.sql`, 브랜치 `feat/channel-notif-level`

### Context
채널별 알림 수준(MENTIONS/NONE) 퍼유저 설정 기능 구현 중. Review Gate 영역(Prisma migration)에 해당하는 스키마 변경을 생성했습니다(**DB 미적용 상태**):
- 신규 `ChannelNotifLevel` enum (`MENTIONS`, `NONE`)
- 신규 `channel_notification_settings` 테이블 (userId+channelId unique, 양방향 FK cascade)
- 기본값 `MENTIONS` = 현재 동작과 동일 (row 없음 = MENTIONS로 처리), 데이터 손실 없음

### The Question
이 마이그레이션을 운영에 적용해도 될지 승인 요청.

### Impact if Delayed
구현 코드는 계속 빌드 가능하나, 기능 동작/배포는 마이그레이션 적용 전까지 불가.

---

## #10 [2026-05-29] likelion SSO 핸드오프 — prod 배포됨(dormant), 활성화는 외부 합의 대기
**Status**: 🟡 In Discussion (오너 세션 내 승인으로 prod 배포 완료, 활성화 대기)
**Tags**: [REVIEW-GATE]
**Raised by**: AI (session: feature/likelion-sso-handoff)
**Related**: spec `docs/superpowers/specs/2026-05-29-likelion-sso-handoff-design.md`, plan `docs/superpowers/plans/2026-05-29-likelion-sso-handoff.md`, PR #46

### Context
bootcamp.likelion.net에서 서명된 핸드오프 토큰으로 campfire에 원버튼 입장(계정 있으면 로그인, 없으면 자동가입+수강등록)하는 likelion SSO를 구현했다. 멀티 프로바이더 입구(LOCAL/LIKELION/SAAS)를 두되 세션은 기존 NextAuth JWT로 통일.

**2026-05-30 업데이트 — prod 배포 완료(dormant):** 코드+마이그레이션이 prod(campfire.likelion.net)에 배포됨. `external_identities` 테이블 + `password_hash` nullable **DB 적용 완료**(migration drift 없음, 적용=47). `/sso/likelion` 라우트 live(토큰 없으면 `/login?error=sso` 공개도메인 리다이렉트 확인). **단 `LIKELION_SSO_SECRET` 미주입이라 토큰 동반 요청은 500 → 기능 dormant(일반 사용자 영향 없음).** 배포 과정 사고: 워크트리 배포가 rsync --delete로 서버 시크릿(dbsystem.pub·slack_webhook_url) 삭제 → 복구 완료([[reference_deploy_from_worktree_wipes_secrets]]).

### 완료 (배포됨)
- ✅ Prisma 마이그레이션 운영 적용 (`external_identities` + `AuthProvider` enum + `password_hash` DROP NOT NULL).
- ✅ NextAuth 인접 변경(passwordHash null 가드 4곳: web auth.ts/login/me-password + admin auth.ts/login) + 세션쿠키 헬퍼 추출.
- ✅ `/sso/likelion` 라우트 배포, 공개도메인 리다이렉트.

### 활성화에 남은 것 (외부/ops — 이거 전까지 dormant)
1. **`LIKELION_SSO_SECRET` 운영 env 주입** — 없으면 토큰 동반 요청 500.
2. **likelion 백엔드 합의/구현**: bootcamp 측이 핸드오프 토큰 **발급+HS256 서명** / 시크릿 공유 / payload 필드(`sub,email,name,classId,role?,iat,exp,jti`) 확정 / campfire `classId` ↔ likelion 강의 식별자 매핑 주체.

### SaaS (후속, 별도 트랙)
glob-saas-site는 현재 third-party SSO 불가(first-party email/pw 로그인만, public 키/JWKS 미노출). SaaS 연동하려면 백엔드가 (1) OAuth/OIDC authorize, (2) JWKS/public 키, (3) 서버-to-서버 introspection 중 하나 + 핸드오프 서명을 제공해야 함. 코드는 provider 추상화(`resolveExternalLogin`)로 `/sso/saas` 추가만 하면 재사용 가능하게 설계됨.

### Impact if Delayed
코드는 빌드/머지 가능하나, 마이그레이션 적용·시크릿 공유·likelion 측 토큰 발급 전까지 실제 입장은 불가.

---

## #9 [2026-05-28] JWT 표시이름·권한 stale — auth.ts jwt 콜백 TTL 재동기화 (Review Gate)
**Status**: 🟡 In Discussion (오너 세션 내 승인 → PR 검토 대기)
**Tags**: [REVIEW-GATE]
**Raised by**: AI (표시이름 변경이 강의/음성에 반영 안 되는 버그 디버깅)
**Related**: `apps/web/src/lib/auth.ts`(jwt 콜백), 신규 `apps/web/src/lib/auth-claims.ts`(+test), PR(브랜치 `fix/jwt-name-refresh`)

### Context
표시이름(User.name) 변경 시 채팅(메시지 user.name DB 조회)은 갱신되나, 강의(LiveKit)·음성·socket-token·breakout은 `session.user.name`(NextAuth JWT)을 사용 → JWT가 로그인 시점 값으로 동결돼 옛 이름 표시. role도 동일하게 stale(권한 변경 미반영 = 보안 우려). 근본 원인: jwt 콜백이 name을 한 번만 박고 갱신 안 함.

### 변경 (Tier 1 auth 로직 — 오너 승인 필요 영역)
- jwt 콜백이 `resolveJwtClaims`로 name·role을 **TTL 5분** 주기로 DB 재동기화. 매 요청 DB 조회를 5분 1회로 제한. 로직은 `auth-claims.ts`로 분리해 단위테스트(8).
- 효과: 이름/권한 변경이 최대 5분 내 강의·음성·소켓까지 반영, 재로그인 불필요.

### 승인 경과
- 2026-05-28 오너(재헌) 세션 내 구두 승인("A 옵션 TTL 5분으로 진행"). auth 핵심이라 자체 머지 대신 **PR로 올려 검토** 요청. 로그인/세션 회귀 없는지 확인 후 머지 바랍니다.

## #8 [2026-05-27] OCI object lifecycle 정책 적용 — object storage 서비스 권한(IAM) 필요
**Status**: 🔴 Open
**Tags**: [REVIEW-GATE]
**Raised by**: AI (인프라 부채정리 — terraform drift)
**Related**: `infra/terraform/main.tf` `oci_objectstorage_object_lifecycle_policy.uploads_lifecycle`

### Context
DB 일일 백업(`campfire/db/` 30일 자동삭제) lifecycle 정책이 config엔 있으나 **한 번도 apply 안 됨**(import 시 OCI에 객체 없음 확인). → OCI의 일일 DB 백업이 **30일 자동삭제 없이 누적 중**일 수 있음. terraform apply로 생성 시도했으나 차단:
`400-InsufficientServicePermissions: Permissions granted to the object storage service principal "objectstorage-ap-seoul-1" to this bucket are insufficient.`

### The Question
OCI object lifecycle 정책은 **object storage 서비스 프린시펄에 버킷 관리 권한(IAM)** 이 있어야 동작. 콘솔에서 IAM 정책 추가 필요(owner).

### 조치 (owner, 콘솔)
IAM → Policies에 추가(예):
`Allow service objectstorage-ap-seoul-1 to manage object-family in compartment <campfire compartment>`
추가 후 알려주시면 `terraform apply -target=oci_objectstorage_object_lifecycle_policy.uploads_lifecycle`로 적용해 30일 정리 활성화. (그 전까지 백업은 누적 — 디스크/비용 영향 미미하나 방치 X.)
**참고**: 부트볼륨 백업정책 할당은 같은 정리에서 적용 완료. 이거 하나만 IAM 대기.

## #7 [2026-05-26] 운영 DB 분리 — OCI managed PostgreSQL(HA) 비용·진행 승인 요청
**Status**: 🟢 Resolved
**Response**: 2026-05-27 오너 승인 → 한도 증설 → apply(E5.Flex/단일AD 보정) → cutover 완료. 앱이 managed PG(HA)+PgBouncer 사용 중. health 전부 통과, pgbouncer 경유 데이터(213/9447) 일치, 브라우저 로그인·채널·메시지 정상 검증. 잔여: 구 postgres orphan 정리·ADR-008(Phase 5, 안정 확인 후). [[project_db_separation_cutover_pending]]
**Tags**: [REVIEW-GATE] [ADR-NEEDED]
**Raised by**: AI (DB 분리 brainstorm→spec→plan 세션)
**Related**: spec `docs/superpowers/specs/2026-05-26-db-separation-design.md`, plan `docs/superpowers/plans/2026-05-26-db-separation.md`, ADR-008(예정)

### Context
DB가 웹서버와 동거 중(2 vCPU/11GB 단일 호스트). 1000 동접 실운영 목표에서 ①2 vCPU 경합 ②단일 장애점 ③web 침해 시 DB 블래스트 반경 ④리소스 격리 부재가 리스크. **OCI managed PostgreSQL(HA)로 분리** 설계·plan 완료. Phase 0(OCI 사실 검증) 끝냄 — HA(99.99% SLA, RTO<2분, RPO0), PG16 지원, 내장풀러 없음→PgBouncer, private+TLS verify-full, terraform `oci_psql_db_system` 확인.

### The Question
**terraform `apply`(실 리소스 생성)·운영 cutover 진행 전 비용/사이징 승인.** OCPU·스토리지 정확 단가는 Oracle 가격 페이지 봇 차단으로 미확보 → **오너가 OCI Cost Estimator/콘솔로 월비용 확정** 필요.

### Options
- **Option A (권장)**: 초기 사이징 **4 OCPU / 32GB / storage 256GB / instance_count=2(HA)**, shape `PostgreSQL.VM.Standard.E4.Flex`. loadtest로 조정. HA는 단일 대비 약 2배 비용.
- **Option B**: 단일 노드 + PITR로 시작(비용 절반), 트래픽 증가 시 HA 승급. (브레인스토밍에선 HA 선택했으나 비용 보고 재고 가능)
- **Option C**: 분리 보류, 동거 유지하되 즉시 완화책(off-host 백업 검증 + web/api `mem_limit`)만 적용.

### 승인 시 다음 단계
plan Phase 1(terraform apply)→Phase 3(점검윈도우 cutover). 둘 다 사람 게이트로 별도 일정 합의.

### 진행 경과 (2026-05-26)
- 오너 승인 → `terraform apply -target` 시도(`-target`으로 DB 리소스 4개만, drift 회피).
- **네트워킹 3개 생성 완료**: `oci_core_route_table.db_private`·`oci_core_security_list.db`·`oci_core_subnet.db_private`(무료, 과금 0, state 반영됨).
- **❌ DB system은 OCI 서비스 한도로 차단**: `400-LimitExceeded: dbsystem-count`. 테넌시의 PostgreSQL DB System 한도가 0(미사용 서비스 기본).
- **🔴 필요 조치(오너)**: OCI 콘솔 → Limits, Quotas and Usage → **"PostgreSQL DB System(dbsystem-count)" 한도 증설 요청**(ap-seoul-1). 승인까지 시간 소요 가능.
- 한도 승인 후 재실행: `cd infra/terraform && terraform apply -target=oci_psql_db_system.campfire`(네트워킹은 이미 있어 DB만 생성). 비번은 tfvars에 기록됨.

### ✅ apply 성공 (2026-05-26, 한도 증설 후)
한도 증설 후 재apply에서 추가 차단 2개를 더 넘겨 **HA PostgreSQL 생성 완료**:
- `E4 feature 미활성` → shape를 `PostgreSQL.VM.Standard.E5.Flex`로(테넌시 가용·활성).
- `isRegionallyDurable` 단일 AD(ap-seoul-1) 미지원 → `false` + storage `availability_domain` 지정.
- 결과: `campfire-db`, **instance_count=2(HA)**, `E5.Flex.4.32GB`(4 OCPU/32GB), private IP `10.0.2.224`(db subnet 10.0.2.0/24). **⚠️ 시간당 과금 시작됨.**

### 남은 단계(cutover, 점검 윈도우)
1. OCI 콘솔에서 CA 인증서 `dbsystem.pub` 다운로드 → `infra/docker/pgbouncer/`(서버).
2. 서버 `.env`: `PG_HOST`(엔드포인트), `DIRECT_URL`(managed PG 직결+sslrootcert) 설정.
3. 점검 윈도우: `pg_dump`(현 컨테이너)→managed PG restore.
4. `feat/db-cutover-prep` → main 머지 후 배포.
5. 검증: loadtest 1000·페일오버·복원(plan Phase 4).
- **Status 갱신**: 비용/한도 게이트 해소, cutover 일정만 남음.

## #6 [2026-05-26] 도메인 대신 IP로 리다이렉트 — APP_URL/NEXTAUTH_URL이 IP로 고정
**Status**: 🟢 Resolved
**Response**: 2026-05-26 오너 승인 → ① auth.ts `trustHost:true` ② deploy.sh 템플릿 APP_URL을 `PUBLIC_APP_URL`(기본 도메인) ③ 운영 .env APP_URL→`https://campfire.likelion.net`. 배포 후 운영 검증: `campfire.likelion.net/login`→도메인 유지(IP 안 튕김) 확인.
**Tags**: [REVIEW-GATE] [URGENT]
**Raised by**: AI (URL 검수 요청)
**Related**: `infra/deploy.sh:91`, `infra/docker/docker-compose.prod.yml`(92/82/93/133/159), `apps/web/src/lib/auth.ts`, 운영 `.env`(APP_URL)

### Context
도메인(`https://campfire.likelion.net`) 접속 시 일부 흐름(로그인 후/세션 리다이렉트)이 **IP(`https://152.70.246.166`)로 튕김**. 코드 검수 결과:
- **앱 코드는 정상** — IP 하드코딩 없음. 네비게이션은 `window.location.origin`·`router.push('/...')`·`new URL('/', nextUrl)`로 현재 URL/요청 기반.
- **원인은 인프라 환경설정**: `deploy.sh:91`이 `APP_URL=https://$SERVER_IP`(배포 인자=IP)로 APP_URL을 IP로 고정 → docker-compose가 이를 `NEXTAUTH_URL`(:92), `NEXT_PUBLIC_API_URL`(:82/93), `CORS_ORIGIN`(:133), 어드민 `NEXTAUTH_URL`(:159, `${APP_URL}/admin`)에 주입 → **NextAuth의 canonical URL이 IP**라 도메인 접속이어도 IP로 리다이렉트. nginx는 도메인 Host를 전달하지만 NEXTAUTH_URL=IP가 우선.

### The Question
다음 수정을 승인해 주세요(전부 금지영역이라 미수정 상태):
1. **`deploy.sh`**: `APP_URL=https://$SERVER_IP` → 도메인 환경변수화. 예: `APP_URL="${PUBLIC_APP_URL:-https://campfire.likelion.net}"` (개발/운영 서버별 `PUBLIC_APP_URL` 주입, 추후 분리 대비).
2. **`apps/web/src/lib/auth.ts`**: `trustHost: true` 추가 → NextAuth가 고정 NEXTAUTH_URL 대신 요청 Host(현재 URL)를 신뢰 → 도메인/개발 환경 자동 추종(robust).
3. 운영 `.env`의 `APP_URL`을 도메인으로 갱신(CORS·LiveKit webhook 등 고정분도 도메인).

### Options
- **A**: ①+②+③ 모두 (정석, dev/prod 분리까지 대비). 작업량 중간, 금지영역 3곳.
- **B**: ②(trustHost)만 — 코드 1줄, 가장 안전. NextAuth가 요청 Host 추종해 즉시 도메인 리다이렉트. APP_URL 자체는 IP로 남아 CORS/webhook엔 영향(점검 필요).
- **C**: ①+③(APP_URL 도메인화)만 — env 정합. trustHost 없이도 NEXTAUTH_URL=도메인이라 해결. 단 dev/prod 서버 분리 시 매번 APP_URL 주입 필요.

### Recommendation
**A** 권장. ②(trustHost)로 "현재 URL 기반" 리다이렉트를 보장하고, ①③으로 CORS·webhook 등 고정 URL을 도메인 env로 정리하면 개발/운영 분리에도 견고. LiveKit webhook URL이 APP_URL 기반인지(내부 IP 사용 중일 수 있음) 적용 시 함께 확인.

### Impact if Delayed
로그인/세션 리다이렉트가 IP 노출 + self-signed cert 경고 재현 가능성, 도메인 일관성 저하. 기능 자체는 동작하나 UX·신뢰도 영향.

### Workaround
없음(인프라 설정). 코드 측은 이미 현재 URL 기반이라 추가 작업 불필요.

---

## #5 [2026-05-26] 카메라 캡쳐 모니터링 — Prisma 마이그레이션 승인 요청
**Status**: 🟢 Resolved
**Response**: 2026-05-26 오너 승인 → feat/camera-capture-monitoring main 머지 + deploy.sh로 마이그레이션 적용. 추가 컬럼·테이블 모두 nullable/신규(데이터 손실 없음).
**Tags**: [REVIEW-GATE]
**Raised by**: AI (camera-capture-monitoring 구현, Task 1)
**Related**: `docs/superpowers/plans/2026-05-26-camera-capture-monitoring.md` Task 1, `prisma/migrations/20260526000000_add_capture_skips/migration.sql`, 브랜치 `feat/camera-capture-monitoring`

### Context
캡쳐 스킵 로깅 & 매니저 모니터링 기능 구현 중. Review Gate 영역(Prisma migration)에 해당하는 스키마 변경을 생성했습니다(**DB 미적용 상태**):
- 신규 `capture_skips` 테이블 + `CaptureSkipReason` enum
- `captures` 테이블에 nullable `face_confidence`(DOUBLE PRECISION)·`face_box`(JSONB) 컬럼 추가(미래 얼굴인식 placeholder, 현재 write 없음)

### The Question
이 마이그레이션을 운영에 적용해도 될지 승인 요청. (코드 구현은 마이그레이션 적용 없이 진행 가능 — 적용은 배포 시점에 owner 승인 후.)

### Impact if Delayed
구현 코드는 계속 빌드 가능하나, 기능 동작/배포는 마이그레이션 적용 전까지 불가.

---

## #4 [2026-05-07] deploy.sh 부분 실패 시 prisma migrate 침묵 누락
**Status**: 🟢 Resolved
**Tags**: [URGENT]
**Raised by**: AI (session 16-28 follow-up — PR #131~#135 배포 검증)
**Related**: `infra/deploy.sh` (step 5/6), `infra/scripts/health-check.sh`, PR #131(#trigger), PR #132(#cadvisor v0.56.2)

### Context
PR #131 (enrollment 삭제 시 그룹 멤버십 cascade DB trigger) + PR #132 (cadvisor v0.56.2) 머지 후 배포에서 다음 시퀀스가 발생함:

1. `[5/8] 서비스 시작` 단계의 `docker compose up -d`가 cadvisor v0.56.2 이미지 unpullable로 실패 → outer `set -euo pipefail`이 비제로 종료 catch
2. **이 시점에 `[6/8] Prisma 마이그레이션`은 실행되지 않음** — 단계 순서상 step 6이 step 5 뒤에 있기 때문
3. Agent가 수동 복구로 cadvisor v0.50.0 rsync + `docker compose up -d`만 실행 → migration step 누락
4. PR #131의 `20260507200000_enrollment_delete_trigger_groups` 마이그레이션이 운영 DB에 미적용 상태로 약 30분 방치 (코드는 trigger 존재 가정으로 머지됨)
5. 검증 단계에서 발견 → `prisma migrate deploy` 수동 실행으로 trigger `enabled` 확인

운영상 우려: 이 30분 사이 enrollment가 삭제되었다면 그룹 멤버십이 stale로 남았을 수 있음. (실제로는 운영 트래픽 없는 시간이라 다행히 영향 없음)

### The Question
deploy.sh의 마이그레이션 누락 가드를 어떻게 강화할 것인가?

### Options
- **Option A**: `[6/8] migration`을 `[5/8] 서비스 시작` **앞으로** 이동 (postgres만 먼저 띄우고 migration → 나머지 서비스)
  - 장점: app 컨테이너가 항상 최신 schema에서 시작 (런타임 schema mismatch 위험 0)
  - 단점: deploy 단계 재구성, migration 실패 시 롤백 시점이 달라짐 (이전 이미지로만 롤백, schema는 forward-only)
- **Option B**: `health-check.sh`에 migration drift 검사 추가 (`SELECT count(*) FROM _prisma_migrations` vs `ls prisma/migrations | wc -l`)
  - 장점: 변경 최소, 기존 자동 롤백 메커니즘이 자동으로 작동 (drift 발견 시 health 실패 → 롤백)
  - 단점: 이미 step 5에서 죽으면 health-check 자체에 안 도달 — drift 가드가 작동 안하는 케이스 존재
- **Option C**: deploy.sh의 모든 step을 idempotent하게 바꾸고, 실패 시 "재실행하면 이어진다" 보장 + 매뉴얼 복구 시 deploy.sh 재실행을 표준 절차로 명문화
  - 장점: 코드 변경 최소, 운영 절차로 해결
  - 단점: 휴먼 에러 의존도 여전 (이번에 그 휴먼 에러로 발생한 사건임)
- **Option D**: A + B 조합 — migration을 postgres만 띄운 직후 실행하고, health-check도 migration drift를 별도로 체크 (이중 가드)
  - 장점: 어느 한쪽이 깨져도 다른 쪽이 잡음
  - 단점: 작업량 가장 많음 (그래도 ~50줄)

### Recommendation
**Option D** 권장. 이번 사건은 "deploy 도중 임의 단계에서 죽으면 후속 step이 누락"이라는 일반화된 위험을 드러냄. migration은 schema-app drift 발생 시 운영 데이터 손상으로 직결되므로 다른 step보다 가드를 두텁게 두는 게 합리적. 작업량도 부담스럽지 않음.

부수적으로 step 5 직전에 `docker compose --env-file .env config --quiet` + 모든 image pull 사전 검증을 한 줄 추가하면 cadvisor v0.56.2 같은 이미지 누락이 빌드 시점에 탐지됨.

### Impact if Delayed
즉시 위험은 없으나 다음 schema-changing PR이 동일한 시나리오(중간 단계 실패 + 수동 복구)에 걸리면 운영 데이터 정합성 손상 가능. 다음 schema migration PR 진입 전 처리 권장.

### Workaround
- 매뉴얼 복구 시 `prisma migrate deploy` 수동 실행 체크리스트화 (`memory/feedback_predeploy_pr_check.md`에 인접해 동일 패턴으로 메모리 적재 가능)
- 또는 부분 실패 시 deploy.sh 재실행 (현 step 6은 idempotent하게 작성되어 있음)

---

### Response
**Date**: 2026-05-07
**Decision**: Option D 채택 (migration 위치 이동 + health-check drift 검사 이중 가드 + 외부 이미지 사전 풀)
**Rationale**: schema-app drift는 운영 데이터 손상으로 직결되므로 다른 step보다 가드를 두텁게 둘 가치가 있음. 작업량 부담 적음.
**Follow-up**:
- `infra/deploy.sh` 재구성: [5/9] postgres+redis만 먼저 `--wait`로 healthy 대기 → [6/9] migration → [7/9] 전체 서비스 시작
- `infra/deploy.sh` step 3.6 신설: `docker compose config --quiet` + `pull --ignore-buildable` (cadvisor v0.56.2 같은 image-not-found 사고 조기 감지)
- `infra/scripts/health-check.sh`에 migration drift 검사 추가: 파일시스템 마이그레이션 수 ↔ `_prisma_migrations` 적용 수 비교, 불일치 시 health 실패 → 자동 롤백

---

## #3 [2026-04-22] LiveKit 화상 통합 승인 요청
**Status**: 🟢 Resolved
**Tags**: [REVIEW-GATE]
**Raised by**: AI (Phase 1 Week 3 화상 통합)
**Related**: ROADMAP Phase 1 Week 3, ADR-004

### Context
LiveKit 기반 화상 통합을 구현했습니다. Tier 1 영역(livekit)에 해당합니다.

### The Question
다음 구현을 승인해 주세요:
1. `apps/web/src/app/api/livekit/token/route.ts` — LiveKit 토큰 발급 (enrollment 검증, 역할별 권한)
2. `apps/web/src/features/video/` — 화상 UI (VideoRoom, VideoPanel, useLiveKit)
3. 탭 전환 시 화상 연결 유지 (display:hidden 방식)

### Implementation Summary
- POST /api/livekit/token: enrollment 확인 → AccessToken 발급 (강사: 화면공유 가능, 학생: 카메라/마이크만)
- LiveKit React SDK (@livekit/components-react) 기반 VideoConference 컴포넌트
- 화상 탭 → 채팅 탭 전환 시 LiveKit 연결 유지 (DOM hidden, 연결 끊지 않음)
- Docker Compose에 LiveKit 서버 이미 포함 (devkey/secret)

---

## #2 [2026-04-22] NextAuth 인증 로직 승인 요청
**Status**: 🟢 Resolved
**Tags**: [REVIEW-GATE]
**Raised by**: AI (Phase 1 Week 1 인증 구현)
**Related**: ROADMAP Phase 1 Week 1, `apps/web/src/lib/auth.ts`, `apps/web/src/middleware.ts`

### Context
NextAuth v5 (Auth.js beta) 기반 Credentials 인증을 구현했습니다. Tier 1 영역(auth 로직)에 해당합니다.

### The Question
다음 인증 구현을 승인해 주세요:
1. `apps/web/src/lib/auth.ts` — Credentials provider, JWT 콜백, 세션 콜백, authorized 콜백
2. `apps/web/src/middleware.ts` — 미인증 시 /login 리다이렉트
3. `apps/web/src/app/api/auth/[...nextauth]/route.ts` — NextAuth API 라우트
4. `prisma/seed.ts` — 테스트 계정 시딩 (admin/instructor/student, 비밀번호: password123)

### Implementation Summary
- 이메일+비밀번호 Credentials 인증 (ADR-002 기반)
- JWT 전략, httpOnly 쿠키
- 미인증 → /login 리다이렉트 (middleware)
- 로그인된 상태에서 /login → / 리다이렉트
- 세션에 id, role 포함

---

## #1 [2026-04-22] Prisma 초기 스키마 및 CI/CD 승인 요청
**Status**: 🟢 Resolved
**Tags**: [REVIEW-GATE]
**Raised by**: AI (Phase 1 Week 1 모노레포 셋업)
**Related**: ROADMAP Phase 1 Week 1, `apps/api/prisma/schema.prisma`, `.github/workflows/ci.yml`

### Context
Phase 1 Week 1 모노레포 셋업 중 Review Gate 영역에 해당하는 두 가지 파일을 생성했습니다:
1. `apps/api/prisma/schema.prisma` — User, Class, Enrollment, Channel, Message 초기 스키마
2. `.github/workflows/ci.yml` — typecheck + lint + test CI 파이프라인 (작성 예정)

### The Question
PR에 포함된 Prisma 스키마와 CI 파이프라인을 승인해 주세요.

### Recommendation
architecture.md의 데이터 모델 설계를 그대로 반영했습니다. CONVENTIONS.md의 DB 네이밍 규칙(snake_case, 복수형)을 준수했습니다.

### Impact if Delayed
Week 1 나머지 작업(NextAuth 로그인, 레이아웃)은 스키마 없이도 UI 작업 가능하므로 블로킹은 아닙니다.

### Workaround
스키마 승인 대기 중 UI 레이아웃 및 인증 UI 작업 진행 가능.

---

## Resolved (최근 10개)

(해결된 이슈를 여기로 이동. 10개 초과 시 `docs/archive/escalations-YYYY-MM.md`로 이관)

---

## Example (참고용, 실제 사용 시 삭제)

## #1 [2026-04-22] LiveKit token 만료 정책 결정 필요
**Status**: 🟢 Resolved
**Tags**: [ADR-NEEDED]
**Raised by**: AI (Week 3 화상 통합 작업 중)
**Related**: ROADMAP Phase 1 Week 3, `apps/api/src/livekit/token.ts`

### Context
LiveKit Access Token 생성 시 만료 시간 설정이 필요합니다. 강의는 보통 2~3시간이지만 연장 가능성이 있고, 중간에 재연결할 때 토큰이 만료되면 UX가 나빠집니다. 보안상 무제한 토큰은 부적절합니다.

### The Question
Token 만료 시간을 어떻게 설정할 것인가?

### Options
- **Option A**: 3시간 고정, 만료 5분 전 자동 갱신 API 호출
  - 장점: 구현 단순, 대부분의 강의 커버
  - 단점: 긴 강의(4시간+)에서 갱신 실패 시 중단 가능
- **Option B**: 강의 예정 종료시각 + 30분 유예
  - 장점: 강의별 맞춤, 보안성 우수
  - 단점: 강의 스키마에 예정 종료시각 필드 추가 필요
- **Option C**: 24시간 유효, 세션 로그아웃 시 revoke
  - 장점: UX 가장 매끄러움
  - 단점: 토큰 유출 시 피해 범위 큼, revoke 메커니즘 복잡

### Recommendation
**Option B** 권장. 강의 예정 종료시각은 어차피 스케줄링·알림에도 필요한 필드이고, 보안과 UX 균형이 가장 좋습니다.

### Impact if Delayed
Week 3 화상 통합 작업 중단. 우회 작업(채팅 스레드 기능)으로 전환 가능.

### Workaround
Week 2 Chat Core 추가 기능(스레드) 진행 중.

---

### Response
**Date**: 2026-04-22
**Decision**: Option B 채택
**Rationale**: 예정 종료시각 필드는 출석 체크·녹화 종료·알림에도 재사용 가능. 30분 유예는 연장 수업 대응에 충분.
**Follow-up**:
- ADR-007 작성 (LiveKit Token 정책)
- Class 스키마에 `scheduledEndAt` 필드 추가
- `apps/api/src/livekit/token.ts`에 로직 구현
