import { permanentRedirect } from 'next/navigation';

export default async function LegacyChannelRedirect({
  params,
}: {
  params: Promise<{ classId: string; channelId: string }>;
}) {
  const { classId, channelId } = await params;
  permanentRedirect(`/c/${classId}/chat/${channelId}`);
}
