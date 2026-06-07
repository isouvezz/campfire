import { config } from '../../config/env.js';
import { formatProfanitySlackPayload } from '@campfire/shared';

export interface ProfanityAlertInput {
  userId: string;
  authorName: string;
  channelName: string;
  classId: string;
  channelId: string;
  channelType: string; // 'DM'이면 dm 경로, 그 외 chat
  messageId: string;
  original: string;
  matches: string[];
}

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 5;
const recent = new Map<string, number[]>();

// 프로세스별 best-effort 스로틀(도배 방지). 정확한 전역 제한 아님.
function isThrottled(userId: string, now: number): boolean {
  const times = (recent.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
  if (times.length >= MAX_PER_WINDOW) {
    recent.set(userId, times);
    return true;
  }
  times.push(now);
  recent.set(userId, times);
  return false;
}

/** 비속어 감지 알림을 Slack으로 fire-and-forget 발송. 절대 throw하지 않는다. */
export function notifyProfanity(input: ProfanityAlertInput): void {
  const webhookUrl = config.slackModerationWebhookUrl;
  if (!webhookUrl) return; // 미설정 시 no-op
  if (isThrottled(input.userId, Date.now())) return;

  const segment = input.channelType === 'DM' ? 'dm' : 'chat';
  const link = `${config.appBaseUrl}/c/${input.classId}/${segment}/${input.channelId}?msg=${input.messageId}`;
  const payload = formatProfanitySlackPayload({
    authorName: input.authorName,
    channelName: input.channelName,
    original: input.original,
    matches: input.matches,
    link,
  });

  void fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(3000),
  }).catch(() => {
    // fire-and-forget: 발송 실패는 메시지 흐름에 영향 없음
  });
}
