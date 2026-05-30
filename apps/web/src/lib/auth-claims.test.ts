import { describe, it, expect, vi } from 'vitest';
import { resolveJwtClaims, JWT_CLAIM_TTL_MS } from './auth-claims';

const NOW = 1_000_000_000_000;

describe('resolveJwtClaims', () => {
  it('로그인(user 있음): DB 조회 없이 claims·refreshedAt 세팅', async () => {
    const fetchUser = vi.fn();
    const claims = await resolveJwtClaims(
      {},
      { id: 'u1', role: 'USER', name: '정민경' },
      NOW,
      fetchUser,
    );
    expect(claims).toMatchObject({ id: 'u1', role: 'USER', name: '정민경', refreshedAt: NOW });
    expect(fetchUser).not.toHaveBeenCalled();
  });

  it('기존 세션 fresh(TTL 이내): DB 조회 안 함, 이름 유지', async () => {
    const fetchUser = vi.fn();
    const claims = await resolveJwtClaims(
      { id: 'u1', role: 'USER', name: '신매니저', refreshedAt: NOW - 1000 },
      undefined,
      NOW,
      fetchUser,
    );
    expect(fetchUser).not.toHaveBeenCalled();
    expect(claims?.name).toBe('신매니저');
  });

  it('기존 세션 stale(TTL 초과): DB에서 name·role 갱신 + refreshedAt 갱신', async () => {
    const fetchUser = vi.fn().mockResolvedValue({ name: 'LX팀_정민경_테스트', globalRole: 'USER', isActive: true, sessionVersion: 0 });
    const claims = await resolveJwtClaims(
      { id: 'u1', role: 'USER', name: '신매니저', refreshedAt: NOW - JWT_CLAIM_TTL_MS - 1 },
      undefined,
      NOW,
      fetchUser,
    );
    expect(fetchUser).toHaveBeenCalledWith('u1');
    expect(claims?.name).toBe('LX팀_정민경_테스트');
    expect(claims?.role).toBe('USER');
    expect(claims?.refreshedAt).toBe(NOW);
  });

  it('role 변경도 TTL 갱신에 반영(권한 stale 해소)', async () => {
    const fetchUser = vi.fn().mockResolvedValue({ name: '홍길동', globalRole: 'ADMIN', isActive: true, sessionVersion: 0 });
    const claims = await resolveJwtClaims(
      { id: 'u1', role: 'USER', name: '홍길동', refreshedAt: NOW - JWT_CLAIM_TTL_MS - 1 },
      undefined,
      NOW,
      fetchUser,
    );
    expect(claims?.role).toBe('ADMIN');
  });

  it('백워드 호환: refreshedAt 없는 옛 토큰은 stale로 간주해 갱신', async () => {
    const fetchUser = vi.fn().mockResolvedValue({ name: '새이름', globalRole: 'USER', isActive: true, sessionVersion: 0 });
    const claims = await resolveJwtClaims(
      { id: 'u1', role: 'USER', name: '옛이름' },
      undefined,
      NOW,
      fetchUser,
    );
    expect(fetchUser).toHaveBeenCalledWith('u1');
    expect(claims?.name).toBe('새이름');
    expect(claims?.refreshedAt).toBe(NOW);
  });

  it('TTL 정확히 경계(=TTL)면 아직 fresh', async () => {
    const fetchUser = vi.fn();
    await resolveJwtClaims(
      { id: 'u1', role: 'USER', name: 'n', refreshedAt: NOW - JWT_CLAIM_TTL_MS },
      undefined,
      NOW,
      fetchUser,
    );
    expect(fetchUser).not.toHaveBeenCalled();
  });

  it('fetchUser가 null(삭제 사용자)이면 세션 무효화(null 반환) — 좀비 세션 차단(H2)', async () => {
    const fetchUser = vi.fn().mockResolvedValue(null);
    const claims = await resolveJwtClaims(
      { id: 'u1', role: 'USER', name: '신매니저', refreshedAt: NOW - JWT_CLAIM_TTL_MS - 1 },
      undefined,
      NOW,
      fetchUser,
    );
    expect(claims).toBeNull();
  });

  it('비활성(isActive=false) 사용자도 stale 시 세션 무효화(null 반환)', async () => {
    const fetchUser = vi.fn().mockResolvedValue({ name: '정지유저', globalRole: 'USER', isActive: false, sessionVersion: 0 });
    const claims = await resolveJwtClaims(
      { id: 'u1', role: 'USER', name: '정지유저', refreshedAt: NOW - JWT_CLAIM_TTL_MS - 1 },
      undefined,
      NOW,
      fetchUser,
    );
    expect(claims).toBeNull();
  });

  it('M1: 세션버전 불일치(비번 변경 후)면 stale 시 무효화(null 반환)', async () => {
    const fetchUser = vi.fn().mockResolvedValue({ name: '홍길동', globalRole: 'USER', isActive: true, sessionVersion: 2 });
    const claims = await resolveJwtClaims(
      { id: 'u1', role: 'USER', name: '홍길동', refreshedAt: NOW - JWT_CLAIM_TTL_MS - 1, sessionVersion: 1 },
      undefined,
      NOW,
      fetchUser,
    );
    expect(claims).toBeNull();
  });

  it('M1: 세션버전 일치면 정상 갱신(무효화 안 함)', async () => {
    const fetchUser = vi.fn().mockResolvedValue({ name: '홍길동', globalRole: 'USER', isActive: true, sessionVersion: 3 });
    const claims = await resolveJwtClaims(
      { id: 'u1', role: 'USER', name: '홍길동', refreshedAt: NOW - JWT_CLAIM_TTL_MS - 1, sessionVersion: 3 },
      undefined,
      NOW,
      fetchUser,
    );
    expect(claims).not.toBeNull();
    expect(claims?.name).toBe('홍길동');
  });

  it('M1 백워드 호환: sessionVersion 없는 옛 토큰은 무효화 안 함(통과)', async () => {
    const fetchUser = vi.fn().mockResolvedValue({ name: '홍길동', globalRole: 'USER', isActive: true, sessionVersion: 5 });
    const claims = await resolveJwtClaims(
      { id: 'u1', role: 'USER', name: '홍길동', refreshedAt: NOW - JWT_CLAIM_TTL_MS - 1 },
      undefined,
      NOW,
      fetchUser,
    );
    expect(claims).not.toBeNull();
  });

  it('로그인 시 user.sessionVersion이 토큰에 기록된다', async () => {
    const fetchUser = vi.fn();
    const claims = await resolveJwtClaims(
      {},
      { id: 'u1', role: 'USER', name: '홍길동', sessionVersion: 7 },
      NOW,
      fetchUser,
    );
    expect(claims?.sessionVersion).toBe(7);
    expect(fetchUser).not.toHaveBeenCalled();
  });

  it('id 없는 토큰(미인증)은 조회 안 함', async () => {
    const fetchUser = vi.fn();
    await resolveJwtClaims({}, undefined, NOW, fetchUser);
    expect(fetchUser).not.toHaveBeenCalled();
  });
});
