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

describe('MarkdownContent @멘션 이메일 false-positive', () => {
  it('이메일 주소는 멘션 칩이 아닌 평문으로 렌더', () => {
    const onUserMentionClick = vi.fn();
    const { container } = render(
      <MarkdownContent
        content="문의: foo@example.com 으로 연락"
        onUserMentionClick={onUserMentionClick}
      />,
    );
    // 멘션 칩(button)이 없어야 함 — 이메일 토큰은 span 평문
    const mentionButtons = container.querySelectorAll('button[class*="bg-blue"]');
    expect(mentionButtons).toHaveLength(0);
    expect(onUserMentionClick).not.toHaveBeenCalled();
  });

  it('단순 @이름(점 없음)은 여전히 멘션 칩으로 렌더', () => {
    const onUserMentionClick = vi.fn();
    render(
      <MarkdownContent
        content="안녕 @홍길동"
        onUserMentionClick={onUserMentionClick}
      />,
    );
    const chip = screen.getByText('@홍길동');
    fireEvent.click(chip);
    expect(onUserMentionClick).toHaveBeenCalledWith('홍길동', expect.anything());
  });
});
