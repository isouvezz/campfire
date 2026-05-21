// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { ChannelCategoryCreateButton } from './ChannelCategoryCreateButton';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return createElement(QueryClientProvider, { client: qc }, children);
}

describe('ChannelCategoryCreateButton', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows button initially', () => {
    render(<ChannelCategoryCreateButton classId="cls-1" />, { wrapper });
    expect(screen.getByText(/카테고리 추가/)).toBeTruthy();
  });

  it('opens input when button clicked', () => {
    render(<ChannelCategoryCreateButton classId="cls-1" />, { wrapper });
    fireEvent.click(screen.getByText(/카테고리 추가/));
    expect(screen.getByPlaceholderText('카테고리 이름')).toBeTruthy();
  });

  it('calls create API on Enter', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ category: { id: 'cat-new', name: 'Week 3', position: 0 } }),
    }) as unknown as typeof fetch;

    render(<ChannelCategoryCreateButton classId="cls-1" />, { wrapper });
    fireEvent.click(screen.getByText(/카테고리 추가/));
    const input = screen.getByPlaceholderText('카테고리 이름');
    fireEvent.change(input, { target: { value: 'Week 3' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
    const call = vi.mocked(global.fetch).mock.calls[0]!;
    expect(call[0]).toMatch(/channel-categories/);
    expect(JSON.parse((call[1] as RequestInit).body as string)).toEqual({ name: 'Week 3' });
  });
});
