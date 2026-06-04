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

describe('MarkdownContent 사용자 멘션', () => {
  it('[@전체 닉네임](mention:id) → 공백·괄호 포함 전체가 하나로 하이라이트, 클릭 시 전체 이름', () => {
    const onUserMentionClick = vi.fn();
    render(
      <MarkdownContent
        content="안녕 [@오서아3 (이준영테스트중)](mention:u-1) 님"
        onUserMentionClick={onUserMentionClick}
      />,
    );
    // 닉네임 전체가 한 노드로 렌더(첫 공백서 끊기지 않음)
    const chip = screen.getByText('@오서아3 (이준영테스트중)');
    fireEvent.click(chip);
    expect(onUserMentionClick).toHaveBeenCalledWith('오서아3 (이준영테스트중)', expect.anything());
  });
});
