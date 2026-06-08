// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ActivityHub } from '../ActivityHub';
import { normalizeThread, normalizeMention } from '../../../lib/activity';

const item = normalizeThread({ rootId: 'r1', channelId: 'c1', channelName: 'a', root: { id: 'r1', userId: 'u', userName: 'x', content: 'k', createdAt: '2026-06-08T00:00:00Z' }, replyCount: 1, lastReplyAt: '2026-06-08T01:00:00Z', participants: [], unread: false });
const item2 = normalizeThread({ rootId: 'r2', channelId: 'c2', channelName: 'b', root: { id: 'r2', userId: 'u', userName: 'x', content: 'm', createdAt: '2026-06-08T02:00:00Z' }, replyCount: 0, lastReplyAt: '2026-06-08T02:00:00Z', participants: [], unread: false });
const mentionWithThread = normalizeMention({ id: 'mref', kind: 'user', channelId: 'ch1', channelName: 'general', classId: 'cls-1', channelType: 'TEXT', userId: 'u2', userName: 'Alice', content: 'hey', threadId: 'tparent', createdAt: '2026-06-08T03:00:00Z' });

vi.mock('../ActivityList', () => ({
  ActivityList: (p: { onSelect: (i: unknown) => void; onTabChange?: (t: string) => void }) => (
    <>
      <button onClick={() => p.onSelect(item)}>select</button>
      <button onClick={() => p.onSelect(item2)}>select2</button>
      <button onClick={() => p.onSelect(mentionWithThread)}>select-mention-thread</button>
      <button onClick={() => p.onTabChange?.('dm')}>change-tab</button>
    </>
  ),
}));
vi.mock('../ActivityDetail', () => ({
  ActivityDetail: (p: { item: { rootId?: string } | null; onOpenThread?: (id: string) => void }) => (
    <div data-testid="detail">
      {p.item?.rootId ?? 'empty'}
      <button onClick={() => p.onOpenThread?.('p1')}>open-thread</button>
    </div>
  ),
}));
vi.mock('../../ThreadPanel', () => ({
  ThreadPanel: (p: { parentMessageId?: string }) => (
    <div data-testid="pane3">{p.parentMessageId}</div>
  ),
}));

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
  it('닫기 버튼 → onClose (pane1 모바일 X / pane2 X 둘 다 허브 닫기)', () => {
    const onClose = vi.fn();
    render(<ActivityHub classId="cls-1" currentUserId="u-1" onClose={onClose} onJumpToChannel={() => {}} />);
    const closeButtons = screen.getAllByLabelText('내 활동 닫기');
    expect(closeButtons.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(closeButtons[0]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('onOpenThread 트리거 → ThreadPanel pane3 렌더', () => {
    render(<ActivityHub classId="cls-1" currentUserId="u-1" onClose={() => {}} onJumpToChannel={() => {}} />);
    fireEvent.click(screen.getByText('select'));
    fireEvent.click(screen.getByText('open-thread'));
    expect(screen.getByTestId('pane3')).toHaveTextContent('p1');
  });
  it('새 항목 선택(thread) → pane3 해제', () => {
    render(<ActivityHub classId="cls-1" currentUserId="u-1" onClose={() => {}} onJumpToChannel={() => {}} />);
    fireEvent.click(screen.getByText('select'));
    fireEvent.click(screen.getByText('open-thread'));
    expect(screen.getByTestId('pane3')).toBeInTheDocument();
    fireEvent.click(screen.getByText('select2'));
    expect(screen.queryByTestId('pane3')).not.toBeInTheDocument();
  });
  it('탭 전환 → 상세·pane3 초기화', () => {
    render(<ActivityHub classId="cls-1" currentUserId="u-1" onClose={() => {}} onJumpToChannel={() => {}} />);
    fireEvent.click(screen.getByText('select'));
    fireEvent.click(screen.getByText('open-thread'));
    expect(screen.getByTestId('pane3')).toBeInTheDocument();
    fireEvent.click(screen.getByText('change-tab'));
    expect(screen.queryByTestId('pane3')).not.toBeInTheDocument();
    expect(screen.getByTestId('detail')).toHaveTextContent('empty');
  });
  it('threadId 있는 mention 선택 → pane3 자동 오픈', () => {
    render(<ActivityHub classId="cls-1" currentUserId="u-1" onClose={() => {}} onJumpToChannel={() => {}} />);
    fireEvent.click(screen.getByText('select-mention-thread'));
    expect(screen.getByTestId('pane3')).toHaveTextContent('tparent');
  });
});
