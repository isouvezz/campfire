import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { hash } from 'bcryptjs';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';

type RouteContext = { params: Promise<{ userId: string }> };

export const POST = withErrorHandler(async (_req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { userId } = await ctx.params;

  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'User not found' } },
      { status: 404 },
    );
  }

  const plaintext = randomBytes(9).toString('base64url').slice(0, 12);
  const passwordHash = await hash(plaintext, 12);

  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash },
  });

  await logAudit({
    userId: session.user.id,
    action: 'user.reset_password',
    target: userId,
    details: { email: existing.email },
  });

  return NextResponse.json({ data: { temporaryPassword: plaintext } });
});
