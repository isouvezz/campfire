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
  /** 현재 보고 있는 채널 — 활성 시청 중일 때만 같으면 알림 억제. */
  activeChannelId: string | null;
  /** 방해금지(DnD) 상태. */
  isDnd: boolean;
  /**
   * 지금 실제로 캠프파이어를 보고 있는가(창 visible + 포커스). 기본 false.
   * 슬랙식: 보고 있는 채널이라도 창을 안 보고 있으면(최소화·다른 앱 포커스) 알림한다.
   */
  isActivelyViewing?: boolean;
  /** 채널 알림 레벨 — NONE이면 멘션이어도 억제, ALL이면 멘션 아니어도 알림. 기본 MENTIONS. */
  level?: 'ALL' | 'MENTIONS' | 'NONE';
}

/**
 * 수신 메시지로 멘션 알림(인앱 토스트 또는 OS)을 띄울지 판정 — 인앱/OS 공통 게이트.
 *
 * - DnD면 알림하지 않음.
 * - level=NONE이면 멘션이어도 알림하지 않음.
 * - 지금 보고 있는 채널 + **실제로 그 창을 보고 있을 때**만 알림 억제(이미 눈으로 보고 있으므로).
 *   최소화·다른 앱 포커스 등 창을 안 보는 상태면 활성 채널이라도 알림(슬랙 동작).
 * - level=ALL이면 멘션 아니어도 알림.
 * - 그 외엔 권위 신호(isMentionForUser: DM·@all·그룹/@user 멘션)로 판정. 이름 문자열 매칭 금지.
 *
 * 인앱 vs OS 분기는 호출 측이 isActivelyViewing으로 결정한다.
 */
export function shouldNotifyMention({
  payload,
  currentUserId,
  activeChannelId,
  isDnd,
  isActivelyViewing = false,
  level = 'MENTIONS',
}: ShouldNotifyParams): boolean {
  if (isDnd) return false;
  if (level === 'NONE') return false;
  if (isActivelyViewing && payload.channelId === activeChannelId) return false;
  if (level === 'ALL') return true;
  return isMentionForUser(payload, currentUserId);
}

/**
 * 알림 클릭 시 이동할 경로 계산 — 메시지의 실제 classId를 권위로 사용한다.
 *
 * 다른 클래스 채널 알림이 와도 payload.classId로 올바른 클래스 경로를 만든다.
 * (과거: 활성 클래스의 채널 목록에 없으면 활성 classId로 추측 + DM으로 잘못 분기 → 엉뚱한 클래스 채널이 열림)
 * classId 우선순위: payload.classId(서버 권위) → 활성 클래스에 로드된 채널의 classId → 현재 활성 클래스.
 * 채널/DM 분기는 ch 존재 여부가 아니라 isDirectMessage로 한다.
 */
export function notificationTarget(opts: {
  channelId: string;
  classId?: string | null;
  isDirectMessage?: boolean;
  knownChannel?: { classId: string; type: string } | null;
  activeClassId?: string | null;
}): { url: string; isDm: boolean } {
  const classId = opts.classId ?? opts.knownChannel?.classId ?? opts.activeClassId ?? null;
  const isDm = opts.isDirectMessage ?? (opts.knownChannel?.type === 'DM');
  const url = isDm
    ? (classId ? `/c/${classId}/dm/${opts.channelId}` : `/dm/${opts.channelId}`)
    : `/c/${classId}/chat/${opts.channelId}`;
  return { url, isDm };
}
