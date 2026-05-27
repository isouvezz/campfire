import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export default async function ChatIndexPage({ params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect('/login');

  // 채팅 진입 시 음성(VOICE)·DM이 아닌 텍스트성 채널(TEXT/ANNOUNCEMENT) 중 position 최소 채널로 이동.
  // VOICE를 제외하지 않으면 음성 채널 position이 더 낮을 때 음성 채널로 착지하는 문제가 있었음.
  const firstChannel = await prisma.channel.findFirst({
    where: { classId, type: { in: ['TEXT', 'ANNOUNCEMENT'] } },
    orderBy: { position: 'asc' },
    select: { id: true },
  });

  if (firstChannel) {
    redirect(`/c/${classId}/chat/${firstChannel.id}`);
  } else {
    redirect(`/c/${classId}/chat/_`);
  }
}
