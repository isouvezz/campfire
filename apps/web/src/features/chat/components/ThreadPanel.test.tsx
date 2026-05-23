// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { ThreadPanel } from './ThreadPanel';
import type { MessageDto } from '@campfire/shared';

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

describe('ThreadPanel', () => {
  beforeEach(() => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{
        id: 'reply-1', channelId: 'ch-1', threadId: 'parent-1', userId: 'r-1', userName: '강사', userRole: 'INSTRUCTOR',
        content: '답글내용', createdAt: '2026-05-23T01:00:00Z', updatedAt: '2026-05-23T01:00:00Z',
        attachments: [{ id: 'a-1', fileName: 'pic.png', fileSize: 1, mimeType: 'image/png', url: 'http://x/pic.png' }],
        reactions: [],
      }] }),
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
});
