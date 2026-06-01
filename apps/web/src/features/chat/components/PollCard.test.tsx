// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { PollCard } from './PollCard';
import type { PollDto } from '@campfire/shared';

vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
afterEach(cleanup);
const poll: PollDto = {
  id: 'p1', question: '점심?', closedAt: null, createdById: 'creator', totalVotes: 1,
  options: [
    { id: 'o1', text: '김밥', voteCount: 1, voters: [{ id: 'u2', name: '영희' }], voted: false },
    { id: 'o2', text: '라면', voteCount: 0, voters: [], voted: false },
  ],
};

describe('PollCard', () => {
  beforeEach(() => { global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { poll } }) }) as never; });

  it('질문·옵션·총투표수 렌더', () => {
    render(<PollCard poll={poll} currentUserId="u1" />);
    expect(screen.getByText('점심?')).toBeTruthy();
    expect(screen.getByText('김밥')).toBeTruthy();
    expect(screen.getByText(/총 1표/)).toBeTruthy();
  });
  it('옵션 클릭 시 vote API POST', async () => {
    render(<PollCard poll={poll} currentUserId="u1" />);
    fireEvent.click(screen.getByRole('button', { name: /김밥/ }));
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith('/api/v1/polls/p1/vote', expect.objectContaining({ method: 'POST' })));
  });
  it('종료된 투표는 옵션 비활성', () => {
    render(<PollCard poll={{ ...poll, closedAt: '2026-06-01T00:00:00Z' }} currentUserId="u1" />);
    expect(screen.getByRole('button', { name: /김밥/ })).toBeDisabled();
  });
  it('작성자에게 종료 버튼', () => {
    render(<PollCard poll={poll} currentUserId="creator" />);
    expect(screen.getByRole('button', { name: '투표 종료' })).toBeTruthy();
  });
});
