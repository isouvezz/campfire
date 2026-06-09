// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { ActivityHub } from '../ActivityHub';
import { normalizeThread, normalizeMention } from '../../../lib/activity';

const item = normalizeThread({ rootId: 'r1', channelId: 'c1', channelName: 'a', root: { id: 'r1', userId: 'u', userName: 'x', content: 'k', createdAt: '2026-06-08T00:00:00Z' }, replyCount: 1, lastReplyAt: '2026-06-08T01:00:00Z', participants: [], unread: false });
const item2 = normalizeThread({ rootId: 'r2', channelId: 'c2', channelName: 'b', root: { id: 'r2', userId: 'u', userName: 'x', content: 'm', createdAt: '2026-06-08T02:00:00Z' }, replyCount: 0, lastReplyAt: '2026-06-08T02:00:00Z', participants: [], unread: false });
const mentionWithThread = normalizeMention({ id: 'mref', kind: 'user', channelId: 'ch1', channelName: 'general', classId: 'cls-1', channelType: 'TEXT', userId: 'u2', userName: 'Alice', content: 'hey', threadId: 'tparent', createdAt: '2026-06-08T03:00:00Z' });
const plainMention = normalizeMention({ id: 'mplain', kind: 'user', channelId: 'ch2', channelName: 'random', classId: 'cls-1', channelType: 'TEXT', userId: 'u3', userName: 'Bob', content: 'yo', threadId: null, createdAt: '2026-06-08T04:00:00Z' });

vi.mock('../ActivityList', () => ({
  ActivityList: (p: { onSelect: (i: unknown) => void; onTabChange?: (t: string) => void }) => (
    <>
      <button onClick={() => p.onSelect(item)}>select</button>
      <button onClick={() => p.onSelect(item2)}>select2</button>
      <button onClick={() => p.onSelect(mentionWithThread)}>select-mention-thread</button>
      <button onClick={() => p.onSelect(plainMention)}>select-plain-mention</button>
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

// 백버튼 스택은 실제 구현(pushBackHandler/dispatchBack)을 쓰되, jsdom에서 false인 isNativeMobile만 true로.
vi.mock('@/lib/mobile-bridge', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/mobile-bridge')>();
  return { ...actual, isNativeMobile: () => true };
});
import { dispatchBack } from '@/lib/mobile-bridge';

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
    fireEvent.click(closeButtons[0]!);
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

  // L3: 타이틀 클릭이 행-선택과 같은 대상을 가리켜야 한다. 스레드답글 멘션 타이틀은 부모(threadId)로 스크롤하고
  // parentMessageId(=threadId)를 함께 넘겨 답글(refMessageId)을 하이라이트한다.
  it('스레드답글 멘션 타이틀 클릭 → onJumpToChannel(channelId, refMessageId, threadId)', () => {
    const onJump = vi.fn();
    render(<ActivityHub classId="cls-1" currentUserId="u-1" onClose={() => {}} onJumpToChannel={onJump} />);
    fireEvent.click(screen.getByText('select-mention-thread'));
    fireEvent.click(screen.getByRole('button', { name: 'general' }));
    expect(onJump).toHaveBeenCalledWith('ch1', 'mref', 'tparent');
  });

  it('일반 멘션 타이틀 클릭 → onJumpToChannel(channelId, refMessageId) (parentMessageId 없음)', () => {
    const onJump = vi.fn();
    render(<ActivityHub classId="cls-1" currentUserId="u-1" onClose={() => {}} onJumpToChannel={onJump} />);
    fireEvent.click(screen.getByText('select-plain-mention'));
    fireEvent.click(screen.getByRole('button', { name: 'random' }));
    expect(onJump).toHaveBeenCalledWith('ch2', 'mplain');
  });

  it('하드웨어 백: pane3 열림 → pane3만 닫고 소비(허브·상세 유지)', () => {
    const onClose = vi.fn();
    render(<ActivityHub classId="cls-1" currentUserId="u-1" onClose={onClose} onJumpToChannel={() => {}} />);
    fireEvent.click(screen.getByText('select'));
    fireEvent.click(screen.getByText('open-thread'));
    expect(screen.getByTestId('pane3')).toBeInTheDocument();
    let consumed = false;
    act(() => { consumed = dispatchBack(); });
    expect(consumed).toBe(true);
    expect(screen.queryByTestId('pane3')).not.toBeInTheDocument();
    expect(screen.getByTestId('detail')).toHaveTextContent('r1'); // 상세는 유지
    expect(onClose).not.toHaveBeenCalled();
  });

  it('하드웨어 백: 상세만 열림 → 목록으로 복귀하고 소비(허브 유지)', () => {
    const onClose = vi.fn();
    render(<ActivityHub classId="cls-1" currentUserId="u-1" onClose={onClose} onJumpToChannel={() => {}} />);
    fireEvent.click(screen.getByText('select'));
    let consumed = false;
    act(() => { consumed = dispatchBack(); });
    expect(consumed).toBe(true);
    // mobileDetail=false로 돌아가도 detail은 항상 렌더(데스크톱 공유)되며 selected는 유지됨.
    expect(onClose).not.toHaveBeenCalled();
  });

  it('하드웨어 백: 목록(아무것도 안 열림) → 미소비(false) → 허브 닫기는 상위가 처리', () => {
    const onClose = vi.fn();
    render(<ActivityHub classId="cls-1" currentUserId="u-1" onClose={onClose} onJumpToChannel={() => {}} />);
    let consumed = true;
    act(() => { consumed = dispatchBack(); });
    expect(consumed).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });
});
