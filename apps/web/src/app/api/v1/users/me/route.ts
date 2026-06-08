import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isLectureModerator } from '@campfire/shared';
import { logAudit } from '@/lib/audit';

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

export const DELETE = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const userId = session.user.id;

  if (session.user.role === 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '관리자 계정은 직접 탈퇴할 수 없습니다.' } }, { status: 409 });
  }
  const enrollments = await prisma.enrollment.findMany({ where: { userId }, select: { role: true } });
  // 강사·보조강사·매니저(관리 역할)는 클래스 고아화 방지 위해 차단(권한 위임 후 탈퇴).
  if (enrollments.some((e) => isLectureModerator(e.role))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '강사·매니저 권한이 있는 계정은 권한 위임 후 탈퇴할 수 있습니다. 관리자에게 문의하세요.' } }, { status: 409 });
  }

  await prisma.$transaction([
    prisma.deviceToken.deleteMany({ where: { userId } }),
    prisma.externalIdentity.deleteMany({ where: { userId } }),
    // 카메라 캡쳐(얼굴 사진·faceBox 생체데이터)의 DB 레코드 즉시 삭제 — userId↔사진 식별 연결 제거.
    // (OCI 원본 이미지 객체는 스토리지 Lifecycle 정책으로 ≤180일 내 자동 만료, 연결 끊긴 blob.)
    prisma.capture.deleteMany({ where: { userId } }),
    prisma.captureSkip.deleteMany({ where: { userId } }),
    prisma.user.update({
      where: { id: userId },
      data: {
        email: `deleted+${userId}@deleted.invalid`,
        name: '탈퇴한 사용자',
        passwordHash: null,
        apiKey: null,
        avatarUrl: null,
        statusMessage: null,
        statusEmoji: null,
        statusExpiresAt: null,
        status: 'OFFLINE',
        loungeCharacter: 'doux',
        loungeColorHue: 0,
        termsAcceptedAt: null,
        termsVersion: null,
        isActive: false,
        sessionVersion: { increment: 1 },
      },
    }),
  ]);

  await logAudit({ userId, action: 'ACCOUNT_DELETE', target: userId });
  return NextResponse.json({ data: { deleted: true } });
});
