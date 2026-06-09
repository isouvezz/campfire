// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { SearchResultsView } from './SearchResultsView';
import type { SearchResult } from './_lib';

function result(over: Partial<SearchResult>): SearchResult {
  return {
    id: 'm1', channelId: 'c1', channelName: 'general', userId: 'u1', userName: '홍길동',
    userAvatar: null, channelType: 'PUBLIC', classId: 'cls-1',
    content: '오 좋은데요', createdAt: '2026-06-09T00:00:00.000Z', threadId: null,
    ...over,
  };
}

function mockSearch(data: SearchResult[]) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ data, hasMore: false }),
  }));
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
beforeEach(() => { vi.clearAllMocks(); });

describe('SearchResultsView — 스레드 답글 점프(TASK-6220)', () => {
  it('스레드 답글(threadId 있음) 클릭 시 parentMessageId=threadId, messageId=답글 id 전달', async () => {
    mockSearch([result({ id: 'reply-1', threadId: 'parent-99', userName: '답글작성자' })]);
    const onNavigate = vi.fn();
    render(<SearchResultsView query="오 좋은데요" classId="cls-1" onNavigate={onNavigate} onClose={() => {}} />);

    // 작성자명은 하이라이트되지 않으므로(content만 mark 분할) 버튼 탐색에 사용.
    const btn = await screen.findByText('답글작성자');
    fireEvent.click(btn.closest('button')!);

    expect(onNavigate).toHaveBeenCalledWith(
      expect.objectContaining({ channelId: 'c1', messageId: 'reply-1', parentMessageId: 'parent-99' }),
    );
  });

  it('최상위 메시지(threadId null) 클릭 시 parentMessageId=undefined', async () => {
    mockSearch([result({ id: 'top-1', threadId: null, userName: '최상위작성자' })]);
    const onNavigate = vi.fn();
    render(<SearchResultsView query="평범한" classId="cls-1" onNavigate={onNavigate} onClose={() => {}} />);

    const btn = await screen.findByText('최상위작성자');
    fireEvent.click(btn.closest('button')!);

    await waitFor(() => expect(onNavigate).toHaveBeenCalled());
    expect(onNavigate.mock.calls[0]![0]).toMatchObject({ messageId: 'top-1', parentMessageId: undefined });
  });
});
