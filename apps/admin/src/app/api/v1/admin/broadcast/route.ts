import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';

export const POST = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const body = await req.json() as { content: string; channelIds: string[] };
  const { content, channelIds } = body;

  if (!content || typeof content !== 'string' || content.trim().length === 0) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'content is required' } },
      { status: 400 },
    );
  }

  if (!Array.isArray(channelIds) || channelIds.length === 0) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'channelIds array is required and must not be empty' } },
      { status: 400 },
    );
  }

  if (content.length > 2000) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'content must be 2000 characters or less' } },
      { status: 400 },
    );
  }

  // Verify all channels exist
  const channels = await prisma.channel.findMany({
    where: { id: { in: channelIds } },
    select: { id: true },
  });
  const existingIds = new Set(channels.map((c) => c.id));
  const missingIds = channelIds.filter((id) => !existingIds.has(id));

  if (missingIds.length > 0) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: `Channels not found: ${missingIds.join(', ')}` } },
      { status: 400 },
    );
  }

  // Create messages in all channels
  const messages = await prisma.$transaction(
    channelIds.map((channelId) =>
      prisma.message.create({
        data: {
          channelId,
          userId: session.user.id,
          content: content.trim(),
        },
        select: { id: true, channelId: true, createdAt: true },
      }),
    ),
  );

  await logAudit({
    userId: session.user.id,
    action: 'broadcast.send',
    details: { channelIds, messageCount: messages.length, contentPreview: content.slice(0, 100) },
  });

  return NextResponse.json({
    data: { messages, channelCount: messages.length },
  }, { status: 201 });
});
