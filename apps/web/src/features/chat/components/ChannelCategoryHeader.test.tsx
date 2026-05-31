// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { ChannelCategoryHeader } from './ChannelCategoryHeader';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return createElement(QueryClientProvider, { client: qc }, children);
}

describe('ChannelCategoryHeader', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    cleanup();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true, status: 200, json: async () => ({ category: { id: 'cat-1' } }),
    }) as unknown as typeof fetch;
  });

  it('renders category name', () => {
    const onToggle = vi.fn();
    render(
      <ChannelCategoryHeader
        classId="cls-1"
        categoryId="cat-1"
        name="Week 1"
        collapsed={false}
        canEdit={false}
        onToggle={onToggle}
      />,
      { wrapper },
    );
    expect(screen.getByText('Week 1')).toBeTruthy();
  });

  it('toggle button has correct aria-label by collapsed state', () => {
    render(
      <ChannelCategoryHeader
        classId="cls-1"
        categoryId="cat-1"
        name="X"
        collapsed={false}
        canEdit={false}
        onToggle={() => {}}
      />,
      { wrapper },
    );
    expect(screen.getByLabelText('접기')).toBeTruthy();
    cleanup();

    render(
      <ChannelCategoryHeader
        classId="cls-1"
        categoryId="cat-1"
        name="X"
        collapsed={true}
        canEdit={false}
        onToggle={() => {}}
      />,
      { wrapper },
    );
    expect(screen.getByLabelText('펼치기')).toBeTruthy();
  });

  it('calls onToggle when arrow clicked', () => {
    const onToggle = vi.fn();
    render(
      <ChannelCategoryHeader
        classId="cls-1"
        categoryId="cat-1"
        name="X"
        collapsed={false}
        canEdit={false}
        onToggle={onToggle}
      />,
      { wrapper },
    );
    fireEvent.click(screen.getByLabelText('접기'));
    expect(onToggle).toHaveBeenCalled();
  });

  it('hides settings button when canEdit=false', () => {
    render(
      <ChannelCategoryHeader
        classId="cls-1"
        categoryId="cat-1"
        name="X"
        collapsed={false}
        canEdit={false}
        onToggle={() => {}}
      />,
      { wrapper },
    );
    expect(screen.queryByLabelText('카테고리 설정')).toBeNull();
  });

  it('renders settings button when canEdit=true', () => {
    render(
      <ChannelCategoryHeader
        classId="cls-1"
        categoryId="cat-1"
        name="X"
        collapsed={false}
        canEdit={true}
        onToggle={() => {}}
      />,
      { wrapper },
    );
    expect(screen.getByLabelText('카테고리 설정')).toBeTruthy();
  });

  it('opens category settings modal when settings button clicked', () => {
    render(
      <ChannelCategoryHeader
        classId="cls-1"
        categoryId="cat-1"
        name="Week 1"
        collapsed={false}
        canEdit={true}
        onToggle={() => {}}
      />,
      { wrapper },
    );
    fireEvent.click(screen.getByLabelText('카테고리 설정'));
    expect(screen.getByRole('dialog', { name: '카테고리 설정' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '카테고리 삭제' })).toBeTruthy();
  });
});
