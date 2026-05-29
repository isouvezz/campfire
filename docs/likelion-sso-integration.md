# likelion ↔ campfire SSO 연동 가이드

> bootcamp.likelion.net 등 likelion 서비스에서 **버튼 한 번으로 campfire에 입장**시키기 위한 통합 문서.
> campfire(수신부)는 구현·배포 완료. **likelion(발급부)에서 이 문서대로 토큰 발급기를 만들면 연동된다.**
>
> 관련: 설계 `docs/superpowers/specs/2026-05-29-likelion-sso-handoff-design.md`, 계획 `docs/superpowers/plans/2026-05-29-likelion-sso-handoff.md`, ESCALATION #10.

## 1. 개요

likelion 서비스(예: bootcamp.likelion.net)에 **로그인된 사용자**가 "캠프파이어 입장" 버튼을 누르면:

1. likelion이 그 사용자 신원을 담은 **서명된 토큰**을 만들어
2. `https://campfire.likelion.net/sso/likelion?t=<토큰>` 으로 보내고
3. campfire가 토큰을 검증해서 — 계정이 **있으면 로그인, 없으면 자동 회원가입 후 로그인** — 지정한 강의로 입장시킨다.

평문 파라미터(`?userId=&email=`)는 위조 가능하므로 쓰지 않는다. **반드시 서명된 토큰**으로 신원을 넘긴다.

## 2. 전체 플로우

```
[bootcamp.likelion.net] (사용자 로그인 상태)
   │  "캠프파이어 입장" 클릭
   │  → likelion 서버가 핸드오프 토큰 생성(HS256 서명)
   ▼
GET https://campfire.likelion.net/sso/likelion?t=<JWT>
   │
   ├─ 서명·만료(exp)·필수 claim·jti(1회용) 검증
   │     실패 → 302/307 https://campfire.likelion.net/login?error=sso
   │
   ├─ 신원 수렴
   │     ① 이미 연동된 likelion 계정 → 기존 campfire 사용자로 로그인
   │     ② 같은 email의 campfire 사용자 존재 → 그 계정에 자동 연결
   │     ③ 둘 다 없음 → campfire 사용자 자동 생성(비밀번호 없음)
   │
   ├─ classId가 있으면 해당 강의 수강등록(STUDENT)
   │
   ▼  campfire 세션 쿠키 발급 → 리다이렉트
       classId 있음 → https://campfire.likelion.net/c/<classId>
       없음        → https://campfire.likelion.net/
```

## 3. likelion 측이 구현할 것

"캠프파이어 입장" 액션에서:

1. 현재 로그인된 사용자 정보(likelion userId, email, name)와 입장할 campfire `classId`로 **HS256 JWT를 서명**한다.
2. 사용자를 `https://campfire.likelion.net/sso/likelion?t=<JWT>` 로 **리다이렉트**(또는 그 URL을 버튼 링크로) 한다.

토큰은 **요청마다 새로 발급**한다(짧은 만료 + jti 1회용이라 재사용 불가).

## 4. 핸드오프 토큰 계약

| 항목 | 값 |
|---|---|
| 알고리즘 | **HS256** (공유 비밀키. 추후 RS256 전환 가능 — §7) |
| 비밀키 | `LIKELION_SSO_SECRET` — campfire·likelion이 **동일한 값** 공유 (§7) |
| 전달 | `GET https://campfire.likelion.net/sso/likelion?t=<JWT>` |

### payload 필드

| claim | 필수 | 설명 |
|---|---|---|
| `sub` | ✅ | likelion 사용자 고유 ID(문자열). campfire가 이 값으로 신원을 식별·연동한다. **변하지 않는 값**이어야 함. |
| `email` | ✅ | 사용자 email. 신규/자동연결 판단 기준. **likelion이 소유를 보증한 검증된 email**이어야 함(§8). |
| `name` | ✅ | 표시 이름. |
| `classId` | 선택 | 입장할 campfire 강의 ID. 없으면 홈으로 입장. 매핑은 §6. |
| `role` | 선택 | likelion 역할(현재 campfire는 미사용, 향후 매핑용). |
| `iat` | ✅ | 발급 시각(Unix seconds). |
| `exp` | ✅ | 만료 시각. **짧게**(권장 ≤ 수 분). 입장 직후 1회용이므로 길 필요 없다. |
| `jti` | ✅ | 토큰 고유 ID(매번 다른 랜덤/UUID). campfire가 **1회용으로 소비**(재사용 차단). |

### 예시 — 토큰 발급 (Node.js)

```js
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

function makeCampfireHandoffToken(user, classId) {
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      sub: String(user.id),       // likelion userId
      email: user.email,          // 검증된 email
      name: user.name,
      classId,                    // 선택
      iat: now,
      exp: now + 120,             // 2분
      jti: crypto.randomUUID(),   // 매번 새로
    },
    process.env.LIKELION_SSO_SECRET,   // campfire와 공유한 값
    { algorithm: 'HS256' },
  );
}

// 사용: 캠프파이어 입장 핸들러
const token = makeCampfireHandoffToken(currentUser, 'campfire-class-id');
res.redirect(`https://campfire.likelion.net/sso/likelion?t=${token}`);
```

### 예시 — 토큰 발급 (Python)

```python
import time, uuid, jwt   # PyJWT

def make_campfire_handoff_token(user, class_id, secret):
    now = int(time.time())
    return jwt.encode(
        {
            "sub": str(user.id),
            "email": user.email,
            "name": user.name,
            "classId": class_id,
            "iat": now,
            "exp": now + 120,
            "jti": str(uuid.uuid4()),
        },
        secret,                 # LIKELION_SSO_SECRET
        algorithm="HS256",
    )
```

## 5. campfire 동작 (likelion이 기대할 수 있는 것)

엔드포인트: `GET https://campfire.likelion.net/sso/likelion?t=<JWT>`

**검증:**
- 서명(HS256, 알고리즘 고정 — `alg:none` 등 우회 불가), `exp` 만료, 필수 claim(`sub/email/name/jti`) 존재를 모두 확인.
- `jti`는 1회용으로 소비 — **같은 토큰 재요청은 거부**(replay 차단, Redis 기반·다중 인스턴스 공유).

**신원 수렴(§2의 ①②③):** 기존 연동 → email 자동연결 → 신규 생성. 신규/외부 전용 계정은 **campfire 자체 비밀번호가 없다**(password 로그인 불가, SSO로만 진입).

**classId 처리:**
- 유효한 강의면 → 수강등록(STUDENT, 중복은 무시) 후 `/c/<classId>`로 입장.
- 존재하지 않는 classId면 → **수강등록을 건너뛰고 로그인만 성공**시킨 뒤 홈(`/`)으로(에러로 막지 않음).

**실패 시 동작(공통):** 서명/만료/형식/필수claim/jti재사용 등 어떤 실패도 사용자에게 상세 사유를 노출하지 않고 `https://campfire.likelion.net/login?error=sso` 로 리다이렉트(HTTP 307). 시크릿 미설정 시에도 동일(기능 dormant).

## 6. classId 매핑 (⚠️ 협의 필요)

토큰의 `classId`는 **campfire의 강의 ID**여야 한다. likelion 측 강의/부트캠프 식별자와 campfire `classId`를 어떻게 매핑할지 합의가 필요하다. 선택지:
- (a) campfire 강의 생성 시 부여되는 ID를 likelion이 보관(강의별 매핑 테이블).
- (b) 공통 식별자(예: 부트캠프 코드)를 campfire `classId`로 사용하도록 정렬.
- (c) campfire가 별도 매핑 API/조회를 제공.

**누가 매핑을 관리하는지**가 미정 — 연동 착수 시 먼저 정해야 한다.

## 7. 시크릿 공유 / 교체

- 현재 campfire `LIKELION_SSO_SECRET`은 **campfire가 생성한 임시 랜덤값**이 운영 `.env`에 설정돼 있다(64자 hex).
- HS256은 **양쪽이 같은 값**을 써야 동작한다. 실연동하려면:
  1. campfire·likelion이 **합의된 강한 랜덤 시크릿**을 정하고(한쪽 생성 → 안전 채널로 공유),
  2. 양쪽 운영 환경변수(`LIKELION_SSO_SECRET`)에 동일 값을 설정,
  3. campfire는 값 교체 후 web 재기동 필요(운영 `.env` + 컨테이너 env).
- **공유 채널 주의**: 시크릿은 절대 git/평문 로그에 남기지 않는다(현재 `.env`는 gitignored, 서버에만 존재).
- **향후 RS256 전환**: 비대칭으로 가면 likelion이 개인키로 서명, campfire가 공개키(JWKS 등)로 검증 — 공유 비밀키가 불필요해진다. 키 회전·다중 발급자에 유리. 필요 시 campfire 검증부(`verifyLikelionToken`)에 알고리즘/키 소스만 확장하면 된다.

## 8. 보안 주의

- **HTTPS 전송 필수**(토큰이 URL에 노출되므로 짧은 exp + jti 1회용으로 위험 최소화).
- `exp`를 짧게(수 분 이내). 토큰은 입장 직후 1회만 쓰인다.
- `email` 신뢰 가정: campfire는 같은 email의 기존 계정에 **자동 연결**한다. likelion이 **검증되지 않은 email**을 넣으면, 그 email의 기존 campfire 계정(권한 포함)에 연결될 수 있다 → likelion은 **소유 확인된 email만** 토큰에 담아야 한다.
- 시크릿 유출 시 누구나 유효 토큰을 위조할 수 있으므로 관리·회전 주의.

## 9. 현재 상태 / 체크리스트

**campfire 측 (구현·배포 완료):**
- [x] `/sso/likelion` 라우트 + 토큰 검증(`verifyLikelionToken`) + jti 1회용(`consumeJti`, Redis) + 신원 수렴(`resolveExternalLogin`) + 세션 발급
- [x] `ExternalIdentity` 테이블 + `password_hash` nullable (운영 DB 적용 완료)
- [x] `LIKELION_SSO_SECRET` env 배선(docker-compose.prod.yml) + 운영 `.env` 설정(임시 랜덤값)
- [x] 9개 시나리오(신규/재방문/email연결/위조/만료/jti재사용/claim누락/무토큰) prod 검증 완료
- [ ] **엣지 하드닝(존재하지 않는 classId graceful, 원자적 생성, fail-closed) — main 미머지/미배포 상태.** 별도 PR·배포 필요.

**likelion 측 (TODO):**
- [ ] 핸드오프 토큰 발급기 구현(§3, §4)
- [ ] `LIKELION_SSO_SECRET` 합의·공유(§7)
- [ ] classId ↔ likelion 강의 식별자 매핑 합의(§6)
- [ ] "캠프파이어 입장" 진입점(버튼/리다이렉트) 연결

## 10. 참고 (campfire 코드 경로)

| 파일 | 역할 |
|---|---|
| `apps/web/src/app/sso/likelion/route.ts` | SSO 입장 라우트(검증→jti→수렴→세션→리다이렉트) |
| `apps/web/src/lib/sso/handoff-token.ts` | 토큰 검증(`verifyLikelionToken`) |
| `apps/web/src/lib/sso/jti-store.ts` | jti 1회용 소비(Redis) |
| `apps/web/src/lib/sso/resolve-external-login.ts` | 신원 수렴(provider 공통 — SaaS 재사용 가능) |
| `apps/web/src/lib/session-cookie.ts` | campfire 세션 쿠키 발급 |
| `prisma/schema.prisma` | `ExternalIdentity` 모델, `AuthProvider` enum |
