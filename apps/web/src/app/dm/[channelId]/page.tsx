import { AppShell } from '@/components/layout/AppShell';

export default async function DmPage({ params }: { params: Promise<{ channelId: string }> }) {
  const { channelId } = await params;

  return (
    <AppShell
      routeChannelId={channelId}
      routeIsDm={true}
    />
  );
}
