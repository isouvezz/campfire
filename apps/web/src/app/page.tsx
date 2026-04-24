import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export default async function Home() {
  const session = await auth();
  if (!session?.user) redirect('/login');

  // 첫 클래스의 첫 채널로 리다이렉트
  const enrollment = await prisma.enrollment.findFirst({
    where: { userId: session.user.id },
    orderBy: { class: { createdAt: 'asc' } },
    select: { classId: true },
  });

  if (!enrollment) {
    // 등록된 클래스 없음 — 빈 상태 표시용
    redirect('/channels/_/_');
  }

  const firstChannel = await prisma.channel.findFirst({
    where: { classId: enrollment.classId, type: { not: 'DM' } },
    orderBy: { position: 'asc' },
    select: { id: true },
  });

  if (firstChannel) {
    redirect(`/channels/${enrollment.classId}/${firstChannel.id}`);
  } else {
    redirect(`/channels/${enrollment.classId}/_`);
  }
}
