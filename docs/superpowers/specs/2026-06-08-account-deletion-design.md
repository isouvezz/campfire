# 회원 탈퇴 (계정 삭제) — 설계 스펙

- 작성일: 2026-06-08
- 목적: **모바일 앱 심사(Apple/Google) 통과를 위한 최소 요건 충족** 계정 삭제 기능
- 상태: 승인 대기 (브레인스토밍 완료)

## 배경 / 앱 심사 최소 요건

**Apple — App Review 5.1.1(v) 계정 삭제**
- 계정 생성을 지원하는 앱은 **앱 내에서** 계정 삭제를 제공 (찾기 쉬운 위치, "문의" only 불가).
- **단순 비활성화 불가** — 계정과 개인정보(PII)를 실제 삭제. **단, 익명화로 PII를 제거하면 콘텐츠 보존 허용.**
- 확인 단계·재인증·유예기간 허용.

**Google Play — 데이터 삭제 정책**
- 앱 내 삭제 + **웹에서 접근 가능한 삭제 경로 URL**(Data Safety 양식 등재). 계정+데이터 삭제 또는 보존분 명시.

## 결정 사항 (브레인스토밍 확정)

- **삭제 모델**: **익명화 + 비활성화** (PII·인증·푸시·SSO연결 삭제, 콘텐츠는 "탈퇴한 사용자"로 익명화 보존). 완전 hard delete 아님.
- **확인 절차**: 확인 다이얼로그 + **"탈퇴" 문구 입력**해야 버튼 활성. (재인증 없음.)
- **시점**: **즉시** 처리 (유예 없음, 복구 불가).
- **(A) 관리 권한자 차단**: 글로벌 ADMIN 또는 클래스 **관리/강사 역할(`isLectureModerator` = INSTRUCTOR/ASSISTANT/MANAGER)** 보유자는 자가 탈퇴 차단 → "권한 위임 또는 관리자 문의 후 탈퇴" 안내. (클래스 고아화 방지. 일반 사용자=STUDENT/MENTOR는 자유 탈퇴.)
- **(B) 멤버 목록**: 탈퇴자(`isActive=false`)는 활성 멤버 목록에서 **숨김**.

## 목표 (이번 스코프)

1. 앱 내 찾기 쉬운 "회원 탈퇴" 진입 (ProfileSettingsModal).
2. 확인(문구 입력) 후 즉시 익명화+비활성화 + 전 세션 무효화 + 로그아웃.
3. PII(이메일·이름·아바타·비번·apiKey·상태·SSO연결·푸시토큰) 실제 삭제.
4. 콘텐츠(메시지·반응·출석·감사로그·수강)는 익명화 귀속으로 보존.
5. 탈퇴자 멤버 목록 숨김.
6. 관리 권한자 차단 가드.

## 비목표 (YAGNI)

- 30일 유예/복구, 재인증, 하드 삭제, 데이터 export.

> (이전 초안은 별도 탈퇴 페이지를 비목표로 뒀으나, **Google Play가 앱 없이 접근 가능한 전용 삭제 URL을 요구**하므로 `/account/delete` 전용 페이지를 목표로 포함한다 — 아래 §2·§5.)

## 설계

### 1. API — `DELETE /api/v1/users/me`
(`apps/web/src/app/api/v1/users/me/route.ts`에 `DELETE` 핸들러 추가.) 세션 사용자 본인만.

**선행 가드 (차단 시 409/400 + 메시지):**
- `session.user.role === 'ADMIN'` → 차단.
- 사용자의 enrollment 중 `isLectureModerator(role)`(INSTRUCTOR/ASSISTANT/MANAGER)이 하나라도 true → 차단. 메시지: "매니저 권한이 있는 계정은 권한 위임 후 탈퇴할 수 있습니다. 관리자에게 문의하세요."

**트랜잭션:**
- `prisma.deviceToken.deleteMany({ where: { userId } })` (푸시 토큰)
- `prisma.externalIdentity.deleteMany({ where: { userId } })` (SSO 연결 — 재로그인 시 신규 계정)
- `prisma.capture.deleteMany` + `prisma.captureSkip.deleteMany` (카메라 캡쳐 얼굴사진·faceBox 생체데이터의 DB 레코드 — userId↔사진 식별 연결 제거). **OCI 원본 이미지 객체는 스토리지 Lifecycle(≤180일)로 자동 만료**(연결 끊긴 blob). 즉시 OCI 삭제까지 원하면 후속 과제(OCI delete 배선).
- `prisma.user.update`:
  - `email = 'deleted+' + id + '@deleted.invalid'` (unique·NOT NULL placeholder)
  - `name = '탈퇴한 사용자'`
  - `passwordHash = null`, `apiKey = null`, `avatarUrl = null`
  - `statusMessage = null`, `statusEmoji = null`, `statusExpiresAt = null` (`status`는 `UserStatus` enum 확인 후 기본/오프라인 값으로)
  - `loungeCharacter = 'doux'`(default), `loungeColorHue = 0`
  - `termsAcceptedAt = null`, `termsVersion = null`
  - `isActive = false`
  - `sessionVersion = { increment: 1 }` (전 JWT 세션 무효화)
- `logAudit({ userId, action: 'ACCOUNT_DELETE', target: userId })`
- 성공 응답.

**보존(변경 안 함, 익명화 귀속)**: messages·loungeMessages·reactions·polls·attendance·auditLogs·enrollments·blocks·reports·readStates 등.

### 2. 클라이언트 — 전용 페이지 `/account/delete` (Apple+Google 동시 충족)
탈퇴 흐름의 **단일 출처(canonical)** 를 전용 페이지로 두고, 설정에서 링크한다.

**페이지 `/account/delete`** (`apps/web/src/app/account/delete/page.tsx`):
- **로그인 상태**: 삭제/보존 안내 + 텍스트 입력(정확히 "탈퇴" 입력 시에만 삭제 버튼 활성) → `DELETE /api/v1/users/me` → 성공 시 `signOut({ callbackUrl: '/login' })`. 가드 차단 시 메시지 표시.
- **로그아웃 상태**: "캠프파이어 계정 삭제" 안내(무엇이 삭제/보존되는지) + **"로그인 후 탈퇴 진행"** 버튼(`/login?callbackUrl=/account/delete`). → Google 리뷰어가 URL만으로 삭제 절차 확인 가능.
- 미인증 노출 위해 미들웨어 공개 경로 허용(아래 §middleware). 실제 `DELETE` API는 세션 필수라 무인증 삭제는 불가.

**진입(Apple, 앱 내 찾기 쉬움)**: **ProfileSettingsModal** 하단 "회원 탈퇴"(빨강) → `/account/delete`로 이동.

> 한 페이지로 Apple(설정→회원탈퇴→페이지, 앱 내 발견 용이)·Google(전용 URL) 모두 충족.

### 3. 표시 처리 (탈퇴자 숨김)
- 멤버 목록/명단 쿼리에 `isActive: true` 필터 추가가 필요한 지점 식별 후 적용 (예: 클래스 멤버 조회, 멘션 후보 등 — 활성 사용자만). 메시지 등 과거 콘텐츠는 "탈퇴한 사용자" 이름으로 그대로 표시(작성자 행이 익명화됨).
- ⚠️ 구현 시 멤버/명단 조회 라우트를 grep으로 전수 확인해 `isActive` 필터 일관 적용(누락 시 탈퇴자가 명단에 남음).

### 4. SSO 재가입
이메일 익명화 + externalIdentity 삭제 → `resolve-external-login`의 findIdentity/findUserByEmail 모두 매칭 실패 → 신규 계정 생성. 별도 코드 불필요(검증만).

### 5. Google 웹 URL (전용 페이지)
**`https://campfire.likelion.net/account/delete`** 를 Play Console **데이터 안전(앱 콘텐츠 → 계정 삭제)** 양식에 등재. 이 URL은 앱 없이도 접근 가능하고, 로그아웃 상태에서도 삭제 절차를 안내(+로그인 후 진행)하므로 리뷰어가 URL만으로 확인 가능.

### middleware
`/account/delete`를 공개 경로 허용리스트에 추가(미인증도 안내 페이지 노출). 실제 삭제 API(`DELETE /api/v1/users/me`)는 세션 가드 유지.

## 엣지 케이스
- 관리 권한자/ADMIN → 차단(위 가드).
- 이미 비활성(재요청) → 멱등 처리(이미 isActive=false면 그대로 성공 또는 no-op).
- 탈퇴 직후 기존 세션 → sessionVersion 불일치로 무효화(다음 요청에서 로그아웃).
- 이메일 placeholder 충돌 방지: id(uuid) 포함.
- DM 상대/차단/신고에 남은 참조 → 익명화 이름으로 표시.

## 테스트
- **단위(API)**: 가드(ADMIN·관리역할 차단), 익명화 필드 정확, deviceToken/externalIdentity 삭제, sessionVersion++, 콘텐츠(메시지) 보존, 본인만 가능.
- **단위(가드 헬퍼)**: 관리역할 판정.
- **클라**: 확인 모달 — "탈퇴" 입력 전 버튼 비활성, 입력 후 활성, 성공 시 signOut 호출.

## 영향 파일 (대략)
- API: `users/me/route.ts`(DELETE 핸들러) + 가드 헬퍼
- 클라: **`app/account/delete/page.tsx`(전용 페이지 — 단일 출처)** + `ProfileSettingsModal.tsx`(페이지로 링크)
- `middleware.ts`: `/account/delete` 공개 경로 허용
- 표시: 멤버/명단 조회 라우트에 `isActive` 필터(전수 확인)
- Play Console: 데이터 안전 양식에 `/account/delete` URL 등재(오너)
- 테스트: API·페이지(로그인/로그아웃 분기)

## 오픈/주의
- 관리역할 차단 범위: 현재 `isManagementRole`(INSTRUCTOR/ASSISTANT/MANAGER) 기준. 오너 의도("매니저")와 일치하는지 스펙 리뷰에서 확정.
- `isActive` 필터를 적용할 명단 라우트 목록은 구현 1단계에서 grep 전수 확인.
