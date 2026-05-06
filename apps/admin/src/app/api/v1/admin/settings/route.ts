import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';
import { invalidateSystemSettings } from '@/lib/system-settings';

export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const settings = await prisma.systemSetting.findMany({
    orderBy: { key: 'asc' },
  });

  const data: Record<string, unknown> = {};
  for (const setting of settings) {
    data[setting.key] = setting.value;
  }

  return NextResponse.json({ data });
});

export const PATCH = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const body = await req.json() as Record<string, unknown>;

  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'Body must be a key-value object' } },
      { status: 400 },
    );
  }

  const entries = Object.entries(body);
  if (entries.length === 0) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'No settings to update' } },
      { status: 400 },
    );
  }

  await prisma.$transaction(
    entries.map(([key, value]) =>
      prisma.systemSetting.upsert({
        where: { key },
        create: { key, value: value as Parameters<typeof prisma.systemSetting.create>[0]['data']['value'] },
        update: { value: value as Parameters<typeof prisma.systemSetting.update>[0]['data']['value'] },
      }),
    ),
  );

  invalidateSystemSettings();

  await logAudit({
    userId: session.user.id,
    action: 'settings.update',
    details: { keys: entries.map(([k]) => k) },
  });

  // Return updated settings
  const settings = await prisma.systemSetting.findMany({ orderBy: { key: 'asc' } });
  const data: Record<string, unknown> = {};
  for (const setting of settings) {
    data[setting.key] = setting.value;
  }

  return NextResponse.json({ data });
});
