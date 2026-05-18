// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { SidebarShell } from '../SidebarShell';

afterEach(() => cleanup());

describe('SidebarShell', () => {
  it('top/children/bottom 3 영역 모두 렌더', () => {
    render(
      <SidebarShell top={<div>TOP</div>} bottom={<div>BOTTOM</div>}>
        <div>MIDDLE</div>
      </SidebarShell>
    );
    expect(screen.getByText('TOP')).toBeTruthy();
    expect(screen.getByText('MIDDLE')).toBeTruthy();
    expect(screen.getByText('BOTTOM')).toBeTruthy();
  });

  it('aria-label 사이드바', () => {
    render(<SidebarShell top={null} bottom={null}><div /></SidebarShell>);
    expect(screen.getByLabelText('사이드바')).toBeTruthy();
  });
});
