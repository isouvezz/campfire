// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ActivityItemRow } from '../ActivityItemRow';
import { normalizeThread, normalizeDm } from '../../../lib/activity';

vi.mock('@/components/ui/Avatar', () => ({
  Avatar: ({ name }: { name: string }) => <span>{name}</span>,
}));
vi.mock('../../_lib', () => ({ formatRelativeTime: () => '방금 전', formatActivityTime: () => '방금 전' }));

afterEach(() => { cleanup(); });

const thread = normalizeThread({ rootId: 'r1', channelId: 'c1', channelName: '일반', root: { id: 'r1', userId: 'u1', userName: '영희', content: '회의록 정리', createdAt: '2026-06-08T00:00:00Z' }, replyCount: 3, lastReplyAt: '2026-06-08T02:00:00Z', participants: [], unread: true });

describe('ActivityItemRow', () => {
  it('스레드 행: 채널명·미리보기·답글수 표시, unread 점 노출', () => {
    render(<ActivityItemRow item={thread} selected={false} onClick={() => {}} />);
    expect(screen.getByText(/일반/)).toBeInTheDocument();
    expect(screen.getByText(/회의록 정리/)).toBeInTheDocument();
    expect(screen.getByText(/답글 3/)).toBeInTheDocument();
    expect(screen.getByTestId('activity-unread-dot')).toBeInTheDocument();
  });
  it('클릭 시 onClick 호출', () => {
    const onClick = vi.fn();
    render(<ActivityItemRow item={thread} selected={false} onClick={onClick} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledOnce();
  });
  it('selected=true면 aria-current', () => {
    render(<ActivityItemRow item={thread} selected onClick={() => {}} />);
    expect(screen.getByRole('button')).toHaveAttribute('aria-current', 'true');
  });
  it('읽은 항목은 unread 점 없음', () => {
    const dm = normalizeDm({ channelId: 'dm1', otherUser: { id: 'u5', name: '민수', avatarUrl: null }, lastMessage: { id: 'mdm1', content: '안녕', createdAt: '2026-06-08T03:00:00Z' }, lastMessageAt: '2026-06-08T03:00:00Z', unread: false });
    render(<ActivityItemRow item={dm} selected={false} onClick={() => {}} />);
    expect(screen.queryByTestId('activity-unread-dot')).not.toBeInTheDocument();
  });
});
