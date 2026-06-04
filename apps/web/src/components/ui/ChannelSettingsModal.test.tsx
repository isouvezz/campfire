// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { ChannelSettingsModal } from './ChannelSettingsModal';

afterEach(cleanup);

const base = {
  isOpen: true,
  channelId: 'ch-1',
  channelName: '공지',
  channelDescription: '주제',
  channelType: 'TEXT',
  isPrivate: false,
  onClose: vi.fn(),
  onUpdate: vi.fn(),
  onDelete: vi.fn(),
};

describe('ChannelSettingsModal 권한 분기', () => {
  it('canEdit=false면 채널 삭제 버튼 미노출 + 제목 "채널 정보"', () => {
    render(<ChannelSettingsModal {...base} canEdit={false} onToggleFavorite={vi.fn()} onHide={vi.fn()} />);
    expect(screen.queryByText('채널 삭제')).not.toBeInTheDocument();
    expect(screen.getByText('채널 정보')).toBeInTheDocument();
  });

  it('canEdit=true(기본)면 채널 삭제 버튼 노출', () => {
    render(<ChannelSettingsModal {...base} />);
    expect(screen.getByText('채널 삭제')).toBeInTheDocument();
  });

  it('onHide 제공 시 숨기기 버튼, isHidden이면 숨김 해제', () => {
    const { rerender } = render(<ChannelSettingsModal {...base} canEdit={false} onHide={vi.fn()} onUnhide={vi.fn()} />);
    expect(screen.getByText('숨기기')).toBeInTheDocument();
    rerender(<ChannelSettingsModal {...base} canEdit={false} isHidden onHide={vi.fn()} onUnhide={vi.fn()} />);
    expect(screen.getByText('숨김 해제')).toBeInTheDocument();
  });

  it('VOICE 채널은 즐겨찾기/숨기기 버튼 미노출 (미지원)', () => {
    render(<ChannelSettingsModal {...base} channelType="VOICE" onToggleFavorite={vi.fn()} onHide={vi.fn()} />);
    expect(screen.queryByText('즐겨찾기')).not.toBeInTheDocument();
    expect(screen.queryByText('숨기기')).not.toBeInTheDocument();
  });
});
