/** 멘션 기반 푸시 수신자에 채널 ALL-구독자를 합집합(중복 제거). */
export function mergeAllSubscribers(mentionRecipientIds: string[], allSubscriberIds: string[]): string[] {
  return Array.from(new Set([...mentionRecipientIds, ...allSubscriberIds]));
}
