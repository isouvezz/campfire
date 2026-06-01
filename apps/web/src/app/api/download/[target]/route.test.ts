import { afterEach, describe, it, expect, vi } from 'vitest';
import { GET } from './route';

const MAC_FEED = `version: 0.1.0
files:
  - url: Campfire-0.1.0-arm64.dmg
    sha512: aaa
    size: 1
  - url: Campfire-0.1.0-arm64-mac.zip
    sha512: bbb
  - url: Campfire-0.1.0.dmg
    sha512: ccc
  - url: Campfire-0.1.0-mac.zip
    sha512: ddd
path: Campfire-0.1.0-arm64.dmg
`;

const WIN_FEED = `version: 0.1.0
files:
  - url: Campfire Setup 0.1.0.exe
    sha512: eee
    size: 2
path: Campfire Setup 0.1.0.exe
`;

function mockFeeds() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const body = url.includes('latest-mac.yml') ? MAC_FEED : WIN_FEED;
      return new Response(body, { status: 200 });
    }),
  );
}

const call = (target: string) => GET(new Request('http://x'), { params: Promise.resolve({ target }) });

afterEach(() => vi.unstubAllGlobals());

describe('GET /api/download/[target]', () => {
  it('mac-arm64 → arm64 dmg로 302', async () => {
    mockFeeds();
    const res = await call('mac-arm64');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toMatch(/\/Campfire-0\.1\.0-arm64\.dmg$/);
  });

  it('mac-intel → arm64 아닌 dmg로 302', async () => {
    mockFeeds();
    const res = await call('mac-intel');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toMatch(/\/Campfire-0\.1\.0\.dmg$/);
  });

  it('windows → exe로 302(공백은 %20 인코딩)', async () => {
    mockFeeds();
    const res = await call('windows');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toMatch(/\/Campfire%20Setup%200\.1\.0\.exe$/);
  });

  it('알 수 없는 target → 404', async () => {
    mockFeeds();
    expect((await call('linux')).status).toBe(404);
  });

  it('피드 fetch 실패 → 502', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 404 })));
    expect((await call('windows')).status).toBe(502);
  });
});
