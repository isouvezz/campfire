// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ActivityList } from '../ActivityList';
import { normalizeThread, normalizeMention } from '../../../lib/activity';

const items = [
  normalizeThread({ rootId: 'r1', channelId: 'c1', channelName: '일반', root: { id: 'r1', userId: 'u', userName: '영희', content: '회의', createdAt: '2026-06-08T00:00:00Z' }, replyCount: 1, lastReplyAt: '2026-06-08T02:00:00Z', participants: [], unread: false }),
  normalizeMention({ id: 'm1', kind: 'group', notificationId: 'n1', isRead: false, channelId: 'c1', channelName: '일반', classId: 'cls-1', channelType: 'TEXT', userId: 'u', userName: '철수', content: '안읽은멘션', threadId: null, createdAt: '2026-06-08T01:00:00Z' }),
];
const reload = vi.fn();
const markRead = vi.fn();
vi.mock('../../../hooks/useActivityFeed', () => ({
  useActivityFeed: () => ({ items, isLoading: false, error: false, reload, markRead }),
}));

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
});
