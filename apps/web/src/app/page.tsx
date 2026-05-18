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
    redirect('/login');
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
