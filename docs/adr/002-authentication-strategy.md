# ADR-002: Authentication Strategy (NextAuth + JWT)

- **Status**: Proposed
- **Date**: 2026-04-22
- **Deciders**: 재헌
- **Related**: ROADMAP Phase 1 Week 1, ADR-001

## Context

본 프로젝트는 멋쟁이사자처럼 내부 교육 플랫폼으로, 다음과 같은 인증 요구사항이 있습니다:

- **다양한 사용자 역할**: 수강생, 강사, 조교(TA), 운영자 — 각 역할별 권한 차등
- **SSO 연동 가능성**: 기존 멋사 계정 체계와의 통합이 Phase 0 Open Question으로 남아 있음
- **실시간 서비스 인증**: Socket.io(채팅)와 LiveKit(화상)에서도 인증 토큰이 필요
- **탭 전환 시 세션 유지**: 채팅 ↔ 화상 ↔ 메타버스 탭 전환 시 재인증 없이 연결 유지
- **규모**: 피크 동접 300~400명, 여유치 800명까지 대응 설계
- **Phase 1 일정**: 4주 POC, Week 1에 인증 기반 완성 필요

현재 백엔드는 Next.js API Routes(Phase 2에 NestJS 전환 고려)이며, 프론트엔드는 Next.js 14 App Router를 사용합니다.

## Options Considered

### Option A: NextAuth (Auth.js) + JWT

- 설명: NextAuth.js v5(Auth.js)를 사용하여 인증 처리. JWT 전략으로 세션을 관리하고, Prisma Adapter로 사용자 정보를 DB에 저장.
- 장점
  - Next.js와 공식 통합, App Router 네이티브 지원
  - OAuth 프로바이더(Google, GitHub 등) 내장 — SSO 확장 용이
  - JWT 전략으로 DB 세션 조회 없이 토큰 검증 가능 (실시간 서비스에 유리)
  - Prisma Adapter 공식 지원
  - 오픈소스, 커뮤니티 활발
  - Phase 1 속도: 설정 기반으로 빠르게 구축 가능
- 단점
  - JWT 토큰 revocation이 즉시 반영되지 않음 (만료까지 유효)
  - NextAuth의 추상화가 커스텀 플로우에서 제약이 될 수 있음
  - Phase 2 NestJS 전환 시 NextAuth 의존성 분리 필요
- 예상 비용: 1~2일 (기본 설정 + 역할 기반 미들웨어)

### Option B: 자체 세션 관리 (Custom Session)

- 설명: express-session 또는 직접 구현한 세션 스토어(Redis)로 서버 사이드 세션 관리. 쿠키 기반 세션 ID 발급.
- 장점
  - 완전한 제어권: 세션 무효화, 동시 로그인 제한 등 세밀한 정책 가능
  - 세션 revocation 즉시 반영
  - 프레임워크 독립적 — NestJS 전환 시 그대로 사용 가능
- 단점
  - 모든 요청마다 Redis/DB 세션 조회 필요 (실시간 서비스에서 부하)
  - OAuth 플로우, CSRF 보호, 토큰 갱신 등을 직접 구현해야 함
  - SSO 연동 시 각 프로바이더별 구현 필요
  - Phase 1 일정에 부적합 (2주 이상 소요 예상)
- 예상 비용: 2~3주 (보안 감사 포함)

### Option C: Auth0 (SaaS)

- 설명: Auth0 관리형 서비스로 인증 전체를 위임. Universal Login + API 토큰 발급.
- 장점
  - 엔터프라이즈급 보안 기능 내장 (MFA, Brute-force 보호, 감사 로그)
  - SSO/SAML 연동 즉시 가능
  - 인증 관련 개발·유지보수 부담 최소
- 단점
  - 월 운영 비용: 무료 티어는 7,500 MAU, 이후 유료 (내부 교육 플랫폼에 과도)
  - 외부 서비스 의존: 장애 시 전체 플랫폼 인증 불가
  - 내부 교육 플랫폼의 데이터 주권 관점에서 부적합
  - 커스텀 로그인 플로우 제약 (Universal Login 강제)
  - 셀프호스팅 불가
- 예상 비용: 0.5일 (설정) + 월 $200~500 (규모 확장 시)

## Decision

**Option A (NextAuth + JWT)** 채택.

이유:

1. **Phase 1 속도**: 4주 POC에서 인증에 2주를 쓸 수 없음. NextAuth는 1~2일이면 기본 플로우 완성
2. **실시간 서비스 호환**: JWT는 Socket.io handshake와 LiveKit token 생성 시 DB 조회 없이 사용자 정보 추출 가능
3. **SSO 확장성**: 멋사 계정 체계 통합이 확정되면 OAuth 프로바이더 추가만으로 대응 가능
4. **비용**: 오픈소스, 추가 운영 비용 없음
5. **생태계 일관성**: Next.js + Prisma + NextAuth는 검증된 조합

JWT revocation 이슈는 단기 만료(15분) + Refresh Token 패턴으로 완화합니다.

## Consequences

### Positive

- 빠른 구축: Week 1 내 로그인/로그아웃 + 보호 라우트 완성 가능
- Socket.io/LiveKit에서 JWT 디코딩만으로 사용자 식별 가능
- 프로바이더 추가로 SSO 확장 용이

### Negative

- JWT 즉시 revocation 불가 — 단기 만료 + refresh 패턴으로 완화
- Phase 2 NestJS 전환 시 NextAuth 의존성 분리 작업 필요
- NextAuth 내부 동작에 대한 디버깅이 어려울 수 있음

### Neutral

- Prisma Adapter 사용으로 User/Account/Session 테이블 스키마가 NextAuth 규약을 따름

## Implementation Notes

### 토큰 전략

- **Access Token (JWT)**: 15분 만료, 사용자 ID + 역할 포함
- **Refresh Token**: httpOnly 쿠키, 7일 만료, DB 저장 (revocation 가능)
- **Socket.io**: 연결 시 JWT를 handshake auth로 전달, 서버에서 검증
- **LiveKit**: 별도 LiveKit Access Token 생성 (사용자 JWT로 인증 후 발급)

### 역할 모델

```typescript
enum UserRole {
  Student = 'STUDENT',
  Instructor = 'INSTRUCTOR',
  TA = 'TA',
  Admin = 'ADMIN',
}
```

역할은 JWT 클레임에 포함하여 매 요청마다 DB 조회 없이 권한 확인.

### 관련 코드 경로

- `apps/web/src/lib/auth.ts` — NextAuth 설정
- `apps/web/src/middleware.ts` — 보호 라우트 미들웨어
- `apps/api/src/auth/**` — 인증 관련 API (⚠️ Review Gate)
- `packages/shared/src/contracts/auth.ts` — 인증 관련 타입 계약

### Phase 2 전환 대비

- 인증 로직을 `packages/shared`에 최대한 분리
- JWT 검증 로직은 프레임워크 독립적으로 구현
- NestJS 전환 시 Passport.js + JWT Strategy로 마이그레이션 예상

## Revisit Triggers

- SSO 연동 방식 확정 시 (Open Question) — 프로바이더 추가 또는 SAML 필요 여부
- Phase 2 NestJS 전환 확정 시 — NextAuth 분리 전략 구체화
- 동시접속 800명 초과 시 — JWT 검증 부하 재평가
- 보안 감사에서 JWT 관련 지적 시

## References

- [NextAuth.js (Auth.js) v5 Documentation](https://authjs.dev)
- [NextAuth Prisma Adapter](https://authjs.dev/getting-started/adapters/prisma)
- [JWT Best Practices (RFC 8725)](https://datatracker.ietf.org/doc/html/rfc8725)
- PROJECT_CONTEXT.md Section 4.1, 4.2
