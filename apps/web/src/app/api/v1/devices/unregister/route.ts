import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 });
  }
  const body = (await req.json()) as { token?: string };
  if (body.token) {
    await prisma.deviceToken.deleteMany({ where: { token: body.token, userId: session.user.id } });
  }
  return NextResponse.json({ ok: true });
}
