// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { CreatePollModal } from './CreatePollModal';

vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
afterEach(cleanup);

describe('CreatePollModal', () => {
  beforeEach(() => { global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { pollId: 'p1' } }) }) as never; });

  it('질문/옵션 없으면 생성 비활성', () => {
    render(<CreatePollModal open channelId="ch1" onClose={() => {}} />);
    expect(screen.getByRole('button', { name: '투표 만들기' })).toBeDisabled();
  });
  it('질문+옵션2 입력 시 POST 호출', async () => {
    const onClose = vi.fn();
    render(<CreatePollModal open channelId="ch1" onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('질문'), { target: { value: '점심?' } });
    const opts = screen.getAllByLabelText(/옵션 \d/);
    fireEvent.change(opts[0]!, { target: { value: '김밥' } });
    fireEvent.change(opts[1]!, { target: { value: '라면' } });
    fireEvent.click(screen.getByRole('button', { name: '투표 만들기' }));
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith('/api/v1/channels/ch1/polls', expect.objectContaining({ method: 'POST' })));
  });
});
