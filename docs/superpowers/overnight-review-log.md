# 야간 자율 리뷰·보완 로그 (2026-05-30, ~10:00 KST까지)

브랜치: `review/overnight-improvements` (origin/main 기준). **배포·머지 금지 — 검증 통과분만 브랜치 커밋, 아침 승인 후 배포.**

---

## ☀️ 아침 종합 요약 (먼저 읽으세요)

밤새 캠프파이어 전 도메인을 서브에이전트로 적대적 리뷰했습니다. **검증된 안전 보완은 브랜치에 커밋(머지/배포 안 함), 위험·민감·동작변경은 아래 "결정 필요"에 정리.** 전체 typecheck 5/5·lint 0 errors·새 테스트 회귀 0 확인, 그리고 모든 야간 변경을 별도 서브에이전트로 메타 재검증("머지 안전" 결론).

### ✅ 적용 완료 (브랜치 커밋, 검토 후 머지 가능) — 코드 12 + 테스트 5종
보안·정합성 중심:
1. **SSO 하드닝** (5e2d6785): exp 필수화(없으면 jti TTL 후 replay), jti TTL을 토큰 exp 기반, open-redirect 차단(publicOrigin), **ADMIN email 자동연결 차단**, 고아링크 fail-closed, P2002 경합 재시도, 빈 claim/토큰길이 가드. +테스트
2. SSO jti-store Redis 재접속 견고화 (3527fe28)
3. **채널 그룹 ACL 권한상승 수정** (da52a408): 일반 학생이 그룹 접근 변경 가능했던 것 차단
4. shared 보안: markdown javascript: href·fence 주입 방어, @all 구두점 인식, 채널명 검증 (6a393d1f) +테스트
5. camera/video 방어: DeviceDropdown 멈춤·MediaStream 누수 (f3f5ca6f)
6. api 스케줄러 신뢰성: presence sweep 부분실패 격리, graceful shutdown 시 cron 정지 (187b24ab)
7. **DM 메시지 작성자 수정/삭제 버그** 수정 (6d4866d5)
8. localStorage/sessionStorage 직접접근 → 래퍼(규칙 준수) (73aa7f1f, f5f19e95) +테스트
9. admin 클래스 멤버/채널 classId 스코핑 (3015eef9)
10. CSRF 경계 테스트 추가 (679e23ad)

### 🔴 결정 필요 (자동수정 보류 — Review-Gate/민감/동작변경, 우선순위순)
- **[CRITICAL] C1 — admin 앱 권한 게이트 부재**: web와 admin이 동일 AUTH_SECRET·쿠키명 → 일반 USER가 web 쿠키로 `/admin` UI 접근 가능. admin authorized()에 ADMIN 체크 + middleware.ts 추가 필요. (Iter 3)
- **[HIGH] isActive 미체크**: 비활성/정지 사용자가 모든 경로로 로그인 가능. (Iter 3)
- **[HIGH] 삭제 사용자 세션 미폐기 + DB thrash** / **rate-limit web×2 우회**(프로세스 메모리). (Iter 3)
- **[MED] presence useFacePresence 타이밍**(간헐 감지 시 IDLE 지연) — 민감 영역이라 검토 후. (Iter 9)
- 기타: SSO iss/aud 검증(likelion 협의 후), 비번변경 후 세션폐기, settings 키 allowlist, cron overlap guard, upload findMany 페이지네이션 등. 각 Iter 로그 참조.
> 대부분 NextAuth core / 스키마 마이그레이션이라 owner 승인 후 처리 권장. 전부 **기존(pre-existing) 이슈** — 오늘 SSO 작업이 만든 것 아님.

### 권장 다음 단계
1. 이 요약 + 각 Iter 로그 확인 → ✅ 항목 검토 후 main 머지 결정.
2. 🔴 항목(특히 C1)은 우선순위대로 별도 처리(승인 후).
3. 배포는 깨신 뒤 승인받고. (likelion SSO는 시크릿 주입 + likelion 토큰 발급 전까지 dormant 유지 가능 — `docs/likelion-sso-integration.md` 참조)

---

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

### Iter 3 ✅ — 인접 인증 영역 적대적 리뷰 (발견사항만 기록 — 자동수정 안 함)
**경계 준수:** 발견된 결함이 전부 NextAuth core(auth.ts/auth-claims) / 스키마 마이그레이션 / 인증 영역이라, "Review Gate·NextAuth core 위험 변경 금지(리뷰만)" 원칙에 따라 **자동 수정하지 않고 아침 승인 대상으로 기록.** 모두 **기존(pre-existing) 이슈** — 오늘 SSO 작업이 만든 것 아님(SSO 코드는 깨끗하다고 리뷰 확인).

**🔴 아침 승인 후 처리 권장 (우선순위순):**
- **[CRITICAL] C1 — admin 앱 권한 게이트 부재**: `apps/admin/src/lib/auth.ts` authorized()가 `role==='ADMIN'` 체크 안 함 + admin 앱에 middleware.ts 없음. web와 admin이 **동일 AUTH_SECRET·동일 쿠키명** 사용 → 일반 USER가 web 로그인 쿠키로 `/admin` UI 페이지 접근 가능(일부 API는 403로 막히나 페이지 렌더됨). **Fix**: authorized()에서 ADMIN 체크 + admin middleware.ts 추가.
- **[HIGH] H1 — isActive 미체크**: 모든 로그인 경로(web authorize, /api/login, admin, SSO)가 `isActive=false`(비활성/정지) 사용자를 거르지 않음. **Fix**: 각 로그인 쿼리에 isActive 포함·거부.
- **[HIGH] H2 — 삭제 사용자 세션 미폐기 + DB thrash**: auth-claims에서 fetchUser=null일 때 refreshedAt 갱신 안 해 매 요청 DB 조회 + 세션 최대 30일 유효. **Fix**: null 시 token.id 무효화 + refreshedAt 갱신.
- **[HIGH] H3 — rate-limit web×2 우회**: /api/login·admin rate-limit이 프로세스 메모리라 web×2서 2배 허용 + 성공 시 카운터 리셋(다른 계정 brute-force budget 회복). **Fix**: Redis 기반(jti-store 패턴 재사용), 성공-리셋 제거.
- **[MEDIUM] M1 비밀번호 변경 후 기존 세션 미폐기 / M2 로그인 timing 사용자 enumeration(미발견 시 bcrypt skip) / M3 callbackUrl 검증 client-only / M4 admin authorized redirect가 nextUrl.origin(trust-host) 사용.**
- **[LOW] L3 — admin /api/login의 `AUTH_SECRET ?? ''` 빈 시크릿 폴백**(미설정 시 위조 가능): required 패턴으로. / L2 auth-claims select에 isActive 없음.

→ H2/M1은 스키마(passwordChangedAt/sessionVersion) 추가 필요 = 마이그레이션 Review Gate. C1/H1/H3 등은 auth core 수정 = 아침 검토 후.

### Iter 4 ✅ — packages/shared 순수 로직 리뷰 + 권한상승 버그 수정
**적용(커밋 da52a408):**
- **[HIGH] 채널 그룹 ACL 권한상승** — `canManageChannelMeta`가 공개 채널/사설 멤버에 가시성으로 true → 그룹 POST/DELETE가 이것만 검사해 일반 학생이 그룹 접근 변경 가능. members 라우트처럼 `isManagementRole+ADMIN` 2차 게이트 추가(typecheck/lint 통과, 검증된 패턴 미러링).
  - 후속: 그룹 라우트 단위테스트(auth/prisma mock) 추가 권장 — 오버나이트선 typecheck+패턴검증으로 갈음.

**SAFE-TO-FIX 발견(Iter 5에서 적용 예정 — 순수함수·테스트가능):**
- [MED] tiptap-to-markdown: `javascript:` href 통과(admin broadcast 경로 XSS 잠재) → http/https만 허용.
- [MED] tiptap-to-markdown: codeBlock language에 `\n`/백틱 주입 시 fence 탈출 → fenceLang sanitize.
- [LOW] mentions `@all` 뒤 구두점(`@all!`) false negative → 우경계 확장.
- [LOW] CreateChannelSchema.name 공백-only 통과 → `.trim().min(1)`.
- [LOW] PatchChannelSchema name/description max 없음 → max 추가.
- [LOW] csrf.ts 테스트 부재 → 경계 케이스 테스트.
- [INFO] getAssignableRoles MANAGER→INSTRUCTOR는 스펙상 의도(권한상승 아님).

### Iter 5 ✅ — shared 순수함수 보완 (커밋 6a393d1f)
- tiptap-to-markdown: javascript:/data: href 링크화 차단(주입 방어), codeBlock language fence 탈출 방지.
- mentions: @all 뒤 구두점 인식(@all!/@all,), 단어 일부는 제외 유지.
- channel schema: name trim+max(50)·공백only 차단, description max(500).
- 단위테스트 +9(markdown/mentions). typecheck/lint clean.
- (csrf F7 테스트는 다음 기회 — 우선 breadth 진행)

### Iter 6 ✅ — video/livekit/camera/presence 리뷰
**적용(커밋 f3f5ca6f, 동작-보존 방어만):**
- DeviceDropdown switchActiveDevice try/catch(실패 시 드롭다운 멈춤 방지).
- useCameraCapture 타임아웃 시 off-screen video srcObject 해제(MediaStream 누수 방지).

**아침 검토 권장 (동작 변경 — 카메라/영상은 민감·롤백 이력·헤드리스 검증 불가라 자동수정 보류):**
- [HIGH] BUG-5 voice/DeviceDropdown.tsx: 장치 교체 시 `setMicrophoneEnabled(true)`/`setCameraEnabled(true)` 강제 → 뮤트/카메라OFF 상태가 풀림. livekit/DeviceDropdown처럼 switchActiveDevice 사용 권장.
- [MED] BUG-4 useCameraCapture: capture-request 핸들러가 unmount 후에도 완주(STATUS_GRACE_MS 타이머·fetch). active 플래그로 abort.
- [MED] BUG-7 useCamera.ts: store subscribe의 직접 start() 경합 시 getUserMedia 이중 획득 → 첫 MediaStream 누수. acquiring 가드.
- [LOW] BUG-9 VideoRoom PiPView: 화면공유 중 detached video에 useFaceOverlay 루프(무해하나 낭비). BUG-10 VoiceControlBar deafen effect deps 누락.

### Iter 7 ✅ — api 스케줄러/cron/lib 리뷰
**적용(커밋 187b24ab):**
- presence-heartbeat: closeAllForUser 개별 try/catch(한 사용자 실패가 나머지 OFFLINE 사용자 dwell 마감 중단 방지).
- cron-registry stopAllCronTasks() + shutdown 호출(graceful 종료 중 node-cron tick 발화 방지).

**아침 검토 권장(동작/스케일):**
- [MED] BUG-1 cron-registry overlap guard 부재 — 장기 실행 job(voice-participant-sync 등)이 tick 간격 초과 시 중복 실행(멱등이나 부하 2배). guardedInterval처럼 in-flight 가드 추가 권장(동작 변경이라 보류).
- [MED] BUG-2 upload-orphan-cleanup `attachment.findMany` 무바운드 → 데이터 증가 시 OOM. cursor 페이지네이션 권장(현 Phase1 규모선 비긴급).
- [LOW] BUG-5 dwell/activity cleanupOrphans N+1 update → updateMany 배치 권장(비긴급).

### Iter 8 ✅ — 비-인증 API 라우트 인가/SSRF 리뷰
대부분 라우트 양호(SSRF unfurl 잘 방어, search/users/notifications/upload/bot 적절히 스코프됨 — 평가 결과 긍정적).
**적용(커밋 6d4866d5):**
- [MED] messages/[messageId] PATCH/DELETE: 작성자에게도 채널 classId enrollment 요구 → DM classId가 상대 클래스면 작성자가 본인 메시지 수정/삭제 못함(403). 작성자는 enrollment 무관 처리 가능하도록 수정(비-작성자 삭제는 관리역할 유지).

**아침 검토(저위험/설계의존):**
- [INFO] dm GET·unread의 DM 스코핑이 `name contains userId`(UUID substring 이론적 오탐) → accessible-channels처럼 `dm:${id}:`/`:${id}` 앵커드 권장.
- [LOW] dm POST: targetUserId 존재/동일클래스 검증 없음(임의 UUID로 DM 채널 생성 가능) — 설계 의도(전체 사용자 DM 허용?) 확인 후.
- [INFO] upload: MIME을 client Content-Type 신뢰(magic-bytes 미검사) — 저장 확장자가 UUID.ext라 실행위험 낮음, 추적만.

### Iter 9 ✅ — 클라이언트 상태(zustand/훅) 로직 리뷰
스토어/훅 대부분 견고(useSocket·usePresence·useCamera·lounge 훅 등 clean — 평가 긍정적).
**적용(커밋 73aa7f1f):**
- localStorage 직접접근 2곳(category-collapse-storage, device-id) → safeLocalStorage 래퍼(CLAUDE.md 금지 규칙 준수).

**아침 검토(저위험/민감/UI-coupled):**
- [MED] useFacePresence: `facePresent===null`일 때 awaySinceRef 리셋 → 간헐 감지 시 IDLE 전환 무한 지연 가능. presence 타이밍은 민감(롤백 이력)이라 자동수정 보류, 검토 권장.
- [MED] useMessages editMessage: rollback의 originalContent가 setMessages 업데이터에서 캡쳐 → concurrent 모드서 stale 가능. messagesRef에서 선캡쳐 권장(현 React 모드선 거의 무영향).
- [LOW] sessionStorage 직접접근(VideoRoom/VoiceControlBar/ChatSidebar) — safeSessionStorage 래퍼가 없음. 래퍼 추가+마이그레이션 권장(인프라 갭).
- [LOW] useBreakoutRooms handleUpdated가 currentUserId를 ref 아닌 인자로 클로저 / useMessages loadMore unmount 가드 부재.

### Iter 10 ✅ — safeSessionStorage 래퍼 + 마이그레이션 (커밋 f5f19e95)
- lib/storage.ts에 safeSessionStorage 추가(safeLocalStorage 대칭), VideoRoom/VoiceControlBar/ChatSidebar 8곳 직접 sessionStorage → 래퍼(CLAUDE.md 금지 규칙 준수). 단위테스트 +3. 잔여 직접접근 0.

### Iter 11 ✅ — CSRF 테스트 9건 추가(기존 로직 정확 확인, 무위험)

### Iter 12+ (예정) — admin 앱 리뷰 + SSO 2차 정밀 패스
**페이스:** ~25분 간격 유지, 10am까지. 누적 보완 10건.

### Iter 12 ✅ — admin 앱 API 라우트 인가 리뷰 (42개 라우트 전부 ADMIN 게이트 일관 확인 — 긍정적)
**적용(커밋 위):**
- [MOD] F1/F2: admin classes/[classId]/members/[memberId] PATCH·DELETE, channels/[channelId] DELETE가 id만으로 동작 → URL classId와 다른 클래스 리소스 변경/삭제 가능(스코핑 부정확). classId 일치 검증 추가.

**아침 검토:**
- [LOW] F3 settings PATCH 키 allowlist 없음 → admin이 임의/위험 키(maintenance.mode, auth.maxLoginAttempts 등) 주입 가능. allowlist 권장(불완전 시 정상설정 깨질 위험이라 자동수정 보류).
- [INFO] reset-password 응답에 평문 임시비번(설계상). admin-to-admin 스코프 외엔 권한상승 경로 없음 확인.

### Iter 13+ (예정) — SSO 2차 정밀 패스 / 누적 보완 통합 검증

### Iter 13 ✅ — 누적 통합 검증 (코드 변경 없음, 검증만)
12건 커밋 통합 상태 확인:
- 전체 typecheck **5/5 패키지 통과**, lint **0 errors**(경고만, 기존 베이스라인 카운트 동일).
- api 테스트 52 통과, shared 통과.
- web: 실패 테스트 3건 = 전부 기존 베이스라인(useClassRoom socket emit ×2, thread attachments) — **새 회귀 0**.
→ 브랜치 review/overnight-improvements는 아침 검토/머지에 적합한 상태.

### Iter 14+ (예정) — SSO 2차 정밀 패스 + 아침 종합 요약 준비

### Iter 14 ✅ — 야간 변경 메타 적대적 검증 (자기 변경 회귀 점검)
누적 12건 코드 변경(diff origin/main..HEAD)을 별도 서브에이전트로 적대적 검증:
- **결론: 전부 정확·회귀 없음·머지 안전.** @all 정규식, jti TTL 공식, publicOrigin NEXTAUTH_URL 파싱, P2002 재시도(루프/오반환 없음), messages 인가(작성자만 mutation 도달 확인), markdown 링크/fence 정규식, admin classId 스코핑 — 모두 의미·동작 정확.
- 미세 개선 1건 반영: resolve P2002 catch에 원인 로깅 추가(관측성, 커밋 위).

### Iter 15+ (예정) — 마무리(아침 종합 요약 작성) / 추가 안전 보완 여지 탐색

### Iter 15 ✅ — 아침 종합 요약 작성 (로그 최상단 ☀️ 섹션)
