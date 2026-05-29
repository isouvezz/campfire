# likelion SSO 핸드오프 + 멀티 프로바이더 인증 설계

- 작성일: 2026-05-29
- 브랜치: `feature/likelion-sso-handoff`
- 상태: 설계 승인 대기 → writing-plans 전 단계

## 1. 배경 / 문제

캠프파이어는 현재 자체 email/password 로그인(NextAuth v5 Credentials + JWT 세션 + bcrypt)만 지원한다.
앞으로 다음을 받아야 한다:

- **likelion.net 사용자**: `bootcamp.likelion.net`에 로그인된 사용자가 "캠프파이어 입장" 버튼 한 번으로 입장.
- **자체 SaaS 사용자**(`axp-api.likelion.net` 기반): 추후 동일 경험.

각 외부 시스템은 자체 회원 테이블을 유지하고, 캠프파이어도 자체 회원 테이블(`User`)을 마스터로 유지한다.
외부 인증 정보로 입장하면 **계정이 있으면 로그인, 없으면 자동 회원가입 + 로그인**이 되어야 한다.

### 외부 인증 소스 조사 결과 (요약)

| 소스 | 메커니즘 | third-party 연동 준비 |
|---|---|---|
| likelion (`auth.likelion.net`) | OAuth2/OIDC 정식 IdP. `/oauth/authorize`·`/token`·`/revoke`, `api.likelion.net/me`·`/me/roles` | 준비됨 |
| SaaS (`axp-api.likelion.net/front/v1/auth`) | first-party email/password → RSA 서명 JWT(`sub`,`email`,`company_code`,`program_code`,`type`). OAuth 리다이렉트 흐름 **없음**, public 키/JWKS **미노출** | **미준비** (백엔드 추가 구현 필요) |

→ **likelion은 지금 구현, SaaS는 plug-in 가능한 구조만 마련**하고 백엔드 요구사항을 ESCALATION에 기록한다.

## 2. 실제 입장 플로우 (likelion 예시)

```
bootcamp.likelion.net (로그인 상태)
   └─ "캠프파이어 입장" 버튼
        링크: campfire.likelion.net/sso/likelion?t=<서명 핸드오프 토큰>
              └─ 토큰 payload에 likelion userId / email / name / classId 포함
                   ↓
campfire /sso/likelion
   1) 토큰 서명·만료·재사용(jti) 검증
   2) 신원 수렴: 링크 조회 → email 매치 → 신규 생성
   3) classId 있으면 Enrollment 자동 생성
   4) campfire 세션 쿠키 발급 → 해당 클래스로 리다이렉트
```

핵심: glob-web식 OAuth 리다이렉트 **왕복이 아니라**, bootcamp이 이미 인증한 신원을 **서명된 핸드오프 토큰**으로 넘기는 방식.
평문 GET 파라미터(`?userId=&email=`)는 위조 가능하므로 **반드시 서명**한다.

## 3. 승인된 결정 사항

| # | 결정 | 채택 |
|---|---|---|
| ① | 세션 체계 | **NextAuth JWT 세션 유지** — 입구만 추가, 어댑터/DB세션 전환 안 함 |
| ② | 계정 수렴 규칙 | **email 자동연결** — 외부 email이 기존 User와 같으면 그 계정에 링크, 없으면 신규 |
| ③ | 토큰 서명 | **HS256 공유 비밀키** (양측 합의 단순). RS256은 추후 옵션 |
| ④ | 토큰 수명/재사용 | **60초 1회용 + `jti` nonce 체크** |
| ⑤ | 자동 수강등록 | classId 오면 **Enrollment 자동 생성** |

## 4. 아키텍처

### 4.1 멀티 프로바이더 입구, 단일 세션

```
LOCAL   (email/password, NextAuth Credentials)  ┐
LIKELION(서명 핸드오프 토큰 /sso/likelion)        ├─→ 동일 campfire NextAuth JWT 세션 쿠키
SAAS    (추후 /sso/saas, 동일 추상화 재사용)       ┘
```

어느 경로든 최종 산출물은 동일한 campfire 세션 쿠키. 세션 발급 로직은 기존 `apps/web/src/app/api/login/route.ts`가 쓰는 `next-auth/jwt` `encode` 방식을 재사용한다.

### 4.2 데이터 모델

`User`는 회원 마스터로 유지. 외부 신원을 묶는 링크 테이블 신설:

```prisma
enum AuthProvider {
  LIKELION
  SAAS
}

model ExternalIdentity {
  id         String       @id @default(uuid())
  provider   AuthProvider
  externalId String       @map("external_id") // likelion userId(문자열) / SaaS sub
  userId     String       @map("user_id")
  user       User         @relation(fields: [userId], references: [id], onDelete: Cascade)
  createdAt  DateTime     @default(now()) @map("created_at")

  @@unique([provider, externalId])
  @@map("external_identities")
}
```

`User` 변경:
- `passwordHash String?` — 외부 전용 계정은 비밀번호가 없으므로 **nullable** 전환.
- `externalIdentities ExternalIdentity[]` 관계 추가.

`passwordHash`를 사용하는 기존 코드(`auth.ts`, `/api/login`)는 null 가드 추가:
외부 전용 계정은 password 로그인 시도 시 항상 실패(자격 없음)로 처리.

### 4.3 신원 수렴 로직 (provider 공통)

`resolveExternalLogin(provider, claims)` — likelion/SaaS 공통 사용:

```
1. ExternalIdentity(provider, externalId) 조회
   → 있으면 그 userId 반환 (기존 연동 사용자)
2. 없으면 email로 User 조회
   → 있으면: ExternalIdentity 생성하여 그 User에 연결 (email 자동연결)
   → 없으면: User 신규 생성(passwordHash=null, name/email/role 세팅) + ExternalIdentity 생성
3. classId가 주어지면 Enrollment(userId, classId) upsert
4. userId 반환
```

트랜잭션으로 묶어 동시 입장(같은 사용자 두 탭) 시 중복 생성 방지. `@@unique([provider, externalId])`와 `User.email @unique`가 안전망.

### 4.4 핸드오프 토큰 계약 (likelion ↔ campfire)

- 알고리즘: **HS256**, 공유 비밀키(`LIKELION_SSO_SECRET`, `config`/env 경유).
- payload:
  ```json
  {
    "sub": "<likelion userId>",
    "email": "user@likelion.net",
    "name": "홍길동",
    "classId": "<campfire class id>",   // optional
    "role": "<likelion role>",           // optional, 매핑용
    "iat": 1700000000,
    "exp": 1700000060,                   // iat + 60s
    "jti": "<uuid>"                       // 1회용 보장
  }
  ```
- 수명: **60초**. 입장 직후 1회용.
- `jti` 재사용 방지: 검증 통과한 jti를 만료시간까지 저장(우선 in-memory Map, 멀티 인스턴스 고려 시 Redis로 승격). 같은 jti 재요청은 거부.
  - 주의: 운영은 web×2 스케일업 상태이므로 in-memory는 인스턴스별 분리됨 → **Redis 기반 jti 저장을 권장**(이미 Redis 인프라 존재). 단순화를 위해 1차는 in-memory + 짧은 수명으로 시작하고, 다중 인스턴스 재사용 공격이 우려되면 Redis로 승격.

### 4.5 엔드포인트

`GET /sso/likelion?t=<jwt>`:
1. `t` 없음/형식오류 → 에러 페이지.
2. 서명·exp·jti 검증 실패 → 에러 페이지(상세 사유는 로깅만).
3. 성공 → `resolveExternalLogin('LIKELION', claims)` → 세션 쿠키 발급.
4. classId 있으면 해당 클래스 채널로, 없으면 홈(`/`)으로 리다이렉트.

### 4.6 SaaS-ready 추상화

- 토큰 검증부는 provider별로 분리(`verifyLikelionToken`), 수렴부(`resolveExternalLogin`)는 공통.
- SaaS는 추후 `/sso/saas` + `verifySaasToken`만 추가하면 동일 수렴/세션 로직 재사용.
- SaaS 백엔드에 요구할 사항(아래 §6)을 ESCALATION.md에 기록.

## 5. 보안 / 테스트 기준

**보안**
- 위조 서명·만료·jti 재사용 → 전부 거부.
- 시크릿은 `config`/env 경유(직접 `process.env` 금지 — CONSTITUTION).
- 에러 사유는 사용자에게 노출하지 않고 서버 로깅.
- 감사 로그: 외부 로그인/자동가입 시 `logAudit`(기존 패턴) 기록.

**테스트**
- 단위: `verifyLikelionToken` — 유효/만료/잘못된서명/잘못된형식/jti재사용.
- 단위: `resolveExternalLogin` — 3분기(기존링크 / email매치 자동연결 / 신규생성) + classId Enrollment.
- 통합: `/sso/likelion` 라우트 — 유효 토큰 입장→세션쿠키 발급, 무효 토큰 거부.
- (가능 시) Playwright: 토큰 들고 입장 → 클래스 진입 확인.

## 6. 외부 의존 / ESCALATION 기록 대상

**likelion 백엔드와 합의:**
- 핸드오프 토큰 **발급+서명** 로직을 bootcamp 측에 추가.
- 서명 시크릿(`LIKELION_SSO_SECRET`) 공유 채널.
- payload 필드 확정(`sub, email, name, classId, role?, iat, exp, jti`).
- campfire classId ↔ likelion 강의 식별자 매핑 방법(누가 classId를 아는가).

**SaaS 백엔드(추후):**
- 다음 중 하나 제공 필요: (1) OAuth/OIDC authorize 흐름, (2) JWKS/public 키, (3) 서버-to-서버 introspection/validate — + 핸드오프 서명.

## 7. Review Gate / 마이그레이션 주의

- 이 작업은 **Prisma 마이그레이션**(`ExternalIdentity` 추가, `passwordHash` nullable)과 **NextAuth core 인접** 영역을 건드린다 → CONSTITUTION상 Review Gate 가능성.
- 워크트리엔 DB가 없으므로 마이그레이션은 `prisma migrate diff`로 **오프라인 생성**, 실제 적용은 Gate 통과 후.
- 기존 `passwordHash` non-null 가정 코드 전수 점검 후 null 가드.

## 8. 범위 밖 (YAGNI)

- SaaS 실제 연동 구현(구조만 마련).
- likelion 토큰 발급 측 구현(campfire는 검증·수렴만).
- 계정 연결 해제(unlink) UI, 다중 외부계정 병합 UI — 필요 시 후속.
- OAuth 리다이렉트 방식(B안) — 핸드오프(A안)로 대체.
