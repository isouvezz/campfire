import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { withErrorHandler } from '@/lib/api-error';
import { isAllowedAttachmentUrl } from '@/lib/attachment-url';

// 2000자 메시지 변환물 수용 + 여유. 임의 대용량 프록시 방지.
const MAX_PREVIEW_BYTES = 1024 * 1024; // 1MB
const FETCH_TIMEOUT_MS = 5000;

export const GET = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const url = new URL(req.url).searchParams.get('url');
  // 경로 우회(/uploads/../) 차단 — 정상 첨부 URL엔 '..'가 없음
  if (!url || url.includes('..') || !isAllowedAttachmentUrl(url)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '허용되지 않은 URL입니다' } }, { status: 400 });
  }

  // 로컬(/uploads/...)은 요청 origin 기준 절대 URL로 해소, OCI는 절대 URL 그대로.
  const target = url.startsWith('/uploads/') ? new URL(url, req.url).toString() : url;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let upstream: Response;
  try {
    upstream = await fetch(target, { signal: controller.signal });
  } catch {
    return NextResponse.json({ error: { code: 'BAD_GATEWAY', message: '파일을 불러올 수 없습니다' } }, { status: 502 });
  } finally {
    clearTimeout(timer);
  }

  if (!upstream.ok) {
    return NextResponse.json({ error: { code: 'BAD_GATEWAY', message: '파일을 불러올 수 없습니다' } }, { status: 502 });
  }

  // 텍스트 첨부만 미리보기 — 바이너리가 깨진 텍스트로 표시되는 것 방지
  const contentType = upstream.headers.get('content-type') ?? '';
  if (!contentType.startsWith('text/')) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '텍스트 파일만 미리보기할 수 있습니다' } }, { status: 400 });
  }

  const buf = await upstream.arrayBuffer();
  if (buf.byteLength > MAX_PREVIEW_BYTES) {
    return NextResponse.json({ error: { code: 'PAYLOAD_TOO_LARGE', message: '미리보기 크기를 초과했습니다' } }, { status: 413 });
  }

  const text = new TextDecoder('utf-8').decode(buf);
  return new NextResponse(text, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
});
