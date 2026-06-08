// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ChatHeaderActionsMenu } from './ChatHeaderActionsMenu';

afterEach(cleanup);

function makeProps(overrides: Record<string, unknown> = {}) {
  return {
    channelId: 'ch1',
    isDm: false,
    showMembers: true,
    active: { pin: false, members: false },
    onSearch: vi.fn(),
    onTogglePin: vi.fn(),
    onToggleMembers: vi.fn(),
    ...overrides,
  };
}

describe('ChatHeaderActionsMenu', () => {
  it('케밥 클릭 전엔 메뉴 항목이 없음', () => {
    render(<ChatHeaderActionsMenu {...makeProps()} />);
    expect(screen.queryByText('고정된 메시지')).toBeNull();
  });

  it('케밥 클릭 시 모든 액션 + 알림 섹션 표시', () => {
    render(<ChatHeaderActionsMenu {...makeProps()} />);
    fireEvent.click(screen.getByLabelText('채널 메뉴'));
    expect(screen.getByText('검색')).toBeTruthy();
    // 내 멘션은 케밥 밖(헤더 standalone 버튼)으로 분리됨 — 케밥엔 없어야 함
    expect(screen.queryByText('내 멘션')).toBeNull();
    expect(screen.getByText('고정된 메시지')).toBeTruthy();
    // 스레드 진입점은 '내 활동' 허브로 통합되어 케밥에서 제거됨
    expect(screen.queryByText('스레드')).toBeNull();
    expect(screen.getByText('멤버 목록')).toBeTruthy();
    expect(screen.getByText('알림')).toBeTruthy();
  });

  it('항목 클릭 시 콜백 호출 + 메뉴 닫힘', () => {
    const onTogglePin = vi.fn();
    render(<ChatHeaderActionsMenu {...makeProps({ onTogglePin })} />);
    fireEvent.click(screen.getByLabelText('채널 메뉴'));
    fireEvent.click(screen.getByText('고정된 메시지'));
    expect(onTogglePin).toHaveBeenCalledOnce();
    expect(screen.queryByText('고정된 메시지')).toBeNull();
  });

  it('DM이면 멤버 목록 항목 숨김', () => {
    render(<ChatHeaderActionsMenu {...makeProps({ isDm: true, showMembers: false })} />);
    fireEvent.click(screen.getByLabelText('채널 메뉴'));
    expect(screen.queryByText('멤버 목록')).toBeNull();
    expect(screen.getByText('고정된 메시지')).toBeTruthy();
  });

  it('onSearch 미제공 시 검색 항목 숨김', () => {
    render(<ChatHeaderActionsMenu {...makeProps({ onSearch: undefined })} />);
    fireEvent.click(screen.getByLabelText('채널 메뉴'));
    expect(screen.queryByText('검색')).toBeNull();
  });
});
