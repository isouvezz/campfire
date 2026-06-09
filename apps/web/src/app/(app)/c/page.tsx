import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { LAST_CLASS_COOKIE, LAST_CHANNEL_COOKIE, pickEntryClassId } from '@/lib/last-class';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';
import { entryRedirectPath } from './_lib';

/**
 * 앱 진입점 — 마지막 방문 클래스(쿠키)가 현재 수강 목록에 있으면 그 클래스, 없으면 첫 클래스의 첫 채널로.
 * (인증 가드는 (app)/layout.tsx가 처리하므로 여기 도달 시 세션 존재가 보장되나 방어적으로 확인.)
 * 과거엔 루트 `/`가 이 역할을 했으나, `/`는 공개 랜딩이 되어 진입 로직이 이 `/c`로 이전됨.
 * 마지막 방문 클래스 쿠키는 미들웨어가 `/c/{classId}/*` 진입 시 세팅한다.
 */
export default async function AppEntry() {
  const session = await auth();
  if (!session?.user) redirect('/login');

  // 수강 목록(첫 클래스 폴백 위해 class.createdAt asc로 정렬 유지). role은 마지막 채널 접근 판정용.
  const enrollments = await prisma.enrollment.findMany({
    where: { userId: session.user.id },
    orderBy: { class: { createdAt: 'asc' } },
    select: { classId: true, role: true },
  });

  if (enrollments.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-code-bg text-muted-foreground">
        등록된 클래스가 없습니다. 관리자에게 문의하세요.
      </div>
    );
  }

  const cookieStore = await cookies();
  const cookieClassId = cookieStore.get(LAST_CLASS_COOKIE)?.value;
  // 쿠키 클래스가 수강 목록에 있으면 복귀, 아니면(탈퇴·삭제·최초접속) 첫 클래스. length>0이라 non-null.
  const targetClassId = pickEntryClassId(cookieClassId, enrollments.map((e) => e.classId))!;
  const targetEnrollment = enrollments.find((e) => e.classId === targetClassId) ?? null;

  // 마지막 방문 채널 복귀 — 쿠키 채널이 목표 클래스의 텍스트성·비아카이브 채널이고 접근 가능할 때만.
  // (그새 삭제·아카이브·권한상실·타클래스면 폴백.) 음성/LECTURE/DM 착지 방지.
  const lastChannelId = cookieStore.get(LAST_CHANNEL_COOKIE)?.value;
  let targetChannelId: string | null = null;
  if (lastChannelId) {
    const ch = await prisma.channel.findUnique({
      where: { id: lastChannelId },
      select: { id: true, classId: true, type: true, isArchived: true, isPrivate: true, allowManagerBypass: true },
    });
    if (
      ch &&
      ch.classId === targetClassId &&
      (ch.type === 'TEXT' || ch.type === 'ANNOUNCEMENT') &&
      !ch.isArchived &&
      (await canAccessChannelContent({
        channelId: ch.id,
        userId: session.user.id,
        classId: targetClassId,
        enrollment: targetEnrollment ? { role: targetEnrollment.role } : null,
        userRole: session.user.role,
        channel: { isPrivate: ch.isPrivate, allowManagerBypass: ch.allowManagerBypass, isArchived: ch.isArchived },
      }))
    ) {
      targetChannelId = ch.id;
    }
  }

  // 폴백 — 음성(VOICE)·DM이 아닌 텍스트성 채널 중 position 최소 채널로 이동 (음성 채널 착지 방지).
  if (!targetChannelId) {
    const firstChannel = await prisma.channel.findFirst({
      where: { classId: targetClassId, type: { in: ['TEXT', 'ANNOUNCEMENT'] } },
      orderBy: { position: 'asc' },
      select: { id: true },
    });
    targetChannelId = firstChannel?.id ?? null;
  }

  redirect(entryRedirectPath(targetClassId, targetChannelId));
}
