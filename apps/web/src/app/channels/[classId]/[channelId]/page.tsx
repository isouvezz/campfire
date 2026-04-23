import { AppShell } from '@/components/layout/AppShell';

export default async function ChannelPage({ params }: { params: Promise<{ classId: string; channelId: string }> }) {
  const { classId, channelId } = await params;

  return (
    <AppShell
      routeClassId={classId === '_' ? undefined : classId}
      routeChannelId={channelId === '_' ? undefined : channelId}
    />
  );
}
