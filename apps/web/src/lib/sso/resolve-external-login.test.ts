import { describe, it, expect, vi } from 'vitest';
import { resolveExternalLogin, type ResolveDeps, type ExternalUserInput } from './resolve-external-login';

const input: ExternalUserInput = {
  provider: 'LIKELION',
  externalId: '12345',
  email: 'user@likelion.net',
  name: '홍길동',
  classId: 'class-1',
};

function deps(overrides: Partial<ResolveDeps>): ResolveDeps {
  return {
    findIdentity: vi.fn().mockResolvedValue(null),
    findUserById: vi.fn().mockResolvedValue(null),
    findUserByEmail: vi.fn().mockResolvedValue(null),
    createUserWithIdentity: vi.fn().mockResolvedValue({ id: 'new-user', name: '홍길동', email: input.email, role: 'USER' }),
    linkIdentity: vi.fn().mockResolvedValue(undefined),
    upsertEnrollment: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('resolveExternalLogin', () => {
  it('기존 링크가 있으면 userId로 조회한 실제 사용자(권한 포함)를 반환하고 새로 만들지 않는다', async () => {
    const d = deps({
      findIdentity: vi.fn().mockResolvedValue({ userId: 'linked-user' }),
      // 외부 email과 다른 email·ADMIN 권한을 가진 실제 계정
      findUserById: vi.fn().mockResolvedValue({ id: 'linked-user', name: '관리자', email: 'admin@campfire.net', role: 'ADMIN' }),
    });
    const result = await resolveExternalLogin(input, d);
    expect(result).toEqual({ id: 'linked-user', name: '관리자', email: 'admin@campfire.net', role: 'ADMIN' });
    expect(d.findUserById).toHaveBeenCalledWith('linked-user');
    expect(d.createUserWithIdentity).not.toHaveBeenCalled();
    expect(d.linkIdentity).not.toHaveBeenCalled();
  });

  it('링크 없고 email이 기존 User와 같으면 그 계정에 자동연결한다', async () => {
    const d = deps({
      findUserByEmail: vi.fn().mockResolvedValue({ id: 'existing', name: '홍길동', email: input.email, role: 'USER' }),
    });
    const result = await resolveExternalLogin(input, d);
    expect(result.id).toBe('existing');
    expect(d.linkIdentity).toHaveBeenCalledWith('LIKELION', '12345', 'existing');
    expect(d.createUserWithIdentity).not.toHaveBeenCalled();
  });

  it('링크도 email도 없으면 User+Identity를 원자적으로 생성한다', async () => {
    const d = deps({});
    const result = await resolveExternalLogin(input, d);
    expect(result.id).toBe('new-user');
    expect(d.createUserWithIdentity).toHaveBeenCalledWith('LIKELION', '12345', { email: input.email, name: input.name });
    // 원자 생성이므로 별도 linkIdentity 호출은 없다.
    expect(d.linkIdentity).not.toHaveBeenCalled();
  });

  it('classId가 있으면 Enrollment를 upsert한다', async () => {
    const d = deps({});
    await resolveExternalLogin(input, d);
    expect(d.upsertEnrollment).toHaveBeenCalledWith('new-user', 'class-1');
  });

  it('classId가 없으면 Enrollment를 만들지 않는다', async () => {
    const d = deps({});
    await resolveExternalLogin({ ...input, classId: undefined }, d);
    expect(d.upsertEnrollment).not.toHaveBeenCalled();
  });

  it('Enrollment가 실패해도 로그인(사용자 반환)은 성공한다 (best-effort)', async () => {
    const d = deps({
      upsertEnrollment: vi.fn().mockRejectedValue(new Error('class not found')),
    });
    const result = await resolveExternalLogin(input, d);
    expect(result.id).toBe('new-user');
    expect(d.upsertEnrollment).toHaveBeenCalled();
  });

  it('email이 ADMIN 계정과 일치하면 자동연결하지 않고 거부한다 (권한 탈취 방어)', async () => {
    const d = deps({
      findUserByEmail: vi.fn().mockResolvedValue({ id: 'admin', name: '관리자', email: input.email, role: 'ADMIN' }),
    });
    await expect(resolveExternalLogin(input, d)).rejects.toThrow();
    expect(d.linkIdentity).not.toHaveBeenCalled();
  });

  it('링크는 있는데 사용자가 없으면(고아 레코드) 합성 세션 대신 거부한다', async () => {
    const d = deps({
      findIdentity: vi.fn().mockResolvedValue({ userId: 'gone' }),
      findUserById: vi.fn().mockResolvedValue(null),
    });
    await expect(resolveExternalLogin(input, d)).rejects.toThrow();
  });

  it('동시 신규생성 경합으로 생성이 실패하면 재조회해서 그 계정으로 수렴한다', async () => {
    // createUserWithIdentity가 unique 위반으로 throw → 다른 요청이 만든 계정을 재조회.
    const racedUser = { id: 'raced', name: '홍길동', email: input.email, role: 'USER' };
    const d = deps({
      createUserWithIdentity: vi.fn().mockRejectedValue(new Error('Unique constraint failed')),
      // 첫 findIdentity는 null(신규로 진입), 재조회 시엔 경합 상대가 만든 링크가 보임.
      findIdentity: vi.fn().mockResolvedValueOnce(null).mockResolvedValue({ userId: 'raced' }),
      findUserById: vi.fn().mockResolvedValue(racedUser),
    });
    const result = await resolveExternalLogin(input, d);
    expect(result.id).toBe('raced');
  });
});
