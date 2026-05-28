import { isMentionForUser, type MentionSignal } from '@/features/chat/hooks/_lib';

/** 인앱 멘션 토스트에 표시할 데이터. */
export interface MentionToastData {
  id: string;
  /** 보낸이 표시 이름. */
  sender: string;
  /** 보낸이 아바타 URL(없으면 색상 아바타). */
  avatarUrl: string | null;
  /** 보낸이 userId — 아바타 색상 일관성용. */
  senderId: string;
  /** 메시지 미리보기(축약). */
  preview: string;
  /** 채널 라벨 — "#일반" 또는 "DM". */
  channelLabel: string;
  /** DM 여부 — 제목 문구 분기. */
  isDm: boolean;
  /** 클릭 시 이동할 경로. */
  url: string;
  /** 퇴장 애니메이션 중 — true면 fade-out 후 곧 제거. */
  exiting?: boolean;
}

interface ShouldNotifyParams {
  payload: MentionSignal & { channelId: string };
  currentUserId: string | null;
  /** 현재 보고 있는 채널 — 같으면 알림하지 않음. */
  activeChannelId: string | null;
  /** 방해금지(DnD) 상태. */
  isDnd: boolean;
}

/**
 * 수신 메시지로 멘션 알림(인앱 토스트 또는 OS)을 띄울지 판정 — 인앱/OS 공통 게이트.
 *
 * - DnD면 알림하지 않음.
 * - 지금 보고 있는 채널이면 알림하지 않음(슬랙식 — 이미 보고 있음).
 * - 그 외엔 권위 신호(isMentionForUser: DM·@all·그룹/@user 멘션)로 판정. 이름 문자열 매칭 금지.
 *
 * 인앱 vs OS 분기는 호출 측이 탭 가시성으로 결정한다.
 */
export function shouldNotifyMention({ payload, currentUserId, activeChannelId, isDnd }: ShouldNotifyParams): boolean {
  if (isDnd) return false;
  if (payload.channelId === activeChannelId) return false;
  return isMentionForUser(payload, currentUserId);
}
