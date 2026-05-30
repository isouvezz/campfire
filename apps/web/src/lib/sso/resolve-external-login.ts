import type { AuthProvider } from '@prisma/client';

export interface ExternalUserInput {
  provider: AuthProvider;
  externalId: string;
  email: string;
  name: string;
  classId?: string;
}

export interface ResolvedUser {
  id: string;
  name: string;
  email: string;
  role: string;
  sessionVersion: number;
}

/** 수렴 로직이 의존하는 데이터 연산 — 실제 구현은 prisma, 테스트는 mock 주입. */
export interface ResolveDeps {
  findIdentity(provider: AuthProvider, externalId: string): Promise<{ userId: string } | null>;
  findUserById(id: string): Promise<ResolvedUser | null>;
  findUserByEmail(email: string): Promise<ResolvedUser | null>;
  /** User + ExternalIdentity를 한 번에(원자적으로) 생성 — 고아 레코드 방지. */
  createUserWithIdentity(provider: AuthProvider, externalId: string, data: { email: string; name: string }): Promise<ResolvedUser>;
  linkIdentity(provider: AuthProvider, externalId: string, userId: string): Promise<void>;
  upsertEnrollment(userId: string, classId: string): Promise<void>;
}

/**
 * 외부 신원을 campfire User로 수렴한다.
 * 1) 기존 링크 → userId로 실제 사용자 조회 (권한·표시정보 신뢰)
 * 2) email 일치 기존 User → 자동연결
 * 3) 없으면 신규 생성 + 연결 (원자적)
 * classId가 있으면 Enrollment upsert — 단 best-effort(실패해도 로그인은 성공).
 */
export async function resolveExternalLogin(input: ExternalUserInput, deps: ResolveDeps): Promise<ResolvedUser> {
  let user: ResolvedUser;

  const linked = await deps.findIdentity(input.provider, input.externalId);
  if (linked) {
    // 링크가 가리키는 campfire 사용자를 userId로 직접 조회 — 실제 name/role/email(권한 포함)을 신뢰.
    const byId = await deps.findUserById(linked.userId);
    if (!byId) {
      // 링크는 있는데 사용자가 없음(고아 ExternalIdentity — onDelete:Cascade상 정상 경로엔 없음, DB 정합성 사고).
      // JWT claim으로 USER 세션을 합성하면 권한 강등/위조 위험 → fail-closed로 거부.
      throw new Error(`[sso] orphaned ExternalIdentity: userId=${linked.userId} not found`);
    }
    user = byId;
  } else {
    const existing = await deps.findUserByEmail(input.email);
    if (existing) {
      // email 자동연결. 단 권한 계정(ADMIN)에는 SSO로 자동 연결 금지 — 외부 토큰 발급자가
      // 임의 email로 admin 계정을 탈취하는 것을 차단(권한 상승 방어). 연결은 명시적 절차로만.
      if (existing.role === 'ADMIN') {
        throw new Error('[sso] ADMIN 계정은 SSO 자동연결 불가');
      }
      await deps.linkIdentity(input.provider, input.externalId, existing.id);
      user = existing;
    } else {
      // User + ExternalIdentity 원자적 생성 (둘 중 하나만 남는 부분상태 방지).
      try {
        user = await deps.createUserWithIdentity(input.provider, input.externalId, { email: input.email, name: input.name });
      } catch (err) {
        // 동시 신규 로그인 경합: 다른 요청이 먼저 같은 email/identity를 만들었을 수 있다(unique 위반).
        // 재조회해서 그 계정으로 수렴 — 한 번 실패해도 로그인이 깨지지 않게. (관측성 위해 원인 로깅)
        console.warn('[sso] createUserWithIdentity 실패, 경합 재조회 시도:', err instanceof Error ? err.message : err);
        const raced = await deps.findIdentity(input.provider, input.externalId);
        const racedUser = raced ? await deps.findUserById(raced.userId) : await deps.findUserByEmail(input.email);
        if (!racedUser) throw new Error('[sso] createUserWithIdentity 실패 후 재조회 불가');
        user = racedUser;
      }
    }
  }

  if (input.classId) {
    // 수강등록은 best-effort — 실패(예: 존재하지 않는 class 등)해도 로그인 자체는 성공시킨다.
    try {
      await deps.upsertEnrollment(user.id, input.classId);
    } catch (err) {
      console.warn('[sso] enrollment 실패(로그인은 계속):', err instanceof Error ? err.message : err);
    }
  }

  return user;
}
