import { describe, it, expect, beforeEach, vi } from 'vitest';

const findUniqueMock = vi.fn();
vi.mock('@/lib/prisma', () => ({
  prisma: {
    enrollment: {
      findUnique: (...args: unknown[]) => findUniqueMock(...args),
    },
  },
}));

import { canManageGroups, isValidGroupSlug } from '../group-permissions';

describe('isValidGroupSlug', () => {
  it('정상 케이스', () => {
    expect(isValidGroupSlug('a')).toBe(true);
    expect(isValidGroupSlug('cohort-7')).toBe(true);
    expect(isValidGroupSlug('group1')).toBe(true);
    expect(isValidGroupSlug('a1b2c3')).toBe(true);
    expect(isValidGroupSlug('a'.repeat(40))).toBe(true);
  });

  it('영문 대문자 거절', () => {
    expect(isValidGroupSlug('Cohort-7')).toBe(false);
    expect(isValidGroupSlug('GROUP')).toBe(false);
  });

  it('한글·특수문자 거절', () => {
    expect(isValidGroupSlug('조1')).toBe(false);
    expect(isValidGroupSlug('group_1')).toBe(false);
    expect(isValidGroupSlug('group!')).toBe(false);
    expect(isValidGroupSlug('group@1')).toBe(false);
  });

  it('하이픈 양끝 거절', () => {
    expect(isValidGroupSlug('-group')).toBe(false);
    expect(isValidGroupSlug('group-')).toBe(false);
    expect(isValidGroupSlug('-')).toBe(false);
  });

  it('빈 값/길이 초과 거절', () => {
    expect(isValidGroupSlug('')).toBe(false);
    expect(isValidGroupSlug('a'.repeat(41))).toBe(false);
  });

  it('non-string 거절', () => {
    // 런타임 안전성 검증 — 타입상 string만 받지만 외부 입력 가능성
    expect(isValidGroupSlug(null as unknown as string)).toBe(false);
    expect(isValidGroupSlug(undefined as unknown as string)).toBe(false);
    expect(isValidGroupSlug(123 as unknown as string)).toBe(false);
  });
});

describe('canManageGroups — 5종 역할 매트릭스', () => {
  beforeEach(() => {
    findUniqueMock.mockReset();
  });

  it.each([
    ['INSTRUCTOR', false],  // 매니저 전용으로 변경
    ['ASSISTANT', false],   // 매니저 전용으로 변경
    ['MANAGER', true],
    ['MENTOR', false],
    ['STUDENT', false],
  ] as const)('enrollment role %s → manage=%s', async (role, expected) => {
    findUniqueMock.mockResolvedValue({ role });
    const result = await canManageGroups('user1', 'USER', 'class1');
    expect(result).toBe(expected);
  });

  it('globalRole=ADMIN은 enrollment 무관하게 manage=true', async () => {
    // ADMIN 분기는 enrollment 조회 자체를 우회
    const result = await canManageGroups('user1', 'ADMIN', 'class1');
    expect(result).toBe(true);
    expect(findUniqueMock).not.toHaveBeenCalled();
  });

  it('userId 없으면 manage=false', async () => {
    const result = await canManageGroups(undefined, 'USER', 'class1');
    expect(result).toBe(false);
    expect(findUniqueMock).not.toHaveBeenCalled();
  });

  it('enrollment 없으면 manage=false', async () => {
    findUniqueMock.mockResolvedValue(null);
    const result = await canManageGroups('user1', 'USER', 'class1');
    expect(result).toBe(false);
  });
});
