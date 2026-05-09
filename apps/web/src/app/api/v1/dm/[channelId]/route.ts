import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { validateDmHidePermission } from '../_lib';

/**
 * 본인 DM 채널 hide (A 정책 — 각자 hide).
 * spec: docs/superpowers/specs/2026-05-08-dm-leave-design.md
 */
export const DELETE = withErrorHandler(
  async (_req: NextRequest, { params }: { params: Promise<{ channelId: string }> }) => {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } },
        { status: 401 },
      );
    }

    const { channelId } = await params;
    const userId = session.user.id;

    const channel = await prisma.channel.findUnique({
      where: { id: channelId },
      select: { id: true, type: true, name: true },
    });

    const validation = validateDmHidePermission(channel, userId);
    if (!validation.ok) {
      return NextResponse.json(
        { error: { code: validation.code, message: validation.message } },
        { status: validation.status },
      );
    }

    await prisma.dmHide.upsert({
      where: { userId_channelId: { userId, channelId } },
      create: { userId, channelId },
      update: { hiddenAt: new Date() },
    });

    return NextResponse.json({ data: { success: true } });
  },
);
