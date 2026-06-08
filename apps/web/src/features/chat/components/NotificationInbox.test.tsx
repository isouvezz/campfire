// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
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
  channelType: 'TEXT',
  userId: 'u-1',
  userName: '테스터',
  content: '멘션 내용',
  createdAt: new Date().toISOString(),
  ...overrides,
});

describe('NotificationInbox — 멘션 클릭 시 onNavigate target', () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [makeMention({ threadId: 'thread-parent-1' })] }),
    }) as unknown as typeof fetch;
  });
  afterEach(() => { vi.restoreAllMocks(); cleanup(); });

  const renderInbox = (onNavigate: ReturnType<typeof vi.fn>) =>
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

  it('threadId가 있으면 parentMessageId·classId·isDirectMessage를 함께 전달한다', async () => {
    const onNavigate = vi.fn();
    renderInbox(onNavigate);

    // 멘션 목록이 로드될 때까지 대기
    const btn = await screen.findByRole('button', { name: /테스터/i });
    fireEvent.click(btn);

    expect(onNavigate).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenCalledWith({
      channelId: 'ch-1', messageId: 'msg-1', parentMessageId: 'thread-parent-1',
      classId: 'cls-1', isDirectMessage: false,
    });
  });

  it('threadId가 없으면 parentMessageId가 undefined다', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [makeMention()] }), // threadId 없음
    }) as unknown as typeof fetch;

    const onNavigate = vi.fn();
    renderInbox(onNavigate);

    const btn = await screen.findByRole('button', { name: /테스터/i });
    fireEvent.click(btn);

    expect(onNavigate).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenCalledWith({
      channelId: 'ch-1', messageId: 'msg-1', parentMessageId: undefined,
      classId: 'cls-1', isDirectMessage: false,
    });
  });

  it('다른 클래스 채널 멘션이면 그 채널의 classId를 권위로 전달한다(cross-class)', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [makeMention({ classId: 'cls-OTHER' })] }),
    }) as unknown as typeof fetch;

    const onNavigate = vi.fn();
    renderInbox(onNavigate);

    const btn = await screen.findByRole('button', { name: /테스터/i });
    fireEvent.click(btn);

    expect(onNavigate).toHaveBeenCalledWith(
      expect.objectContaining({ channelId: 'ch-1', classId: 'cls-OTHER', isDirectMessage: false }),
    );
  });

  it('DM 채널 멘션이면 isDirectMessage=true를 전달한다', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [makeMention({ channelType: 'DM' })] }),
    }) as unknown as typeof fetch;

    const onNavigate = vi.fn();
    renderInbox(onNavigate);

    const btn = await screen.findByRole('button', { name: /테스터/i });
    fireEvent.click(btn);

    expect(onNavigate).toHaveBeenCalledWith(
      expect.objectContaining({ channelId: 'ch-1', isDirectMessage: true }),
    );
  });
});

describe('NotificationInbox — 현재 클래스 스코프', () => {
  afterEach(() => { vi.restoreAllMocks(); cleanup(); });

  const renderWith = (currentClassId?: string | null) =>
    render(
      <NotificationInbox
        isOpen
        onClose={vi.fn()}
        onNavigate={vi.fn()}
        threadNotifications={[]}
        onMarkRead={async () => {}}
        onMarkAllRead={async () => {}}
        currentClassId={currentClassId}
      />,
    );

  it('currentClassId와 다른 클래스 멘션은 숨긴다', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [
        makeMention({ id: 'm-here', userName: '같은반', classId: 'cls-1' }),
        makeMention({ id: 'm-other', userName: '다른반', classId: 'cls-2' }),
      ] }),
    }) as unknown as typeof fetch;

    renderWith('cls-1');

    expect(await screen.findByText('같은반')).toBeTruthy();
    expect(screen.queryByText('다른반')).toBeNull();
  });

  it('currentClassId가 없으면 모든 클래스 멘션을 표시한다(폴백)', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [
        makeMention({ id: 'm-a', userName: '에이', classId: 'cls-1' }),
        makeMention({ id: 'm-b', userName: '비이', classId: 'cls-2' }),
      ] }),
    }) as unknown as typeof fetch;

    renderWith(null);

    expect(await screen.findByText('에이')).toBeTruthy();
    expect(screen.queryByText('비이')).toBeTruthy();
  });
});
