// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { PinPanel } from './PinPanel';

vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('./MarkdownContent', () => ({ MarkdownContent: ({ content }: { content: string }) => <div>{content}</div> }));
vi.mock('./RightSidebarShell', () => ({
  RightSidebarShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const PIN = { id: 'm-1', userName: '강사', content: '공지입니다', createdAt: '2026-05-23T00:00:00Z', pinnedAt: '2026-05-23T01:00:00Z' };

describe('PinPanel', () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: [PIN] }) }) as unknown as typeof fetch;
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('항목 클릭 시 onJump(messageId) 호출', async () => {
    const onJump = vi.fn();
    render(<PinPanel channelId="ch-1" isOpen onClose={() => {}} canManage={false} onJump={onJump} />);
    await waitFor(() => screen.getByText('공지입니다'));
    fireEvent.click(screen.getByText('공지입니다'));
    expect(onJump).toHaveBeenCalledWith('m-1');
  });

  it('canManage=false면 해제 버튼 미렌더', async () => {
    render(<PinPanel channelId="ch-1" isOpen onClose={() => {}} canManage={false} onJump={() => {}} />);
    await waitFor(() => screen.getByText('공지입니다'));
    expect(screen.queryByLabelText('고정 해제')).toBeNull();
  });

  it('canManage=true면 해제 버튼 렌더', async () => {
    render(<PinPanel channelId="ch-1" isOpen onClose={() => {}} canManage onJump={() => {}} />);
    await waitFor(() => screen.getByText('공지입니다'));
    expect(screen.getByLabelText('고정 해제')).toBeTruthy();
  });
});
