// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react';
import { ThreadPanel } from './ThreadPanel';
import type { MessageDto } from '@campfire/shared';

const mockToast = vi.fn();
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: mockToast }) }));
vi.mock('./ChatInput', () => ({ ChatInput: () => <div data-testid="chat-input">composer</div> }));
vi.mock('./MarkdownContent', () => ({ MarkdownContent: ({ content }: { content: string }) => <div>{content}</div> }));
vi.mock('./FileAttachment', () => ({ FileAttachment: ({ attachment }: { attachment: { fileName: string } }) => <div>att:{attachment.fileName}</div> }));
vi.mock('./ReactionBar', () => ({ ReactionBar: () => <div data-testid="reaction-bar" /> }));
vi.mock('./EmojiPicker', () => ({ EmojiPickerButton: () => <button>emoji</button> }));
vi.mock('@/components/ui/Avatar', () => ({ Avatar: ({ name }: { name: string }) => <div>avatar:{name}</div> }));
vi.mock('@/components/ui/UserProfilePopup', () => ({ ClickableUser: ({ children }: { children: React.ReactNode }) => <span>{children}</span> }));
vi.mock('./RightSidebarShell', () => ({ RightSidebarShell: ({ children, footer }: { children: React.ReactNode; footer: React.ReactNode }) => <div>{children}{footer}</div> }));

const parent: MessageDto = {
  id: 'parent-1', channelId: 'ch-1', userId: 'u-1', userName: '부모', content: '부모 메시지',
  createdAt: '2026-05-23T00:00:00Z', updatedAt: '2026-05-23T00:00:00Z',
};

const makeReply = (id: string, content: string): MessageDto => ({
  id, channelId: 'ch-1', threadId: 'parent-1', userId: 'r-1', userName: '강사', userRole: 'INSTRUCTOR',
  content, createdAt: '2026-05-23T01:00:00Z', updatedAt: '2026-05-23T01:00:00Z',
  attachments: [], reactions: [],
});

describe('ThreadPanel', () => {
  beforeEach(() => {
    mockToast.mockClear();
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [{
          id: 'reply-1', channelId: 'ch-1', threadId: 'parent-1', userId: 'r-1', userName: '강사', userRole: 'INSTRUCTOR',
          content: '답글내용', createdAt: '2026-05-23T01:00:00Z', updatedAt: '2026-05-23T01:00:00Z',
          attachments: [{ id: 'a-1', fileName: 'pic.png', fileSize: 1, mimeType: 'image/png', url: 'http://x/pic.png' }],
          reactions: [],
        }],
        meta: { pagination: { nextCursor: null, hasMore: false } },
      }),
    }) as unknown as typeof fetch;
  });
  afterEach(() => { vi.restoreAllMocks(); cleanup(); });

  it('ChatInput 컴포저를 렌더한다', async () => {
    render(<ThreadPanel parentMessage={parent} currentUserId="u-9" onClose={() => {}} />);
    expect(screen.getByTestId('chat-input')).toBeTruthy();
  });

  it('답글의 첨부·리액션바를 렌더한다', async () => {
    render(<ThreadPanel parentMessage={parent} currentUserId="u-9" onClose={() => {}} />);
    await waitFor(() => screen.getByText('답글내용'));
    expect(screen.getByText('att:pic.png')).toBeTruthy();
    expect(screen.getAllByTestId('reaction-bar').length).toBeGreaterThan(0);
  });

  it('hasMore=false이면 더 보기 버튼이 없다', async () => {
    render(<ThreadPanel parentMessage={parent} currentUserId="u-9" onClose={() => {}} />);
    await waitFor(() => screen.getByText('답글내용'));
    expect(screen.queryByText('이전 답글 더 보기')).toBeNull();
  });

  it('hasMore=true이면 더 보기 버튼이 표시되고 클릭 시 이전 답글을 prepend한다', async () => {
    const olderReply = makeReply('reply-old', '이전 답글');
    const newerReply = makeReply('reply-new', '최신 답글');

    // 첫 fetch: hasMore=true, cursor=c1
    // 두 번째 fetch(load-more): cursor=c1으로 이전 답글 반환
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: [newerReply], meta: { pagination: { nextCursor: 'c1', hasMore: true } } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: [olderReply], meta: { pagination: { nextCursor: null, hasMore: false } } }),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<ThreadPanel parentMessage={parent} currentUserId="u-9" onClose={() => {}} />);
    await waitFor(() => screen.getByText('최신 답글'));

    const btn = screen.getByText('이전 답글 더 보기');
    expect(btn).toBeTruthy();

    fireEvent.click(btn);
    await waitFor(() => screen.getByText('이전 답글'));

    // 더 보기 버튼은 사라져야 함 (hasMore=false)
    expect(screen.queryByText('이전 답글 더 보기')).toBeNull();

    // load-more 요청에 cursor 파라미터가 포함되어야 함
    const secondCall = fetchMock.mock.calls[1] as string[];
    expect(secondCall[0]).toContain('cursor=c1');
  });

  it('수정 실패 시 에러 토스트를 표시한다', async () => {
    // 첫 fetch(thread load): 본인 답글 반환
    // 두 번째 fetch(PATCH): 실패
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [{
            id: 'reply-own', channelId: 'ch-1', threadId: 'parent-1',
            userId: 'u-9', userName: '나', content: '내 답글',
            createdAt: '2026-05-23T01:00:00Z', updatedAt: '2026-05-23T01:00:00Z',
            attachments: [], reactions: [],
          }],
          meta: { pagination: { nextCursor: null, hasMore: false } },
        }),
      })
      .mockResolvedValueOnce({ ok: false });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<ThreadPanel parentMessage={parent} currentUserId="u-9" onClose={() => {}} />);
    await waitFor(() => screen.getByText('내 답글'));

    // handleEdit 직접 호출: PATCH fetch가 ok:false이면 toast('답글을 수정할 수 없습니다', 'error') 호출
    const editBtn = screen.getByLabelText('수정');
    fireEvent.click(editBtn);

    const textarea = screen.getByRole('textbox');
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false });

    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('답글을 수정할 수 없습니다', 'error'));
  });

  it('삭제 실패 시 에러 토스트를 표시한다', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [{
            id: 'reply-own', channelId: 'ch-1', threadId: 'parent-1',
            userId: 'u-9', userName: '나', content: '내 답글',
            createdAt: '2026-05-23T01:00:00Z', updatedAt: '2026-05-23T01:00:00Z',
            attachments: [], reactions: [],
          }],
          meta: { pagination: { nextCursor: null, hasMore: false } },
        }),
      })
      .mockResolvedValueOnce({ ok: false });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<ThreadPanel parentMessage={parent} currentUserId="u-9" onClose={() => {}} />);
    await waitFor(() => screen.getByText('내 답글'));

    const deleteBtn = screen.getByLabelText('삭제');
    fireEvent.click(deleteBtn);

    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('답글을 삭제할 수 없습니다', 'error'));
    // 삭제가 optimistic하지 않으므로 답글은 여전히 표시되어야 함
    expect(screen.getByText('내 답글')).toBeTruthy();
  });
});
