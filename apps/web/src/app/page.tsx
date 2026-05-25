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
    // 인증은 됐지만 등록된 클래스가 없는 경우 — /login으로 보내면 루프 발생.
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#1e1f22] text-zinc-400">
        등록된 클래스가 없습니다. 관리자에게 문의하세요.
      </div>
    );
  }

  const firstChannel = await prisma.channel.findFirst({
    where: { classId: enrollment.classId, type: { not: 'DM' } },
    orderBy: { position: 'asc' },
    select: { id: true },
  });

  if (firstChannel) {
    redirect(`/c/${enrollment.classId}/chat/${firstChannel.id}`);
  } else {
    redirect(`/c/${enrollment.classId}/chat`);
  }
}
