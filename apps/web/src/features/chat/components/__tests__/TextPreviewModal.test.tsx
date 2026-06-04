// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, waitFor, fireEvent } from '@testing-library/react';
import { TextPreviewModal } from '../TextPreviewModal';

afterEach(cleanup);
afterEach(() => vi.unstubAllGlobals());

describe('TextPreviewModal', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('전체 내용입니다', { status: 200 })));
  });

  it('프록시에서 내용을 불러와 표시한다', async () => {
    render(<TextPreviewModal fileName="message.txt" url="/uploads/a.txt" onClose={() => {}} />);
    await waitFor(() => screen.getByText('전체 내용입니다'));
  });

  it('복사 버튼이 본문 전체를 클립보드에 복사한다', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true, writable: true });
    render(<TextPreviewModal fileName="message.txt" url="/uploads/a.txt" onClose={() => {}} />);
    await waitFor(() => screen.getByText('전체 내용입니다'));
    fireEvent.click(screen.getByLabelText('본문 전체 복사'));
    expect(writeText).toHaveBeenCalledWith('전체 내용입니다');
  });

  it('다운로드 버튼이 content로 즉시(blob) 다운로드한다 — 원본 url 새창 아님', async () => {
    const createObjectURL = vi.fn((_b: Blob) => 'blob:mock');
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true, writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true, writable: true });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<TextPreviewModal fileName="message.txt" url="/uploads/a.txt" onClose={() => {}} />);
    await waitFor(() => screen.getByText('전체 내용입니다'));
    fireEvent.click(screen.getByLabelText('다운로드'));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    clickSpy.mockRestore();
  });

  it('로드 전에는 복사·다운로드 버튼이 비활성', () => {
    // fetch가 resolve되기 전(초기 렌더) content=null → 두 버튼 disabled
    render(<TextPreviewModal fileName="message.txt" url="/uploads/a.txt" onClose={() => {}} />);
    expect((screen.getByLabelText('본문 전체 복사') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText('다운로드') as HTMLButtonElement).disabled).toBe(true);
  });

  it('로드 실패 시 에러 안내를 보여준다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 500 })));
    render(<TextPreviewModal fileName="message.txt" url="/uploads/a.txt" onClose={() => {}} />);
    await waitFor(() => screen.getByText(/불러오지 못했습니다/));
  });
});
