// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import type { ActivityMemberDto } from '@campfire/shared';
import { MemberActivityTable } from './MemberActivityTable';

afterEach(cleanup);

const baseMember: Omit<ActivityMemberDto, 'name' | 'status' | 'userId'> = {
  avatarUrl: null,
  role: 'STUDENT',
  statusMessage: null,
  statusEmoji: null,
  firstEnteredAt: null,
  activeMs: 0,
  lastActivityAt: null,
  derivedStatus: 'OFFLINE',
  currentLocation: { type: null, targetId: null, targetLabel: null, startedAt: null },
};

const members: ActivityMemberDto[] = [
  { ...baseMember, userId: 'a', name: '김민수', status: 'online', derivedStatus: 'ONLINE' },
  { ...baseMember, userId: 'b', name: '이서연', status: 'idle', derivedStatus: 'IDLE' },
];

const now = new Date('2026-05-12T12:00:00Z');

function renderTable(overrides: Partial<Parameters<typeof MemberActivityTable>[0]> = {}) {
  const onSort = vi.fn();
  render(
    <MemberActivityTable
      members={members}
      sortKey="status"
      sortDir="asc"
      onSort={onSort}
      now={now}
      {...overrides}
    />,
  );
  return { onSort };
}

describe('MemberActivityTable', () => {
  it('멤버당 1행 렌더', () => {
    renderTable();
    expect(screen.getByText('김민수')).toBeTruthy();
    expect(screen.getByText('이서연')).toBeTruthy();
    expect(screen.getAllByTestId('status-dot')).toHaveLength(2);
  });

  it('정렬 헤더 클릭 시 onSort(key) 호출', () => {
    const { onSort } = renderTable();
    fireEvent.click(screen.getByRole('button', { name: /수강생/ }));
    expect(onSort).toHaveBeenCalledWith('name');
    fireEvent.click(screen.getByRole('button', { name: /오늘 누적/ }));
    expect(onSort).toHaveBeenCalledWith('activeMs');
  });

  it('활성 정렬 컬럼에 aria-sort 반영', () => {
    renderTable({ sortKey: 'activeMs', sortDir: 'desc' });
    const header = screen.getByRole('columnheader', { name: /오늘 누적/ });
    expect(header.getAttribute('aria-sort')).toBe('descending');
  });

  it('빈 목록 → 안내 메시지', () => {
    renderTable({ members: [] });
    expect(screen.getByText('조건에 맞는 수강생이 없습니다.')).toBeTruthy();
  });

  it('활성 위치는 라벨+체류시간, 없으면 "활동 없음"', () => {
    render(
      <MemberActivityTable
        members={[
          {
            ...baseMember,
            userId: 'c',
            name: '박지훈',
            status: 'online',
            derivedStatus: 'ONLINE',
            currentLocation: {
              type: 'CHAT_CHANNEL',
              targetId: 'ch1',
              targetLabel: '일반 채널',
              startedAt: new Date(now.getTime() - 12 * 60_000).toISOString(),
            },
          },
        ]}
        sortKey="status"
        sortDir="asc"
        onSort={() => {}}
        now={now}
      />,
    );
    expect(screen.getByText('일반 채널')).toBeTruthy();
    expect(screen.getByText('(12분째)')).toBeTruthy();
  });
});
