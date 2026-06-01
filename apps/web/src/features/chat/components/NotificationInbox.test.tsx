// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { NotificationInbox } from './NotificationInbox';

// 필수 의존성 모킹
vi.mock('@/components/ui/Avatar', () => ({ Avatar: ({ name }: { name: string }) => <div>avatar:{name}</div> }));
vi.mock('./RightSidebarShell', () => ({
  RightSidebarShell: ({ children, headerActions }: { children: React.ReactNode; headerActions?: React.ReactNode }) => (
    <div data-testid="sidebar-shell">{headerActions}{children}</div>
  ),
}));
vi.mock('../hooks/useReadMentions', () => ({
  useReadMentions: () => ({ isRead: () => false, markRead: vi.fn() }),
  mentionKey: (m: { id: string }) => m.id,
}));

const makeMention = (overrides: Record<string, unknown> = {}) => ({
  id: 'msg-1',
  kind: 'user' as const,
  channelId: 'ch-1',
  channelName: '일반',
  classId: 'cls-1',
  userId: 'u-1',
  userName: '테스터',
  content: '멘션 내용',
  createdAt: new Date().toISOString(),
  ...overrides,
});

describe('NotificationInbox — 멘션 클릭 시 onNavigate 세 번째 인자', () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [makeMention({ threadId: 'thread-parent-1' })] }),
    }) as unknown as typeof fetch;
  });
  afterEach(() => { vi.restoreAllMocks(); cleanup(); });

  it('threadId가 있으면 세 번째 인자로 parentMessageId를 전달한다', async () => {
    const onNavigate = vi.fn();
    render(
      <NotificationInbox
        isOpen
        onClose={vi.fn()}
        onNavigate={onNavigate}
        threadNotifications={[]}
        onMarkRead={async () => {}}
        onMarkAllRead={async () => {}}
      />,
    );

    // 멘션 목록이 로드될 때까지 대기
    const btn = await screen.findByRole('button', { name: /테스터/i });
    fireEvent.click(btn);

    expect(onNavigate).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenCalledWith('ch-1', 'msg-1', 'thread-parent-1');
  });

  it('threadId가 없으면 세 번째 인자가 undefined다', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [makeMention()] }), // threadId 없음
    }) as unknown as typeof fetch;

    const onNavigate = vi.fn();
    render(
      <NotificationInbox
        isOpen
        onClose={vi.fn()}
        onNavigate={onNavigate}
        threadNotifications={[]}
        onMarkRead={async () => {}}
        onMarkAllRead={async () => {}}
      />,
    );

    const btn = await screen.findByRole('button', { name: /테스터/i });
    fireEvent.click(btn);

    expect(onNavigate).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenCalledWith('ch-1', 'msg-1', undefined);
  });
});
