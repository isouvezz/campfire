import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { COOKIE_NAME } from '@/lib/last-active-class';

export default async function DmGlobalRedirect({
  params,
}: {
  params: Promise<{ channelId: string }>;
}) {
  const { channelId } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect('/login');

  const cookieStore = await cookies();
  const lastActive = cookieStore.get(COOKIE_NAME)?.value;
  let targetClassId: string | undefined = lastActive;

  if (!targetClassId) {
    const enrollment = await prisma.enrollment.findFirst({
      where: { userId: session.user.id },
      orderBy: { class: { createdAt: 'asc' } },
      select: { classId: true },
    });
    targetClassId = enrollment?.classId;
  }

  if (!targetClassId) redirect('/c');
  // 일반 redirect — 308 아닌 이유: 쿠키 값에 따라 결과가 바뀔 수 있어 캐시되면 안 됨
  redirect(`/c/${targetClassId}/dm/${channelId}`);
}
