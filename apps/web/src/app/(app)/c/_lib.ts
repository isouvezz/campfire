/** 앱 진입(`/c`) 시 이동할 경로 — 첫 채널이 있으면 그 채널, 없으면 클래스 채팅 루트. */
export function entryRedirectPath(classId: string, channelId?: string | null): string {
  return channelId ? `/c/${classId}/chat/${channelId}` : `/c/${classId}/chat`;
}
