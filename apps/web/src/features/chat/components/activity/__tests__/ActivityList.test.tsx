// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ActivityList } from '../ActivityList';
import { normalizeThread, normalizeMention, type ActivityItem } from '../../../lib/activity';

let items: ActivityItem[] = [
  normalizeThread({ rootId: 'r1', channelId: 'c1', channelName: '일반', root: { id: 'r1', userId: 'u', userName: '영희', content: '회의', createdAt: '2026-06-08T00:00:00Z' }, replyCount: 1, lastReplyAt: '2026-06-08T02:00:00Z', participants: [], unread: false }),
  normalizeMention({ id: 'm1', kind: 'group', notificationId: 'n1', isRead: false, channelId: 'c1', channelName: '일반', classId: 'cls-1', channelType: 'TEXT', userId: 'u', userName: '철수', content: '안읽은멘션', threadId: null, createdAt: '2026-06-08T01:00:00Z' }),
];
const reload = vi.fn();
// markRead 모킹: 해당 항목을 read 처리한 새 배열로 교체(실 훅의 setSources를 모사) — L5 스냅샷 검증용.
const markRead = vi.fn((item: ActivityItem) => {
  items = items.map((i) => (i === item ? { ...i, unread: false } : i));
});
vi.mock('../../../hooks/useActivityFeed', () => ({
  useActivityFeed: () => ({ items, isLoading: false, error: false, reload, markRead }),
}));

afterEach(() => {
  // 모듈 레벨 items를 기본값으로 복원(테스트 간 격리)
  items = [
    normalizeThread({ rootId: 'r1', channelId: 'c1', channelName: '일반', root: { id: 'r1', userId: 'u', userName: '영희', content: '회의', createdAt: '2026-06-08T00:00:00Z' }, replyCount: 1, lastReplyAt: '2026-06-08T02:00:00Z', participants: [], unread: false }),
    normalizeMention({ id: 'm1', kind: 'group', notificationId: 'n1', isRead: false, channelId: 'c1', channelName: '일반', classId: 'cls-1', channelType: 'TEXT', userId: 'u', userName: '철수', content: '안읽은멘션', threadId: null, createdAt: '2026-06-08T01:00:00Z' }),
  ];
  markRead.mockClear();
});

afterEach(cleanup);

describe('ActivityList', () => {
  it('탭 4개 렌더', () => {
    render(<ActivityList classId="cls-1" selectedKey={null} onSelect={() => {}} />);
    ['전체', 'DM', '멘션', '스레드'].forEach((t) => expect(screen.getByRole('tab', { name: t })).toBeInTheDocument());
  });
  it('항목 클릭 → markRead + onSelect(item)', () => {
    const onSelect = vi.fn();
    markRead.mockClear();
    render(<ActivityList classId="cls-1" selectedKey={null} onSelect={onSelect} />);
    fireEvent.click(screen.getByText('회의'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(markRead).toHaveBeenCalledTimes(1);
  });
  it('"읽지 않은 항목" 토글 시 unread(thread는 read라 사라지고 unread 멘션만 남음)', () => {
    render(<ActivityList classId="cls-1" selectedKey={null} onSelect={() => {}} />);
    // 토글 전: 둘 다 보임
    expect(screen.getByText('회의')).toBeInTheDocument();
    expect(screen.getByText('안읽은멘션')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: /읽지 않은/ }));
    // 토글 후: read인 thread(회의)는 사라지고 unread 멘션만
    expect(screen.queryByText('회의')).not.toBeInTheDocument();
    expect(screen.getByText('안읽은멘션')).toBeInTheDocument();
  });

  it('L5: unreadOnly ON에서 항목 클릭(읽음 처리)해도 스냅샷으로 행 유지', () => {
    const { rerender } = render(<ActivityList classId="cls-1" selectedKey={null} onSelect={() => {}} />);
    fireEvent.click(screen.getByRole('switch', { name: /읽지 않은/ }));
    // 스냅샷: 토글 ON 시점에 unread였던 '안읽은멘션'이 보임
    expect(screen.getByText('안읽은멘션')).toBeInTheDocument();
    // 클릭 → markRead가 unread=false로(모듈 items 교체) → 강제 리렌더
    fireEvent.click(screen.getByText('안읽은멘션'));
    rerender(<ActivityList classId="cls-1" selectedKey={'mention:m1'} onSelect={() => {}} />);
    // read 처리됐지만 스냅샷 키에 있어 행은 유지(사라지지 않음)
    expect(screen.getByText('안읽은멘션')).toBeInTheDocument();
  });

  it('L5: ON 중 새로 도착한 unread 항목은 표시(스냅샷 ∪ 현재 unread)', () => {
    const { rerender } = render(<ActivityList classId="cls-1" selectedKey={null} onSelect={() => {}} />);
    fireEvent.click(screen.getByRole('switch', { name: /읽지 않은/ }));
    // ON 이후 새 unread 멘션 도착
    items = [
      ...items,
      normalizeMention({ id: 'm2', kind: 'group', notificationId: 'n2', isRead: false, channelId: 'c1', channelName: '일반', classId: 'cls-1', channelType: 'TEXT', userId: 'u', userName: '철수', content: '새멘션', threadId: null, createdAt: '2026-06-08T03:00:00Z' }),
    ];
    rerender(<ActivityList classId="cls-1" selectedKey={null} onSelect={() => {}} />);
    expect(screen.getByText('새멘션')).toBeInTheDocument();
  });

  it('L4: tablist aria-label·tab aria-controls·tabpanel·ArrowRight 이동', () => {
    render(<ActivityList classId="cls-1" selectedKey={null} onSelect={() => {}} />);
    const tablist = screen.getByRole('tablist', { name: '내 활동 탭' });
    expect(tablist).toBeInTheDocument();
    const allTab = screen.getByRole('tab', { name: '전체' });
    expect(allTab).toHaveAttribute('aria-controls', 'activity-tabpanel');
    expect(allTab).toHaveAttribute('id', 'activity-tab-all');
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('id', 'activity-tabpanel');
    expect(panel).toHaveAttribute('aria-labelledby', 'activity-tab-all');
    // ArrowRight → 전체 → DM 선택 이동
    fireEvent.keyDown(tablist, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'DM' })).toHaveAttribute('aria-selected', 'true');
    expect(allTab).toHaveAttribute('aria-selected', 'false');
  });
});
