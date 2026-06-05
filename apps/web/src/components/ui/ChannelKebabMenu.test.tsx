// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ChannelKebabMenu } from './ChannelKebabMenu';

afterEach(cleanup);

function setup(props: Partial<React.ComponentProps<typeof ChannelKebabMenu>> = {}) {
  const onToggleFavorite = vi.fn();
  const onHide = vi.fn();
  const onUnhide = vi.fn();
  const onSetNotifLevel = vi.fn();
  render(
    <ChannelKebabMenu
      isFavorited={false}
      isHidden={false}
      notifLevel="MENTIONS"
      onToggleFavorite={onToggleFavorite}
      onHide={onHide}
      onUnhide={onUnhide}
      onSetNotifLevel={onSetNotifLevel}
      {...props}
    />,
  );
  return { onToggleFavorite, onHide, onUnhide, onSetNotifLevel };
}

describe('ChannelKebabMenu', () => {
  it('케밥 클릭 시 즐겨찾기/숨기기 메뉴 노출', () => {
    setup();
    fireEvent.click(screen.getByLabelText('채널 메뉴'));
    expect(screen.getByText('즐겨찾기 등록')).toBeInTheDocument();
    expect(screen.getByText('숨기기')).toBeInTheDocument();
  });

  it('즐겨찾기 상태면 "즐겨찾기 해제" 라벨', () => {
    setup({ isFavorited: true });
    fireEvent.click(screen.getByLabelText('채널 메뉴'));
    expect(screen.getByText('즐겨찾기 해제')).toBeInTheDocument();
  });

  it('숨김 상태면 "숨김 해제" 노출 + 클릭 시 onUnhide', () => {
    const { onUnhide } = setup({ isHidden: true });
    fireEvent.click(screen.getByLabelText('채널 메뉴'));
    fireEvent.click(screen.getByText('숨김 해제'));
    expect(onUnhide).toHaveBeenCalled();
  });

  it('숨기기 클릭 시 onHide 호출', () => {
    const { onHide } = setup();
    fireEvent.click(screen.getByLabelText('채널 메뉴'));
    fireEvent.click(screen.getByText('숨기기'));
    expect(onHide).toHaveBeenCalled();
  });

  it('알림 레벨 선택지 노출 + "알림 끄기" 클릭 시 onSetNotifLevel(NONE)', () => {
    const { onSetNotifLevel } = setup();
    fireEvent.click(screen.getByLabelText('채널 메뉴'));
    expect(screen.getByText('전체 메시지')).toBeInTheDocument();
    expect(screen.getByText('멘션만')).toBeInTheDocument();
    fireEvent.click(screen.getByText('알림 끄기'));
    expect(onSetNotifLevel).toHaveBeenCalledWith('NONE');
  });
});
