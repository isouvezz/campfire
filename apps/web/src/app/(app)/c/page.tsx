import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { entryRedirectPath } from './_lib';

/**
 * 앱 진입점 — 첫 클래스의 첫 채널로 리다이렉트.
 * (인증 가드는 (app)/layout.tsx가 처리하므로 여기 도달 시 세션 존재가 보장되나 방어적으로 확인.)
 * 과거엔 루트 `/`가 이 역할을 했으나, `/`는 공개 랜딩이 되어 진입 로직이 이 `/c`로 이전됨.
 */
export default async function AppEntry() {
  const session = await auth();
  if (!session?.user) redirect('/login');

  const enrollment = await prisma.enrollment.findFirst({
    where: { userId: session.user.id },
    orderBy: { class: { createdAt: 'asc' } },
    select: { classId: true },
  });

  if (!enrollment) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-code-bg text-muted-foreground">
        등록된 클래스가 없습니다. 관리자에게 문의하세요.
      </div>
    );
  }

  // 음성(VOICE)·DM이 아닌 텍스트성 채널 중 position 최소 채널로 이동 (음성 채널 착지 방지).
  const firstChannel = await prisma.channel.findFirst({
    where: { classId: enrollment.classId, type: { in: ['TEXT', 'ANNOUNCEMENT'] } },
    orderBy: { position: 'asc' },
    select: { id: true },
  });

  redirect(entryRedirectPath(enrollment.classId, firstChannel?.id));
}
