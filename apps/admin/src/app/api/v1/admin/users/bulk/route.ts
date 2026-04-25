import { NextRequest, NextResponse } from 'next/server';
import { hash } from 'bcryptjs';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';

interface BulkUserInput {
  email: string;
  name: string;
  password: string;
  globalRole?: string;
}

interface BulkResult {
  email: string;
  success: boolean;
  userId?: string;
  error?: string;
}

export const POST = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const body = await req.json() as { users: BulkUserInput[] };
  const users = body.users;

  if (!Array.isArray(users) || users.length === 0) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'users array is required and must not be empty' } },
      { status: 400 },
    );
  }

  if (users.length > 500) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'Maximum 500 users per request' } },
      { status: 400 },
    );
  }

  const validRoles = ['ADMIN', 'USER', 'BOT'];
  const results: BulkResult[] = [];

  for (const input of users) {
    try {
      if (!input.email || !input.name || !input.password) {
        results.push({ email: input.email ?? '', success: false, error: 'Missing required fields (email, name, password)' });
        continue;
      }

      const existing = await prisma.user.findUnique({ where: { email: input.email } });
      if (existing) {
        results.push({ email: input.email, success: false, error: 'Email already in use' });
        continue;
      }

      const role = input.globalRole && validRoles.includes(input.globalRole) ? input.globalRole : 'USER';
      const passwordHash = await hash(input.password, 12);

      const user = await prisma.user.create({
        data: {
          email: input.email,
          name: input.name,
          passwordHash,
          globalRole: role as 'ADMIN' | 'USER' | 'BOT',
        },
        select: { id: true },
      });

      results.push({ email: input.email, success: true, userId: user.id });
    } catch {
      results.push({ email: input.email ?? '', success: false, error: 'Unexpected error' });
    }
  }

  const successCount = results.filter((r) => r.success).length;

  await logAudit({
    userId: session.user.id,
    action: 'user.bulk_create',
    details: { total: users.length, success: successCount, failed: users.length - successCount },
  });

  return NextResponse.json({
    data: {
      results,
      summary: { total: users.length, success: successCount, failed: users.length - successCount },
    },
  }, { status: 201 });
});
