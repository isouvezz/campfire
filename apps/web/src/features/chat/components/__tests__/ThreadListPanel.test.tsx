// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { ThreadListPanel } from '../ThreadListPanel';
import type { ThreadListItem } from '../../lib/build-thread-list';

vi.mock('../MarkdownContent', () => ({ MarkdownContent: ({ content }: { content: string }) => <div>{content}</div> }));
vi.mock('../RightSidebarShell', () => ({
  RightSidebarShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/ui/Avatar', () => ({
  Avatar: ({ name }: { name: string }) => <span>{name}</span>,
}));
vi.mock('../_lib', () => ({ formatRelativeTime: () => '방금 전' }));

const ITEM1: ThreadListItem = {
  id: 'parent-1',
  content: '첫 번째 원글',
  author: { id: 'u-1', name: '강사님', avatarUrl: null },
  replyCount: 3,
  lastReplyAt: '2026-06-01T10:00:00Z',
  createdAt: '2026-06-01T09:00:00Z',
};

const ITEM2: ThreadListItem = {
  id: 'parent-2',
  content: '두 번째 원글',
  author: { id: 'u-2', name: '수강생', avatarUrl: null },
  replyCount: 1,
  lastReplyAt: '2026-06-01T11:00:00Z',
  createdAt: '2026-06-01T08:00:00Z',
};

describe('ThreadListPanel', () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { threads: [ITEM1, ITEM2] } }),
    }) as unknown as typeof fetch;
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('두 쓰레드 항목이 렌더된다', async () => {
    render(
      <ThreadListPanel
        channelId="ch-1"
        isOpen
        onClose={() => {}}
        unreadParentIds={new Set()}
        onOpenThread={() => {}}
      />
    );
    await waitFor(() => screen.getByText('첫 번째 원글'));
    expect(screen.getByText('첫 번째 원글')).toBeTruthy();
    expect(screen.getByText('두 번째 원글')).toBeTruthy();
    expect(screen.getByText('답글 3')).toBeTruthy();
    expect(screen.getByText('답글 1')).toBeTruthy();
  });

  it('unreadParentIds에 있는 항목만 새 답글 aria-label을 가진다', async () => {
    render(
      <ThreadListPanel
        channelId="ch-1"
        isOpen
        onClose={() => {}}
        unreadParentIds={new Set(['parent-1'])}
        onOpenThread={() => {}}
      />
    );
    await waitFor(() => screen.getByText('첫 번째 원글'));
    // parent-1은 unread → 배지 있음
    expect(screen.getByLabelText('새 답글')).toBeTruthy();
    // parent-2는 읽음 → 배지 없음 (정확히 1개만 존재)
    expect(screen.getAllByLabelText('새 답글')).toHaveLength(1);
  });

  it('행 클릭 시 onOpenThread(id) 호출', async () => {
    const onOpenThread = vi.fn();
    render(
      <ThreadListPanel
        channelId="ch-1"
        isOpen
        onClose={() => {}}
        unreadParentIds={new Set()}
        onOpenThread={onOpenThread}
      />
    );
    await waitFor(() => screen.getByText('첫 번째 원글'));
    fireEvent.click(screen.getByText('첫 번째 원글'));
    expect(onOpenThread).toHaveBeenCalledWith('parent-1');
  });

  it('빈 쓰레드 목록이면 empty state를 렌더한다', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { threads: [] } }),
    }) as unknown as typeof fetch;
    render(
      <ThreadListPanel
        channelId="ch-1"
        isOpen
        onClose={() => {}}
        unreadParentIds={new Set()}
        onOpenThread={() => {}}
      />
    );
    await waitFor(() => screen.getByText('아직 쓰레드가 없습니다'));
    expect(screen.getByText('아직 쓰레드가 없습니다')).toBeTruthy();
  });
});
