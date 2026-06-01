import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { getEmitter } from '@/lib/socket-emitter';
import { isManagementRole, normalizeHomepageUrl, CaptureScheduleSchema, ManualExclusionsSchema } from '@campfire/shared';

interface Body {
  name?: unknown;
  description?: unknown;
  brandingMode?: unknown;
  brandingText?: unknown;
  brandingImage?: unknown;
  homepageUrl?: unknown;
  cameraCaptureEnabled?: unknown;
  cameraCaptureSchedule?: unknown;
  cameraCaptureExcludeHolidays?: unknown;
  cameraCaptureManualHolidays?: unknown;
  recordingSchedule?: unknown;
}

export const PATCH = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  const isAdmin = session.user.role === 'ADMIN';

  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }

  const body: Body = await req.json().catch(() => ({}));
  const update: Record<string, unknown> = {};

  if (typeof body.name === 'string') {
    if (body.name.length < 1 || body.name.length > 50) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '클래스 이름은 1-50자' } }, { status: 400 });
    }
    update['name'] = body.name;
  }
  if (body.description !== undefined) {
    if (body.description !== null && typeof body.description !== 'string') {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'description은 string or null' } }, { status: 400 });
    }
    if (typeof body.description === 'string' && body.description.length > 500) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '설명은 500자 이하' } }, { status: 400 });
    }
    update['description'] = body.description;
  }
  if (body.brandingMode !== undefined) {
    if (!['inherit', 'text', 'image'].includes(String(body.brandingMode))) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'brandingMode 잘못됨' } }, { status: 400 });
    }
    update['brandingMode'] = body.brandingMode;
  }
  if (body.brandingText !== undefined) {
    if (body.brandingText !== null && typeof body.brandingText !== 'string') {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'brandingText 타입' } }, { status: 400 });
    }
    if (typeof body.brandingText === 'string' && (body.brandingText.length < 1 || body.brandingText.length > 40)) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '로고 텍스트는 1-40자' } }, { status: 400 });
    }
    update['brandingText'] = body.brandingText;
  }
  if (body.brandingImage !== undefined) {
    if (body.brandingImage !== null && typeof body.brandingImage !== 'string') {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'brandingImage 타입' } }, { status: 400 });
    }
    update['brandingImage'] = body.brandingImage;
  }
  if (body.homepageUrl !== undefined) {
    const normalized = normalizeHomepageUrl(body.homepageUrl);
    if (!normalized.ok) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '홈페이지 URL은 http(s):// 형식, 500자 이하' } }, { status: 400 });
    }
    update['homepageUrl'] = normalized.value;
  }

  if (body.cameraCaptureEnabled !== undefined) {
    if (typeof body.cameraCaptureEnabled !== 'boolean') {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'cameraCaptureEnabled은 boolean' } }, { status: 400 });
    }
    update['cameraCaptureEnabled'] = body.cameraCaptureEnabled;
  }
  if (body.cameraCaptureSchedule !== undefined) {
    const parsed = CaptureScheduleSchema.safeParse(body.cameraCaptureSchedule);
    if (!parsed.success) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '캡쳐 스케줄 형식 오류' } }, { status: 400 });
    }
    update['cameraCaptureSchedule'] = parsed.data;
  }
  if (body.cameraCaptureExcludeHolidays !== undefined) {
    if (typeof body.cameraCaptureExcludeHolidays !== 'boolean') {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'cameraCaptureExcludeHolidays은 boolean' } }, { status: 400 });
    }
    update['cameraCaptureExcludeHolidays'] = body.cameraCaptureExcludeHolidays;
  }
  if (body.cameraCaptureManualHolidays !== undefined) {
    const parsed = ManualExclusionsSchema.safeParse(body.cameraCaptureManualHolidays);
    if (!parsed.success) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '제외일 형식 오류(날짜 YYYY-MM-DD, 시간 HH:MM)' } }, { status: 400 });
    }
    update['cameraCaptureManualHolidays'] = parsed.data;
  }
  if (body.recordingSchedule !== undefined) {
    const parsed = CaptureScheduleSchema.safeParse(body.recordingSchedule);
    if (!parsed.success) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '녹화 스케줄 형식 오류' } }, { status: 400 });
    }
    update['recordingSchedule'] = parsed.data;
  }

  // exclusive 강제
  if (update['brandingMode'] === 'text') update['brandingImage'] = null;
  if (update['brandingMode'] === 'image') update['brandingText'] = null;
  if (update['brandingMode'] === 'inherit') { update['brandingText'] = null; update['brandingImage'] = null; }

  const updated = await prisma.class.update({ where: { id: classId }, data: update });

  // 실시간 broadcast — 같은 클래스의 등록 사용자에게 settings 갱신 알림
  // class:{classId} room은 join되어 있지 않으므로 enrollments 조회 후 user:{userId}에 발행
  // (chat-handler의 channel:created/deleted broadcast와 동일한 패턴)
  try {
    const enrollments = await prisma.enrollment.findMany({
      where: { classId },
      select: { userId: true },
    });
    if (enrollments.length > 0) {
      const emitter = await getEmitter();
      const payload = {
        classId,
        name: updated.name,
        description: updated.description,
        brandingMode: updated.brandingMode,
        brandingText: updated.brandingText,
        brandingImage: updated.brandingImage,
        homepageUrl: updated.homepageUrl,
        cameraCaptureEnabled: updated.cameraCaptureEnabled,
      };
      for (const e of enrollments) {
        emitter.to(`user:${e.userId}`).emit('class:settingsUpdated', payload);
      }
    }
  } catch (err) {
    console.error('[settings PATCH] socket broadcast failed:', err);
    // broadcast 실패해도 REST 응답은 정상
  }

  return NextResponse.json({
    data: {
      class: {
        id: updated.id,
        name: updated.name,
        description: updated.description,
        isArchived: updated.isArchived,
        brandingMode: updated.brandingMode,
        brandingText: updated.brandingText,
        brandingImage: updated.brandingImage,
        homepageUrl: updated.homepageUrl,
        cameraCaptureEnabled: updated.cameraCaptureEnabled,
        cameraCaptureSchedule: updated.cameraCaptureSchedule,
        cameraCaptureExcludeHolidays: updated.cameraCaptureExcludeHolidays,
        cameraCaptureManualHolidays: updated.cameraCaptureManualHolidays,
        recordingSchedule: updated.recordingSchedule,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
    },
  });
});
