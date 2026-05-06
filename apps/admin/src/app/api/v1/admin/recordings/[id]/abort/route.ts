import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { withErrorHandler } from '@/lib/api-error';
import { prisma } from '@/lib/prisma';

/**
 * admin /recordings 페이지의 응급 정지 버튼 — web의 /api/v1/recording DELETE를 프록시 호출.
 *
 * web 라우트가 LiveKit egress stop + DB ABORTED marker + audit을 모두 처리하므로
 * 본 라우트는 단순 forward + admin 인증 한번 더 확인.
 */
type RouteContext = { params: Promise<{ id: string }> };

export const POST = withErrorHandler(async (_req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { id } = await ctx.params;

  const recording = await prisma.recording.findUnique({ where: { id } });
  if (!recording) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Recording not found' } }, { status: 404 });
  }

  // web 컨테이너의 응급 정지 라우트로 forward — admin/web 분리 환경에서도 같은 NextAuth 쿠키 사용.
  // production: docker-compose service name 'web', dev: localhost. WEB_INTERNAL_URL 명시 시 override.
  const webHost = process.env['WEB_INTERNAL_URL']
    ?? (process.env['NODE_ENV'] === 'production' ? 'http://web:3000' : 'http://localhost:3000');
  const cookie = _req.headers.get('cookie') ?? '';
  const res = await fetch(`${webHost}/api/v1/recording`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', cookie },
    body: JSON.stringify({ egressId: recording.egressId }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => null) as { error?: { message?: string } } | null;
    return NextResponse.json(
      { error: { code: 'PROXY_ERROR', message: err?.error?.message ?? 'Failed to abort recording' } },
      { status: res.status },
    );
  }

  return NextResponse.json({ data: { status: 'aborted' } });
});
