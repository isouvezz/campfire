import { redirect } from 'next/navigation';

export default async function ClassRootPage({ params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  redirect(`/c/${classId}/chat`);
}
