// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { DndContext } from '@dnd-kit/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { ChannelCategorySection } from './ChannelCategorySection';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient();
  return createElement(
    QueryClientProvider,
    { client: qc },
    createElement(DndContext, null, children),
  );
}

describe('ChannelCategorySection', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders channels in "기본" section without header', () => {
    render(
      <ChannelCategorySection
        classId="cls-1"
        category={null}
        channels={[{ id: 'ch-1' }, { id: 'ch-2' }]}
        collapsed={false}
        canEdit={false}
        onToggle={() => {}}
        renderChannel={(ch) => <div key={ch.id} data-testid={`ch-${ch.id}`}>{ch.id}</div>}
      />,
      { wrapper },
    );
    expect(screen.getByTestId('ch-ch-1')).toBeTruthy();
    expect(screen.getByTestId('ch-ch-2')).toBeTruthy();
  });

  it('renders header + channels when category present and not collapsed', () => {
    render(
      <ChannelCategorySection
        classId="cls-1"
        category={{ id: 'cat-1', name: 'Week 1' }}
        channels={[{ id: 'ch-1' }]}
        collapsed={false}
        canEdit={false}
        onToggle={() => {}}
        renderChannel={(ch) => <div key={ch.id} data-testid={`ch-${ch.id}`}>{ch.id}</div>}
      />,
      { wrapper },
    );
    expect(screen.getByText('Week 1')).toBeTruthy();
    expect(screen.getByTestId('ch-ch-1')).toBeTruthy();
  });

  it('renders empty droppable placeholder when category has no channels', () => {
    render(
      <ChannelCategorySection
        classId="cls-1"
        category={{ id: 'cat-empty', name: 'Empty' }}
        channels={[]}
        collapsed={false}
        canEdit={true}
        onToggle={() => {}}
        renderChannel={(ch) => <div key={ch.id}>{ch.id}</div>}
      />,
      { wrapper },
    );
    expect(screen.getByTestId('empty-category-cat-empty')).toBeTruthy();
  });

  it('hides channels when collapsed', () => {
    render(
      <ChannelCategorySection
        classId="cls-1"
        category={{ id: 'cat-1', name: 'Week 1' }}
        channels={[{ id: 'ch-1' }]}
        collapsed={true}
        canEdit={false}
        onToggle={() => {}}
        renderChannel={(ch) => <div key={ch.id} data-testid={`ch-${ch.id}`}>{ch.id}</div>}
      />,
      { wrapper },
    );
    expect(screen.getByText('Week 1')).toBeTruthy();
    expect(screen.queryByTestId('ch-ch-1')).toBeNull();
  });
});
