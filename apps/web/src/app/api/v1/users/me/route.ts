import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

/**
 * 아바타 URL 검증 — 호스트 화이트리스트 없이 위험 스킴만 차단.
 * 핵심 위험은 `javascript:`/`data:`/`file:` 스킴 (저장 후 <img src>/링크로 렌더 시 XSS).
 * http/https 외부 이미지 + 로컬 상대경로는 허용. (avatarUrl 은 서버에서 fetch 하지
 * 않고 클라이언트 <img> 로만 렌더하므로 SSRF 위험은 없음.)
 */
function isAllowedAvatarUrl(value: string): boolean {
  if (value === '') return true;
  if (value.startsWith('/')) return true; // 로컬 상대경로
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, email: true, globalRole: true, avatarUrl: true, status: true, statusMessage: true, statusEmoji: true, statusExpiresAt: true },
  });

  if (!user) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'User not found' } }, { status: 404 });
  }

  // 상태 만료 체크
  if (user.statusExpiresAt && new Date() > user.statusExpiresAt) {
    await prisma.user.update({
      where: { id: session.user.id },
      data: { statusMessage: null, statusEmoji: null, statusExpiresAt: null },
    });
    user.statusMessage = null;
    user.statusEmoji = null;
    user.statusExpiresAt = null;
  }

  return NextResponse.json({
    data: {
      ...user,
      statusExpiresAt: user.statusExpiresAt?.toISOString() ?? null,
    },
  });
});

export const PATCH = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const body = (await req.json()) as {
    name?: string;
    avatarUrl?: string | null;
    status?: string;
    statusMessage?: string | null;
    statusEmoji?: string | null;
    statusExpiresAt?: string | null;
  };

  const updateData: {
    name?: string;
    avatarUrl?: string | null;
    status?: 'ONLINE' | 'IDLE' | 'DND' | 'INVISIBLE';
    statusMessage?: string | null;
    statusEmoji?: string | null;
    statusExpiresAt?: Date | null;
  } = {};

  if (body.avatarUrl !== undefined) {
    if (body.avatarUrl !== null && typeof body.avatarUrl === 'string') {
      const valid = isAllowedAvatarUrl(body.avatarUrl);
      if (!valid) {
        return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'avatarUrl must be a local /uploads path or configured OCI bucket URL' } }, { status: 400 });
      }
    }
    updateData.avatarUrl = body.avatarUrl;
  }

  if (body.name !== undefined) {
    const trimmed = body.name.trim();
    if (trimmed.length === 0 || trimmed.length > 30) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Name must be 1-30 characters' } }, { status: 400 });
    }
    updateData.name = trimmed;
  }

  if (body.status !== undefined) {
    if (!['ONLINE', 'IDLE', 'DND', 'INVISIBLE'].includes(body.status)) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid status' } }, { status: 400 });
    }
    updateData.status = body.status as 'ONLINE' | 'IDLE' | 'DND' | 'INVISIBLE';
  }

  if (body.statusMessage !== undefined) {
    if (body.statusMessage === null) {
      updateData.statusMessage = null;
      updateData.statusEmoji = null;
      updateData.statusExpiresAt = null;
    } else if (body.statusMessage.length > 50) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Status message max 50 chars' } }, { status: 400 });
    } else {
      updateData.statusMessage = body.statusMessage;
    }
  }

  if (body.statusEmoji !== undefined) {
    if (body.statusEmoji !== null && body.statusEmoji.length > 10) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Status emoji max 10 chars' } }, { status: 400 });
    }
    updateData.statusEmoji = body.statusEmoji;
  }

  if (body.statusExpiresAt !== undefined) {
    if (body.statusExpiresAt) {
      const d = new Date(body.statusExpiresAt);
      if (isNaN(d.getTime())) {
        return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '잘못된 날짜' } }, { status: 400 });
      }
      updateData.statusExpiresAt = d;
    } else {
      updateData.statusExpiresAt = null;
    }
  }

  if (Object.keys(updateData).length === 0) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Nothing to update' } }, { status: 400 });
  }

  const updated = await prisma.user.update({
    where: { id: session.user.id },
    data: updateData,
    select: { id: true, name: true, email: true, globalRole: true, avatarUrl: true, status: true, statusMessage: true, statusEmoji: true, statusExpiresAt: true },
  });

  return NextResponse.json({
    data: {
      ...updated,
      statusExpiresAt: updated.statusExpiresAt?.toISOString() ?? null,
    },
  });
});
