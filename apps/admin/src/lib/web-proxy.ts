import { NextRequest, NextResponse } from 'next/server';

/**
 * web 컨테이너의 endpoint를 cookie forward — admin app이 admin 권한 확인 후 web의
 * 비즈니스 로직(권한 가드 + DB 처리)을 재사용하기 위한 패턴. recordings abort proxy에서 검증.
 */
function webHost(): string {
  const fromEnv = process.env['WEB_INTERNAL_URL'];
  if (fromEnv) return fromEnv;
  return process.env['NODE_ENV'] === 'production' ? 'http://web:3000' : 'http://localhost:3000';
}

export async function proxyToWeb(req: NextRequest, path: string): Promise<NextResponse> {
  const cookie = req.headers.get('cookie') ?? '';
  const method = req.method;
  const url = `${webHost()}${path}`;

  const init: RequestInit = {
    method,
    headers: { 'Content-Type': 'application/json', cookie },
  };
  if (method !== 'GET' && method !== 'DELETE') {
    init.body = await req.text();
  } else if (method === 'DELETE') {
    // DELETE에 body 있을 수 있음 (recording abort 등)
    const text = await req.text().catch(() => '');
    if (text) init.body = text;
  }

  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  return NextResponse.json(body, { status: res.status });
}
