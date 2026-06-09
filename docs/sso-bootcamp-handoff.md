# 부트캠프 → campfire SSO 핸드오프 (공유키 JWT)

부트캠프(glob-rusk)에서 로그인한 사용자가 **재로그인 없이** campfire로 입장하는 방식.
중앙 OAuth(IdP)를 거치지 않고, **양쪽이 공유하는 비밀키로 서명한 JWT 한 장**으로 처리한다.

## 흐름

```
부트캠프: 공유키로 HS256 서명한 JWT 발급
   │  "campfire 입장하기" 버튼 → redirect
   ▼
GET https://<campfire>/sso/likelion?t=<JWT>
   ▼
campfire /sso/likelion:
   1. 공유키(LIKELION_SSO_SECRET)로 verify — 서명·만료(exp)·필수 claim 검증
   2. jti 1회용 소비(Redis) — 재사용(replay) 차단
   3. 기존 사용자면 로그인 / 없으면 가입 (resolveExternalLogin)
   4. classId 있으면 해당 클래스 자동 수강등록
   5. campfire 세션 쿠키 발급 → /c/{classId} 로 입장
   실패는 모두 /login?error=sso (fail-closed)
```

## 쿼리 파라미터

| 이름 | 값 |
|---|---|
| `t` | 부트캠프가 서명한 JWT (`https://<campfire>/sso/likelion?t=<JWT>`) |

## 토큰 claims (payload)

| claim | 필수 | 설명 |
|---|---|---|
| `sub` | ✅ | 부트캠프 userId (외부 식별자 → campfire ExternalIdentity) |
| `email` | ✅ | 이메일 (기존 계정 매칭/신규 생성에 사용) |
| `name` | ✅ | 표시 이름 |
| `classId` | ⬜ | 입장할 campfire class id (= 부트캠프 course_id, 예: `kdt-python-1st`). 있으면 자동 수강등록 |
| `role` | ⬜ | 부트캠프 role (매핑용, 선택) |
| `jti` | ✅ | 1회용 토큰 id (재사용 차단) |
| `exp` | ✅ | 만료 시각(Unix sec). **짧게**(예: 60초) — 없으면 거부 |

## 부트캠프 발급 코드 (Node 예시)

```js
import jwt from 'jsonwebtoken';
import crypto from 'crypto';

function buildCampfireEntryUrl(user, courseId) {
  const token = jwt.sign(
    {
      sub: String(user.id),
      email: user.email,
      name: user.name,
      classId: courseId,            // 선택: 입장할 클래스
      jti: crypto.randomUUID(),     // 1회용
    },
    process.env.LIKELION_SSO_SECRET, // ← campfire와 공유하는 동일 값
    { algorithm: 'HS256', expiresIn: '60s' },
  );
  return `https://campfire.likelion.net/sso/likelion?t=${encodeURIComponent(token)}`;
}
// "입장하기" 버튼 onClick → window.location = buildCampfireEntryUrl(...)
```

## 설정 (env)

campfire / 부트캠프 **양쪽에 동일한 값**:
```
LIKELION_SSO_SECRET="<충분히 긴 랜덤 시크릿>"
```
- campfire: `apps/web/.env` (gitignore) — `.env.example` 참고
- 검증 로직: `apps/web/src/lib/sso/handoff-token.ts`, 라우트: `apps/web/src/app/sso/likelion/route.ts`

## 보안 메모

- **대칭키 신뢰 모델** — 시크릿이 유출되면 누구나 임의 사용자로 토큰을 위조할 수 있다. 시크릿은 서버에서만 보관하고 절대 노출 금지.
- email/name 등 프로필은 **부트캠프 claim을 신뢰**한다(독립 검증 없음).
- replay는 `jti`(Redis 1회용) + 짧은 `exp`로 차단된다 — 발급 시 `jti`는 매번 새로, `exp`는 짧게.
- ADMIN 계정은 SSO 자동연결이 차단된다(권한 탈취 방어, `resolveExternalLogin`).
