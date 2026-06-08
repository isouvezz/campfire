// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { ActivityDetail } from '../ActivityDetail';
import { normalizeThread, normalizeDm, normalizeMention } from '../../../lib/activity';

vi.mock('../../ThreadPanel', () => ({ ThreadPanel: (p: { parentMessageId?: string }) => <div data-testid="thread-panel">{p.parentMessageId}</div> }));
vi.mock('../../ChatPanel', () => ({ ChatPanel: (p: { channelId?: string }) => <div data-testid="dm-chat">{p.channelId}</div> }));
vi.mock('../MentionContextView', () => ({ MentionContextView: (p: { messageId: string; channelId: string }) => <div data-testid="mention-ctx">{p.channelId}:{p.messageId}</div> }));

afterEach(cleanup);

const base = { classId: 'cls-1', currentUserId: 'u-1', onJumpToChannel: () => {}, onClose: () => {} };

describe('ActivityDetail routing', () => {
  it('미선택 → 빈 상태', () => {
    render(<ActivityDetail item={null} {...base} />);
    expect(screen.getByTestId('activity-empty')).toBeInTheDocument();
  });
  it('thread → ThreadPanel(rootId)', () => {
    render(<ActivityDetail item={normalizeThread({ rootId: 'r1', channelId: 'c1', channelName: 'a', root: { id: 'r1', userId: 'u', userName: 'x', content: 'k', createdAt: '2026-06-08T00:00:00Z' }, replyCount: 1, lastReplyAt: '2026-06-08T01:00:00Z', participants: [], unread: false })} {...base} />);
    expect(screen.getByTestId('thread-panel')).toHaveTextContent('r1');
  });
  it('dm → ChatPanel(channelId)', () => {
    render(<ActivityDetail item={normalizeDm({ channelId: 'dm1', otherUser: { id: 'u5', name: 'm', avatarUrl: null }, lastMessage: null, lastMessageAt: '2026-06-08T01:00:00Z', unread: false })} {...base} />);
    expect(screen.getByTestId('dm-chat')).toHaveTextContent('dm1');
  });
  it('mention(thread 없음) → MentionContextView(messageId)', () => {
    render(<ActivityDetail item={normalizeMention({ id: 'm1', kind: 'user', channelId: 'c1', channelName: 'a', classId: 'cls-1', channelType: 'TEXT', userId: 'u', userName: 'x', content: 'hi', threadId: null, createdAt: '2026-06-08T01:00:00Z' })} {...base} />);
    expect(screen.getByTestId('mention-ctx')).toHaveTextContent('c1:m1');
  });
});
