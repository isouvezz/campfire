// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MarkdownContent } from './MarkdownContent';

afterEach(cleanup);

describe('MarkdownContent 채널 멘션', () => {
  it('[#name](channel:id) → 클릭 시 onChannelMentionClick(id)', () => {
    const onChannelMentionClick = vi.fn();
    render(<MarkdownContent content="안녕 [#공지사항](channel:ch-123) 보세요" onChannelMentionClick={onChannelMentionClick} />);
    const chip = screen.getByText('#공지사항');
    fireEvent.click(chip);
    expect(onChannelMentionClick).toHaveBeenCalledWith('ch-123');
  });
  it('일반 http 링크는 새 탭 a로 유지', () => {
    render(<MarkdownContent content="[google](https://google.com)" />);
    const a = screen.getByText('google').closest('a');
    expect(a?.getAttribute('href')).toBe('https://google.com');
  });
});
