import { describe, it, expect } from 'vitest';
import { resolveChannelPeople, type EnrollmentLite } from '../channel-access-people';

function enr(over: Partial<EnrollmentLite> & { role: string; name: string }): EnrollmentLite {
  return {
    role: over.role, name: over.name, email: over.email ?? `${over.name}@x.io`,
    avatarUrl: over.avatarUrl ?? null, status: over.status ?? 'offline',
    statusMessage: over.statusMessage ?? null, statusEmoji: over.statusEmoji ?? null,
  };
}

const ENR = new Map<string, EnrollmentLite>([
  ['u1', enr({ role: 'STUDENT', name: '가' })],
  ['u2', enr({ role: 'MANAGER', name: '나' })],
  ['u3', enr({ role: 'STUDENT', name: '다' })],
]);

describe('resolveChannelPeople', () => {
  it('직접 멤버만', () => {
    const r = resolveChannelPeople(['u1', 'u2'], [], ENR);
    expect(r.map((p) => p.userId).sort()).toEqual(['u1', 'u2']);
    const u2 = r.find((p) => p.userId === 'u2')!;
    expect(u2.role).toBe('MANAGER');
    expect(u2.name).toBe('나');
  });

  it('그룹 멤버만', () => {
    const r = resolveChannelPeople([], ['u1', 'u3'], ENR);
    expect(r.map((p) => p.userId).sort()).toEqual(['u1', 'u3']);
  });

  it('직접+그룹 + 다중 그룹 중복 → userId 1회만', () => {
    const r = resolveChannelPeople(['u1'], ['u1', 'u3', 'u3'], ENR);
    expect(r.map((p) => p.userId).sort()).toEqual(['u1', 'u3']);
    expect(r.length).toBe(2);
  });

  it('enrollment 없는 유저(유령)는 제외', () => {
    const r = resolveChannelPeople(['u1', 'ghost'], ['alsoGhost'], ENR);
    expect(r.map((p) => p.userId)).toEqual(['u1']);
  });

  it('빈 입력 → []', () => {
    expect(resolveChannelPeople([], [], ENR)).toEqual([]);
  });

  it('Member 필드 매핑 + 이름 정렬', () => {
    const r = resolveChannelPeople(['u3', 'u1', 'u2'], [], ENR);
    expect(r.map((p) => p.name)).toEqual(['가', '나', '다']);
    expect(r[0]).toMatchObject({ userId: 'u1', email: '가@x.io', status: 'offline', statusMessage: null });
  });
});
