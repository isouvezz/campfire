// 라운지 기능은 당장 사용 안 함 — 진입점 제거 + URL 직접 접근 시 채팅으로 308 redirect.
// LoungeRoom/LoungePanel 컴포넌트 자체는 추후 복귀 대비해 보존.
import { permanentRedirect } from 'next/navigation';

export default async function Page({ params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  permanentRedirect(`/c/${classId}/chat`);
}
