// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { MentionToastStack } from '../MentionToastStack';
import type { MentionToastData } from '@/lib/mention-toast';

afterEach(cleanup);

const mention: MentionToastData = {
  id: 't1', sender: '김민수', avatarUrl: null, senderId: 'u1',
  preview: '@나 이거 확인해줘', channelLabel: '#일반', isDm: false,
  url: '/c/cls1/chat/ch1',
};
const dm: MentionToastData = {
  id: 't2', sender: '이서연', avatarUrl: null, senderId: 'u2',
  preview: '안녕하세요', channelLabel: 'DM', isDm: true,
  url: '/dm/ch2',
};

describe('MentionToastStack', () => {
  it('빈 배열 → 미렌더', () => {
    const { container } = render(<MentionToastStack toasts={[]} onSelect={() => {}} onDismiss={() => {}} />);
    expect(container.firstChild).toBeNull();
  });

  it('보낸이·미리보기·채널 렌더', () => {
    render(<MentionToastStack toasts={[mention]} onSelect={() => {}} onDismiss={() => {}} />);
    expect(screen.getByText('김민수')).toBeTruthy();
    expect(screen.getByText('@나 이거 확인해줘')).toBeTruthy();
    expect(screen.getByText('#일반')).toBeTruthy();
  });

  it('DM은 라벨 DM 표시', () => {
    render(<MentionToastStack toasts={[dm]} onSelect={() => {}} onDismiss={() => {}} />);
    expect(screen.getByText('DM')).toBeTruthy();
  });

  it('클릭 시 onSelect(toast) 호출', () => {
    const onSelect = vi.fn();
    render(<MentionToastStack toasts={[mention]} onSelect={onSelect} onDismiss={() => {}} />);
    fireEvent.click(screen.getByText('김민수'));
    expect(onSelect).toHaveBeenCalledWith(mention);
  });

  it('닫기 클릭 시 onDismiss(id) 호출 + onSelect 미호출', () => {
    const onSelect = vi.fn();
    const onDismiss = vi.fn();
    render(<MentionToastStack toasts={[mention]} onSelect={onSelect} onDismiss={onDismiss} />);
    fireEvent.click(screen.getByRole('button', { name: '알림 닫기' }));
    expect(onDismiss).toHaveBeenCalledWith('t1');
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('여러 토스트 스택', () => {
    render(<MentionToastStack toasts={[mention, dm]} onSelect={() => {}} onDismiss={() => {}} />);
    expect(screen.getByText('김민수')).toBeTruthy();
    expect(screen.getByText('이서연')).toBeTruthy();
  });

  it('키컬러 강조 — 멘션은 주황 테두리, DM은 파랑 테두리', () => {
    render(<MentionToastStack toasts={[mention, dm]} onSelect={() => {}} onDismiss={() => {}} />);
    const mRow = screen.getByText('김민수').closest('[role="button"]');
    const dRow = screen.getByText('이서연').closest('[role="button"]');
    expect(mRow?.className).toContain('border-orange-500');
    expect(dRow?.className).toContain('border-blue-500');
  });

  it('일반 토스트는 등장 애니, exiting 토스트는 퇴장 애니 클래스', () => {
    render(<MentionToastStack toasts={[mention, { ...dm, exiting: true }]} onSelect={() => {}} onDismiss={() => {}} />);
    const inRow = screen.getByText('김민수').closest('[role="button"]');
    const outRow = screen.getByText('이서연').closest('[role="button"]');
    expect(inRow?.className).toContain('animate-mention-toast-in');
    expect(inRow?.className).not.toContain('animate-mention-toast-out');
    expect(outRow?.className).toContain('animate-mention-toast-out');
  });
});
