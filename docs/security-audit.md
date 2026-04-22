# Security Audit Report — 2026-04-23

## OWASP Top 10 점검

| # | 항목 | 상태 | 비고 |
|---|---|---|---|
| A01 | Broken Access Control | ✅ | 모든 API에 auth() 확인, RBAC 적용 |
| A02 | Cryptographic Failures | ✅ | bcrypt 해싱, JWT HS512, httpOnly 쿠키 |
| A03 | Injection | ✅ | Prisma ORM (파라미터 바인딩), Zod 입력 검증 |
| A04 | Insecure Design | ✅ | 역할 기반 권한, enrollment 검증 |
| A05 | Security Misconfiguration | ⚠️ | dev 환경 테스트 계정은 NODE_ENV 체크로 숨김 |
| A06 | Vulnerable Components | ✅ | 주기적 npm audit 필요 |
| A07 | Auth Failures | ✅ | 커스텀 JWT 인코딩, NextAuth 세션 |
| A08 | Software Integrity | ✅ | pnpm lockfile 사용 |
| A09 | Logging & Monitoring | ✅ | AuditLog 모델, Prometheus 메트릭 |
| A10 | SSRF | ✅ | 외부 URL 요청 없음 |

## 코드 레벨 점검

- eval/Function/innerHTML: 미사용 (rehype-sanitize로 XSS 방어)
- Raw SQL: 미사용 (Prisma ORM만)
- 인증 누락 API: auth, login만 공개 (의도적)
- 비밀 하드코딩: 테스트 계정 dev-only, API 키는 env
