// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ActivityHub } from '../ActivityHub';
import { normalizeThread } from '../../../lib/activity';

const item = normalizeThread({ rootId: 'r1', channelId: 'c1', channelName: 'a', root: { id: 'r1', userId: 'u', userName: 'x', content: 'k', createdAt: '2026-06-08T00:00:00Z' }, replyCount: 1, lastReplyAt: '2026-06-08T01:00:00Z', participants: [], unread: false });
vi.mock('../ActivityList', () => ({ ActivityList: (p: { onSelect: (i: unknown) => void }) => <button onClick={() => p.onSelect(item)}>select</button> }));
vi.mock('../ActivityDetail', () => ({ ActivityDetail: (p: { item: { rootId?: string } | null }) => <div data-testid="detail">{p.item?.rootId ?? 'empty'}</div> }));

afterEach(cleanup);

describe('ActivityHub', () => {
  it('초기엔 detail 비어있음', () => {
    render(<ActivityHub classId="cls-1" currentUserId="u-1" onClose={() => {}} onJumpToChannel={() => {}} />);
    expect(screen.getByTestId('detail')).toHaveTextContent('empty');
  });
  it('항목 선택 → detail에 전달', () => {
    render(<ActivityHub classId="cls-1" currentUserId="u-1" onClose={() => {}} onJumpToChannel={() => {}} />);
    fireEvent.click(screen.getByText('select'));
    expect(screen.getByTestId('detail')).toHaveTextContent('r1');
  });
  it('닫기 버튼 → onClose', () => {
    const onClose = vi.fn();
    render(<ActivityHub classId="cls-1" currentUserId="u-1" onClose={onClose} onJumpToChannel={() => {}} />);
    fireEvent.click(screen.getByLabelText('닫기'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
