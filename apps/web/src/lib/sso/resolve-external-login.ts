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
  findUserByEmail(email: string): Promise<ResolvedUser | null>;
  createUser(data: { email: string; name: string }): Promise<ResolvedUser>;
  linkIdentity(provider: AuthProvider, externalId: string, userId: string): Promise<void>;
  upsertEnrollment(userId: string, classId: string): Promise<void>;
}

/**
 * 외부 신원을 campfire User로 수렴한다.
 * 1) 기존 링크 → 그 사용자
 * 2) email 일치 기존 User → 자동연결
 * 3) 없으면 신규 생성 + 연결
 * classId가 있으면 Enrollment upsert.
 */
export async function resolveExternalLogin(input: ExternalUserInput, deps: ResolveDeps): Promise<ResolvedUser> {
  let user: ResolvedUser;

  const linked = await deps.findIdentity(input.provider, input.externalId);
  if (linked) {
    const byEmail = await deps.findUserByEmail(input.email);
    // 링크가 가리키는 사용자를 신뢰. email 조회는 동일 사용자일 때 표시정보 보강용.
    user = byEmail && byEmail.id === linked.userId ? byEmail : { id: linked.userId, name: input.name, email: input.email, role: 'USER' };
  } else {
    const existing = await deps.findUserByEmail(input.email);
    if (existing) {
      await deps.linkIdentity(input.provider, input.externalId, existing.id);
      user = existing;
    } else {
      const created = await deps.createUser({ email: input.email, name: input.name });
      await deps.linkIdentity(input.provider, input.externalId, created.id);
      user = created;
    }
  }

  if (input.classId) {
    await deps.upsertEnrollment(user.id, input.classId);
  }

  return user;
}
