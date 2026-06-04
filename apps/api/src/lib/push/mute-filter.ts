/** 채널 알림 NONE(끄기) 수신자를 푸시 대상에서 제외. 순서 보존. */
export function excludeMutedRecipients(recipientIds: string[], mutedUserIds: Set<string>): string[] {
  if (mutedUserIds.size === 0) return recipientIds;
  return recipientIds.filter((id) => !mutedUserIds.has(id));
}
