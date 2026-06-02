// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { TextPreviewModal } from '../TextPreviewModal';

afterEach(cleanup);

describe('TextPreviewModal', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('전체 내용입니다', { status: 200 })));
  });

  it('프록시에서 내용을 불러와 표시한다', async () => {
    render(<TextPreviewModal fileName="message.txt" url="/uploads/a.txt" onClose={() => {}} />);
    await waitFor(() => screen.getByText('전체 내용입니다'));
    expect(screen.getByText('전체 내용입니다')).toBeTruthy();
  });

  it('다운로드 링크가 원본 url을 가리킨다', () => {
    render(<TextPreviewModal fileName="message.txt" url="/uploads/a.txt" onClose={() => {}} />);
    const link = screen.getByLabelText('다운로드') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/uploads/a.txt');
    expect(link.getAttribute('download')).toBe('message.txt');
  });

  it('로드 실패 시 에러 안내를 보여준다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 500 })));
    render(<TextPreviewModal fileName="message.txt" url="/uploads/a.txt" onClose={() => {}} />);
    await waitFor(() => screen.getByText(/불러오지 못했습니다/));
    expect(screen.getByText(/불러오지 못했습니다/)).toBeTruthy();
  });
});
