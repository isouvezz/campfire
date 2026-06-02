import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth } = vi.hoisted(() => ({ mockAuth: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));

import { GET } from '../route';

function req(url: string) {
  return new Request(
    `http://localhost/api/v1/attachments/preview?url=${encodeURIComponent(url)}`,
  );
}

describe('GET /api/v1/attachments/preview', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1' } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('긴 메시지 본문', { status: 200 })));
  });

  it('미인증은 401', async () => {
    mockAuth.mockResolvedValue(null);
    const res = await GET(req('/uploads/abc.txt'));
    expect(res.status).toBe(401);
  });

  it('허용 안 된 URL은 400', async () => {
    const res = await GET(req('https://evil.example.com/x.txt'));
    expect(res.status).toBe(400);
  });

  it('허용 URL은 text/plain으로 내용 반환', async () => {
    const res = await GET(req('/uploads/abc.txt'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    expect(await res.text()).toBe('긴 메시지 본문');
  });

  it('상위 경로 우회(..)는 400', async () => {
    const res = await GET(req('/uploads/../api/v1/users/me'));
    expect(res.status).toBe(400);
  });

  it('upstream 실패는 502', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 500 })));
    const res = await GET(req('/uploads/abc.txt'));
    expect(res.status).toBe(502);
  });

  it('비텍스트 content-type은 400', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('binary', { status: 200, headers: { 'content-type': 'image/png' } })));
    const res = await GET(req('/uploads/img.png'));
    expect(res.status).toBe(400);
  });

  it('1MB 초과는 413', async () => {
    const big = 'a'.repeat(1024 * 1024 + 1);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(big, { status: 200 })));
    const res = await GET(req('/uploads/big.txt'));
    expect(res.status).toBe(413);
  });
});
