// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { AttachmentDto } from '@campfire/shared';
import { FileAttachment } from '../FileAttachment';

afterEach(cleanup);
afterEach(() => vi.unstubAllGlobals());

const txtAtt: AttachmentDto = { id: 'a1', fileName: 'message.txt', fileSize: 10, mimeType: 'text/plain', url: '/uploads/a.txt' };
const pdfAtt: AttachmentDto = { id: 'a2', fileName: 'doc.pdf', fileSize: 10, mimeType: 'application/pdf', url: '/uploads/a.pdf' };

describe('FileAttachment', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('파일 내용', { status: 200 })));
  });

  it('text/plain 클릭 시 프리뷰 모달을 연다', async () => {
    render(<FileAttachment attachment={txtAtt} />);
    fireEvent.click(screen.getByLabelText('message.txt 미리보기'));
    await waitFor(() => screen.getByText('파일 내용'));
  });

  it('비텍스트 파일은 다운로드 링크로 렌더한다', () => {
    render(<FileAttachment attachment={pdfAtt} />);
    const link = screen.getByLabelText('doc.pdf 다운로드') as HTMLAnchorElement;
    expect(link.getAttribute('download')).toBe('doc.pdf');
  });
});
