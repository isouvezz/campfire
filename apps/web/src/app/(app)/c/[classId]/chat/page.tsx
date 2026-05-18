import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export default async function ChatIndexPage({ params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect('/login');

  const firstChannel = await prisma.channel.findFirst({
    where: { classId, type: { not: 'DM' } },
    orderBy: { position: 'asc' },
    select: { id: true },
  });

  if (firstChannel) {
    redirect(`/c/${classId}/chat/${firstChannel.id}`);
  } else {
    redirect(`/c/${classId}/chat/_`);
  }
}
