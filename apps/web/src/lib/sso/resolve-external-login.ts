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
    user = byId ?? { id: linked.userId, name: input.name, email: input.email, role: 'USER' };
  } else {
    const existing = await deps.findUserByEmail(input.email);
    if (existing) {
      await deps.linkIdentity(input.provider, input.externalId, existing.id);
      user = existing;
    } else {
      // User + ExternalIdentity 원자적 생성 (둘 중 하나만 남는 부분상태 방지).
      user = await deps.createUserWithIdentity(input.provider, input.externalId, { email: input.email, name: input.name });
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
