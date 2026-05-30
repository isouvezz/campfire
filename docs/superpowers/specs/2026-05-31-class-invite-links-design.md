# 클래스 초대 링크 설계

- **작성일**: 2026-05-31
- **브랜치**: `worktree-feat+class-invite-links`
- **상태**: 설계 합의 진행 중

## 1. 배경 / 문제

현재 캠프파이어는 클래스 멤버가 되는 경로가 두 가지뿐이다.
- **관리자 추가**: `POST /classes/:id/members` — MANAGER/ADMIN이 **이미 계정이 있는** 사용자를 email로 조회해 Enrollment 생성. 계정 없으면 404.
- **멋사 SSO 핸드오프**: `/sso/likelion` — likelion이 발급한 토큰(classId 포함)으로 들어오면 자동 프로비저닝 + 수강등록.

즉 운영자가 "이 링크로 들어와서 우리 클래스에 합류하세요"를 **스스로 만들어 배포**할 방법이 없다. 공개 회원가입도 없어, 계정 없는 사람을 끌어들일 수단이 부재하다.

## 2. 목표 / 비목표

### 목표
- 운영자(MANAGER/ADMIN)가 클래스 **초대 링크를 생성·복사**해 임의 채널(카톡/슬랙 등)로 전달한다.
- 링크를 받은 사람이 클릭하면 그 클래스에 합류한다 — **로그인 사용자/멋사 SSO 사용자/계정 없는 외부인** 모두.
- **역할별 링크**: 생성 시 역할(강사/조교/멘토/수강생) 선택, 역할마다 별도 링크.
- **재사용 링크**: 한 링크로 여러 명 합류. 만료·수동 폐기(revoke)로 통제.

### 비목표 (YAGNI / v1 제외)
- 이메일 자동 발송(인프라 없음) — 링크 복사 방식. (추후 Resend 등 별도)
- 최대 사용 인원(maxUses) 제한 — v1은 만료+revoke로만 통제(usedCount는 기록만).
- 이메일 인증(verification) — 가입 시 입력 이메일은 미검증(로그인 ID로만 사용).
- 1회용 링크 — 재사용만.

## 3. 사용자 결정 사항 (확정)

| 항목 | 결정 |
| --- | --- |
| 초대 대상 | 하이브리드(SSO/기존계정/계정없는 외부인 모두) |
| 전송 방식 | 링크 복사(이메일 발송 없음) |
| 링크 유형 | 재사용(만료 + revoke) |
| 역할 | 생성 시 선택, 역할별 링크. 생성자의 `getAssignableRoles` 범위 이내 |
| 만료 | 생성 시 **직접 날짜 지정(필수)**. 과거 불가, 상한 cap(최대 now+365일). 무기한 없음 |
| 계정 없는 외부인 | 토큰 게이트 가입 허용(이름+이메일+비번). 입력 이메일이 기존 계정이면 가입 거부→로그인 유도 |

## 4. 설계

### 4.1 데이터 모델 (⚠️ 마이그레이션 = Review Gate)

`prisma/schema.prisma`에 추가:

```prisma
model ClassInvitation {
  id          String    @id @default(uuid())
  classId     String    @map("class_id")
  role        ClassRole
  token       String    @unique          // 불투명 랜덤(예: 32바이트 base64url)
  createdById String    @map("created_by_id")
  expiresAt   DateTime  @map("expires_at")
  revokedAt   DateTime? @map("revoked_at")
  usedCount   Int       @default(0) @map("used_count")
  createdAt   DateTime  @default(now()) @map("created_at")
  class       Class @relation(fields: [classId], references: [id], onDelete: Cascade)
  createdBy   User  @relation(fields: [createdById], references: [id])
  @@map("class_invitations")
  @@index([classId])
}
```

**토큰은 불투명 랜덤 문자열**(crypto.randomBytes → base64url). JWT 대신 DB 조회로 검증한다 — 재사용·만료·폐기를 한 곳(DB)에서 권위있게 관리하고 revoke가 즉시 반영되기 때문. (SSO에서 재사용하는 것은 토큰 포맷이 아니라 §4.4의 프로비저닝·Enrollment·세션·해싱 자산이다.)

마이그레이션은 CONSTITUTION 1.2 Review Gate 영역 → **오프라인 생성, 적용은 오너 승인**([[reference_offline_prisma_migration]]).

### 4.2 생성/관리 API (MANAGER/ADMIN)

기존 members route의 권한 패턴(`isManagementRole` + escalation 가드)을 그대로 따른다.

- **`POST /api/v1/classes/:classId/invitations`** — body `{ role, expiresAt }` (ISO 8601).
  - 권한: 해당 클래스 MANAGER 또는 글로벌 ADMIN.
  - **역할 가드**: `role`이 생성자의 `getAssignableRoles(globalRole, enrollmentRole)` 범위 이내여야 함(아니면 403). (members route와 동일: 비ADMIN은 MANAGER 역할 초대 불가.)
  - **만료 검증**: `expiresAt`은 필수 · 미래여야 함 · `now + MAX_INVITE_DAYS(365)` 이하. 위반 시 400. (무기한 없음.)
  - 토큰 생성 + DB insert. 반환 `{ id, token, url, role, expiresAt }`.
- **`GET /api/v1/classes/:classId/invitations`** — 활성(미폐기·미만료) 목록. 권한 동일.
- **`DELETE /api/v1/classes/:classId/invitations/:id`** — `revokedAt = now`. 권한 동일.

### 4.3 수락 흐름 (공개 라우트)

- **랜딩 페이지 `/join/[token]`** (비인증 허용):
  - 마운트 시 `GET /api/v1/invitations/:token`로 초대 정보 조회 → 유효하면 클래스명·역할 표시, 무효(없음/만료/폐기)면 안내 화면.
  - **세션 있음** → "이 클래스에 참여" 버튼 → `POST .../accept`(빈 body) → Enrollment upsert → 클래스로 이동.
  - **세션 없음** → 두 갈래:
    - **로그인(기존 계정/멋사 SSO)** → 로그인 페이지로 보내되 `callbackUrl=/join/<token>`로 되돌아오게 함 → 복귀 후 위 "세션 있음" 경로로 합류.
    - **새 계정 만들기** → 이름·이메일·비번 입력 → `POST .../accept` with `{ name, email, password }`.
- **`GET /api/v1/invitations/:token`** (공개): 토큰 검증(존재·미만료·미폐기) → `{ classId, className, role }` 또는 410/404.
- **`POST /api/v1/invitations/:token/accept`**:
  1. 토큰 재검증(미만료·미폐기).
  2. **세션 있음**: 그 사용자를 Enrollment upsert(이미 멤버면 no-op — 역할 변경 안 함). usedCount++.
  3. **세션 없음 + `{name,email,password}`**: 
     - 입력 email이 **기존 User에 있으면 409** → "이미 가입된 이메일입니다. 로그인 후 참여하세요." (자가 입력 이메일로 기존 계정에 합류 금지 — 탈취 방지.)
     - 없으면 `User` 생성(`passwordHash` = bcrypt, `auth-password.ts` 재사용) + Enrollment 생성 + `issueSessionCookie` + usedCount++.
  4. 응답: 합류한 classId(클라가 리다이렉트).

### 4.4 재사용 자산 (SSO/auth)
- `lib/auth-password.ts` — bcrypt 해싱/검증.
- `lib/auth.ts` / session-cookie — `issueSessionCookie`.
- `enrollment upsert` 패턴(members route / sso route).
- `getAssignableRoles`, `isManagementRole`(@campfire/shared) — 권한·역할 가드.
- 신규 가입자는 password 계정이므로 ExternalIdentity는 생성하지 않는다(그건 SSO 전용).

### 4.5 관리 UI
- **ClassSettingsModal 멤버 탭**에 "초대 링크" 섹션 추가:
  - 역할 선택(생성자 assignable 범위) + **만료 날짜 선택(date picker, 필수, 기본값 7일 후 제안, 최대 1년)** + "링크 만들기" → 생성된 링크 **복사 버튼**.
  - 활성 링크 목록(역할·만료·생성일) + 각 항목 **폐기(revoke)** 버튼.

## 5. 데이터 흐름

```
[관리자] 멤버탭 → 역할 선택 → POST /invitations → {token,url} → 복사
[수신자] /join/<token>
   GET /invitations/:token → 클래스명·역할 표시
   ├─ 세션O → POST accept → Enrollment upsert → 클래스 이동
   ├─ 세션X + 로그인 → /login?callbackUrl=/join/<token> → 복귀 → accept
   └─ 세션X + 신규가입 → POST accept{name,email,password}
        ├─ email 기존계정 → 409(로그인 유도)
        └─ 신규 → User(bcrypt)+Enrollment+세션 → 클래스 이동
```

## 6. 엣지 케이스 / 보안
- **만료/폐기/없음 토큰**: 랜딩에서 명확한 안내, accept는 410/404.
- **이미 멤버**: accept는 no-op(역할 변경 금지). "이미 참여 중" 안내.
- **역할 escalation**: 생성 시 `getAssignableRoles` 가드(비ADMIN은 MANAGER 초대 불가). 토큰의 role은 생성 시점에 고정.
- **공개 라우트 남용**: 토큰은 불투명 랜덤(추측 불가), 만료+revoke, usedCount 기록. (v1은 rate-limit 미도입 — 백로그.)
- **이메일 탈취 방지**: 자가 입력 이메일이 기존 계정과 일치하면 가입 거부(로그인 유도). SSO처럼 신뢰 email 자동연결은 하지 않는다.
- **클래스 삭제**: `onDelete: Cascade`로 초대도 정리.

## 7. 테스트 계획
- 토큰 생성/검증 유틸(랜덤·만료·revoke 판정) 단위 테스트.
- `POST /invitations` 권한·역할 가드(비ADMIN MANAGER 초대 403, assignable 위반 403), 만료 검증(과거/상한초과 400, 정상 통과).
- `GET /invitations/:token` 만료/폐기/정상.
- `POST accept`: 세션O 등록, 신규가입 생성+등록, 기존 이메일 409, 이미 멤버 no-op.
- 멤버탭 초대 섹션 렌더·생성·복사·폐기(컴포넌트 테스트).
- 마이그레이션 적용은 오너 환경 런타임 검증.

## 8. Definition of Done
- `pnpm verify` exit 0, 신규 테스트 통과, 기존 회귀 없음.
- 마이그레이션 SQL 오프라인 생성(미적용, 오너 승인 대기).
- 금지영역(NextAuth core, Socket.io room/event, LiveKit token/webhook, .env, deploy.sh) 미수정. Prisma 마이그레이션은 생성만(적용은 오너).
- 비밀정보 패턴 staged diff에 없음.
- 런타임 검증: 링크 생성→복사→신규가입/기존로그인 합류 동작.
