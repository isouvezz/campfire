import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 });
  }
  const body = (await req.json()) as { token?: string; platform?: 'IOS' | 'ANDROID' };
  if (!body.token || (body.platform !== 'IOS' && body.platform !== 'ANDROID')) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR' } }, { status: 400 });
  }
  // 토큰은 전역 고유 — 같은 토큰이 다른 유저에 붙어 있으면 현재 유저로 재귀속(기기 재로그인).
  await prisma.deviceToken.upsert({
    where: { token: body.token },
    update: { userId: session.user.id, platform: body.platform, lastSeenAt: new Date() },
    create: { userId: session.user.id, token: body.token, platform: body.platform },
  });
  return NextResponse.json({ ok: true });
}
