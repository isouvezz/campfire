# 야간 자율 리뷰·보완 로그 (2026-05-30, ~10:00 KST까지)

브랜치: `review/overnight-improvements` (origin/main 기준). **배포·머지 금지 — 검증 통과분만 브랜치 커밋, 아침 승인 후 배포.**

## 경계
- prod 배포·main 머지·운영 데이터/시크릿 변경 금지.
- Review Gate(적용된 마이그레이션, NextAuth core, deploy.sh) 위험 변경 금지(리뷰만).
- 각 보완: 테스트 동반·`pnpm verify`(또는 해당 패키지 typecheck+test+lint) 통과 후 커밋. 깨지면 되돌림.
- 막히면 로깅하고 다음 영역으로(루프 종료 안 함).

## 커버 대상 (우선순위)
1. [진행중] SSO (오늘 작업): handoff-token, jti-store, resolve-external-login, /sso/likelion, session-cookie, passwordHash 가드, 미들웨어
2. [ ] 인증 인접: auth.ts, /api/login, me/password, admin auth
3. [ ] chat / socket
4. [ ] video / livekit
5. [ ] presence / camera
6. [ ] api 스케줄러 / cron
7. [ ] shared 계약 / 공통 유틸
8. [ ] admin 앱

## 이터레이션 로그
### Iter 1 ✅ — SSO 다관점 적대적 리뷰 + 하드닝
3관점(보안/정합성·엣지/코드품질) 서브에이전트 리뷰. 교차검증된 고가치 보완 적용(단위테스트 21 PASS, typecheck/lint clean):
- **[CRITICAL] exp 필수화** — jwt.verify는 exp 없으면 만료검증 skip → jti TTL(120s) 후 무기한 replay. `verifyLikelionToken`에서 exp 없으면 거부.
- **[HIGH] jti TTL을 토큰 exp 기반 산출** — 하드코딩 120s가 exp>120s면 replay 창. `claims.exp - now + grace`로 변경.
- **[HIGH] open redirect 차단** — `publicOrigin`이 위조 가능한 x-forwarded-host 신뢰 → NEXTAUTH_URL(설정값) 우선 사용.
- **[CRITICAL] ADMIN email 자동연결 차단** — 외부 토큰이 임의 email로 admin 계정 탈취 가능 → ADMIN 계정은 SSO 자동연결 거부.
- **[MEDIUM] byId-null fallback → throw** — 고아 ExternalIdentity 시 합성 USER 세션(권한강등) 대신 fail-closed.
- **[HIGH] 동시 신규생성 P2002 graceful 재시도** — 경합 시 재조회 수렴(로그인 안 깨짐).
- 빈 email/name 거부, 토큰 길이 가드(4096), numeric sub 테스트.

**의도적 보류(이유):**
- iss/aud 검증 강제 — likelion이 claim 추가해야 함(지금 넣으면 현 토큰 다 깨짐). → 연동 문서 권고로 이관 예정.
- rate-limit(/sso/likelion), jti-store 재접속 견고화(stt-pool 패턴), 구조 리팩터(publicOrigin/prismaDeps 공용화, enrollment를 route로 이동해 provider-agnostic화, dead role 필드) → Iter 2.

### Iter 2 ✅ — jti-store Redis 재접속 견고화
- Redis 끊김 시 stale client 영구실패 → cached Promise + error/end reset(stt-pool 패턴). connect 경합 해소. (커밋 3527fe28)
- 남은 SSO 후속(낮은 우선): rate-limit, publicOrigin/prismaDeps 공용화, enrollment를 route로 이동(provider-agnostic). breadth 우선이라 후순위.

### Iter 3 (예정) — 인접 인증 영역 리뷰 (auth.ts / middleware / /api/login / admin auth)
- 서브에이전트 적대적 리뷰 → 안전 보완. 이후 chat/socket → video/livekit → presence/camera → api scheduler → shared/admin.
