// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { ActivityDetail } from '../ActivityDetail';
import { normalizeThread, normalizeDm, normalizeMention } from '../../../lib/activity';

vi.mock('../../ThreadPanel', () => ({ ThreadPanel: (p: { parentMessageId?: string }) => <div data-testid="thread-panel">{p.parentMessageId}</div> }));
vi.mock('../../ChatPanel', () => ({ ChatPanel: (p: { channelId?: string; targetMessageId?: string | null; channelType?: string; canAccessContent?: boolean; isPrivateChannel?: boolean }) => (
  <div
    data-testid="chat"
    data-channel-type={p.channelType ?? ''}
    data-can-access={String(p.canAccessContent)}
    data-is-private={String(p.isPrivateChannel)}
  >{p.channelId}:{p.targetMessageId ?? ''}</div>
) }));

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
  it('dm → ChatPanel(channelId, no targetMessageId)', () => {
    render(<ActivityDetail item={normalizeDm({ channelId: 'dm1', otherUser: { id: 'u5', name: 'm', avatarUrl: null }, lastMessage: null, lastMessageAt: '2026-06-08T01:00:00Z', unread: false })} {...base} />);
    expect(screen.getByTestId('chat')).toHaveTextContent('dm1:');
  });
  it('mention(thread 없음) → ChatPanel(channelId=c1, targetMessageId=m1)', () => {
    render(<ActivityDetail item={normalizeMention({ id: 'm1', kind: 'user', channelId: 'c1', channelName: 'a', classId: 'cls-1', channelType: 'TEXT', userId: 'u', userName: 'x', content: 'hi', threadId: null, createdAt: '2026-06-08T01:00:00Z' })} {...base} />);
    expect(screen.getByTestId('chat')).toHaveTextContent('c1:m1');
  });

  const mentionItem = normalizeMention({ id: 'm1', kind: 'user', channelId: 'c1', channelName: 'a', classId: 'cls-1', channelType: 'ANNOUNCEMENT', userId: 'u', userName: 'x', content: 'hi', threadId: null, createdAt: '2026-06-08T01:00:00Z' });

  it('mention: resolveChannelMeta 미스 시 아이템 channelType으로 폴백', () => {
    render(<ActivityDetail item={mentionItem} {...base} resolveChannelMeta={() => undefined} />);
    expect(screen.getByTestId('chat')).toHaveAttribute('data-channel-type', 'ANNOUNCEMENT');
  });

  it('mention: meta 있으면 meta.canAccessContent를 그대로 전달', () => {
    render(<ActivityDetail item={mentionItem} {...base} resolveChannelMeta={() => ({ channelType: 'TEXT', isPrivate: true, canAccessContent: false })} />);
    const el = screen.getByTestId('chat');
    expect(el).toHaveAttribute('data-channel-type', 'TEXT');
    expect(el).toHaveAttribute('data-can-access', 'false');
    expect(el).toHaveAttribute('data-is-private', 'true');
  });

  it('mention: meta·channelType 모두 미상이면 보수적 차단(private+canAccess=false)', () => {
    const unknownItem = { ...mentionItem, channelType: '' as unknown as string };
    render(<ActivityDetail item={unknownItem} {...base} resolveChannelMeta={() => undefined} />);
    const el = screen.getByTestId('chat');
    expect(el).toHaveAttribute('data-can-access', 'false');
    expect(el).toHaveAttribute('data-is-private', 'true');
  });
});
