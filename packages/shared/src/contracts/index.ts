import type { ClassRole } from '../role-presentation';
import type { CaptureScheduleRule, CaptureExclusion } from '../camera-capture-schedule';

export type { ClassRole, ManagementRole, LectureModeratorRole } from '../role-presentation';
export { ROLE_LABELS, ROLE_ORDER, MANAGEMENT_ROLES, LECTURE_MODERATOR_ROLES, RoleSchema, isManagementRole, isLectureModerator, getRoleLabel } from '../role-presentation';

export interface ApiResponse<T> {
  data: T;
  meta?: {
    pagination?: {
      nextCursor: string | null;
      hasMore: boolean;
    };
  };
}

export interface ApiError {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface ChannelDto {
  id: string;
  classId: string;
  name: string;
  description?: string | null;
  type: 'TEXT' | 'ANNOUNCEMENT' | 'DM' | 'VOICE' | 'LECTURE';
  isPrivate?: boolean;
  /** 비활성화(아카이빙) 여부. true면 일반 사용자 사이드바/검색에서 숨겨짐. */
  isArchived?: boolean;
  position?: number;
  categoryId?: string | null;
  createdAt: string;
  isFavorited?: boolean;
  notifLevel?: 'ALL' | 'MENTIONS' | 'NONE';
  /** 본인이 숨긴 채널 여부(개인 뷰). */
  isHidden?: boolean;
  favoritePosition?: number;
  allowManagerBypass: boolean;
  canAccessContent: boolean;
}

export interface ReactionGroup {
  emoji: string;
  count: number;
  users: string[];
  reacted: boolean;
}

export interface AttachmentDto {
  id: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  url: string;
}

export interface MessageDto {
  id: string;
  channelId: string;
  threadId?: string | null;
  userId: string;
  userName: string;
  userAvatarUrl?: string | null;
  userRole?: string | null;
  isBot?: boolean;
  content: string;
  createdAt: string;
  updatedAt: string;
  replyCount?: number;
  attachments?: AttachmentDto[];
  reactions?: ReactionGroup[];
  /** 고정 시각. null이면 미고정. ISO 문자열. */
  pinnedAt?: string | null;
  /** 스레드 마지막 답글 시각(ISO). 답글 없으면 미포함/null. */
  threadLastReplyAt?: string | null;
  /** 스레드 참여자(중복 제거, 최대 3명) — 부모 요약 아바타용. */
  threadParticipants?: { id: string; name: string; avatarUrl?: string | null }[];
  /** 인라인 답장이 참조하는 원본 메시지 요약. 없으면 미포함/null. */
  replyTo?: { id: string; userName: string; preview: string; hasAttachment: boolean; isDeleted: boolean } | null;
  poll?: PollDto;
}

export interface ClassDto {
  id: string;
  name: string;
  description: string | null;
  isArchived: boolean;
  brandingMode: 'inherit' | 'text' | 'image';
  brandingText: string | null;
  brandingImage: string | null;
  homepageUrl: string | null;
  loungeMapPreset: string;
  loungeMapCustom?: string | null;
  cameraCaptureEnabled: boolean;
  cameraCaptureSchedule: CaptureScheduleRule[];
  cameraCaptureExcludeHolidays: boolean;
  cameraCaptureManualHolidays: CaptureExclusion[];
  recordingSchedule: CaptureScheduleRule[];
  createdAt: string;
  updatedAt: string;
}

export interface DailyPopupDto {
  id: string;
  classId: string;
  enabled: boolean;
  contentJson: unknown;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface EnrollmentDto {
  classId: string;
  role: ClassRole;
  className: string;
  description: string | null;
  cameraCaptureEnabled: boolean;
}

export interface ClassBotDto {
  userId: string;
  name: string;
  avatarUrl: string | null;
}

export interface AutoMessageDto {
  id: string;
  classId: string;
  channelId: string;
  channelName: string;
  cron: string;
  content: string;
  enabled: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  createdAt: string;
}

export const AUTO_MESSAGE_MAX_PER_CLASS = 10;
export const AUTO_MESSAGE_MAX_CONTENT_LENGTH = 2000;

// ── Activity tracking ────────────────────────────────────
// Phase 1: 클래스별 멤버 활동 통계.
// spec: 2026-05-12-activity-tracking-phase1-design.md
// Phase 4a (2026-05-17): DwellSession 통합 + derivedStatus/currentLocation.
// spec: 2026-05-17-activity-tracking-phase4-monitoring-design.md

/** Phase 4a: 통합 dwell 추적 타입. */
export type DwellType = 'CHAT_CHANNEL' | 'VOICE_CHANNEL' | 'LOUNGE' | 'DM' | 'VIDEO_LECTURE';

/** Phase 4a: heartbeat sweep으로 보정된 사용자 상태. */
export type DerivedStatus = 'ONLINE' | 'IDLE' | 'DND' | 'INVISIBLE' | 'OFFLINE';

/** Phase 4a: 단일 dwell 세션 DTO. */
export interface DwellSessionDto {
  id: string;
  userId: string;
  classId: string | null;
  type: DwellType;
  targetId: string | null;
  startedAt: string;
  endedAt: string | null;
}

/** Phase 4a: 사용자 현재 위치 (활성 dwell 세션 1개). */
export interface CurrentLocationDto {
  /** null = 활성 dwell 없음 */
  type: DwellType | null;
  targetId: string | null;
  /** "#일반" / "라운지" / "강의실" / "@사용자" 등 표시용 라벨 */
  targetLabel: string | null;
  startedAt: string | null;
}

/** Phase 4a: socket dwell:update broadcast 이벤트 payload. */
export interface DwellUpdateEventDto {
  userId: string;
  classId: string | null;
  type: DwellType;
  targetId: string | null;
  action: 'open' | 'close';
  startedAt: string;
  endedAt: string | null;
}

export interface ActivityMemberDto {
  userId: string;
  name: string;
  avatarUrl: string | null;
  role: 'INSTRUCTOR' | 'ASSISTANT' | 'MANAGER' | 'MENTOR' | 'STUDENT';
  status: 'online' | 'idle' | 'dnd' | 'offline';
  statusMessage: string | null;
  statusEmoji: string | null;
  /** 오늘 첫 ActivitySession.startedAt (KST 기준 오늘 첫 진입). null = 오늘 미진입. */
  firstEnteredAt: string | null;
  /** 오늘 누적 활동 ms. 현재 열린 세션은 (now - startedAt) 포함. */
  activeMs: number;
  /** 가장 최근 ActivitySession.startedAt — "마지막 활동" 표시용. null = 오늘 활동 없음. */
  lastActivityAt: string | null;
  /** Phase 4a: heartbeat sweep 적용 후 실시간 상태. status와 별도로 보정 적용. */
  derivedStatus: DerivedStatus;
  /** Phase 4a: 활성 dwell 세션 기반 현재 위치. */
  currentLocation: CurrentLocationDto;
}

export interface ClassActivityResponseDto {
  data: { members: ActivityMemberDto[] };
}

// ── Channel dwell tracking (Phase 2) ─────────────────────
// spec: 2026-05-12-channel-dwell-tracking-phase2-design.md

export interface ChannelDwellDto {
  channelId: string;
  channelName: string;
  channelType: 'TEXT' | 'ANNOUNCEMENT';
  /** 오늘 (KST) 누적 dwell ms. 현재 열린 세션은 (now - startedAt) 포함. */
  durationMs: number;
  /** 가장 최근 startedAt. null = 오늘 활동 없음 (이 경우 응답에 미포함됨). */
  lastSeenAt: string | null;
}

export interface MemberChannelDwellResponseDto {
  data: { channels: ChannelDwellDto[] };
}

// ── Activity report (Phase 3) ────────────────────────────
// spec: 2026-05-12-activity-report-phase3-design.md

export interface ActivityReportTopChannel {
  channelId: string;
  channelName: string;
  dwellMs: number;
}

export interface ActivityReportMemberDto {
  userId: string;
  name: string;
  avatarUrl: string | null;
  role: 'INSTRUCTOR' | 'ASSISTANT' | 'MANAGER' | 'MENTOR' | 'STUDENT';
  /** 기간 내 누적 활동 시간 (ms). open 세션은 NOW까지로 보간. */
  activityMs: number;
  /** 기간 내 작성 메시지 수 (soft-deleted 제외). */
  messageCount: number;
  /** 기간 내 비디오 세션 시간 (ms). VIDEO_JOIN ↔ VIDEO_LEAVE 페어 SUM. */
  videoMs: number;
  /** 기간 내 dwell 시간 내림차순 top 3 채널. dwellMs는 닫힌 세션만 집계. */
  topChannels: ActivityReportTopChannel[];
  /** 기간 내 출석한 일 수 (DISTINCT date of attendance.joined_at, KST). */
  attendedDays: number;
  /** Phase 4a: 기간 내 LOUNGE dwell 누적 시간 (초). */
  loungeDurationSec: number;
  /** Phase 4a: 기간 내 VOICE_CHANNEL dwell 누적 시간 (초). */
  voiceDurationSec: number;
  /** 기간 내 CHAT_CHANNEL dwell 누적 시간 (초). dwell 직접 집계 — activityMs 역산 아님. */
  chatChannelDurationSec: number;
}

/** 인기 채널 (채널별 전수 dwell 집계, 멤버 무관 전체 합). */
export interface ActivityReportChannelPopularity {
  channelId: string;
  channelName: string;
  /** 기간 내 채널 dwell 누적 (ms). CHAT_CHANNEL + VOICE_CHANNEL, open 세션은 NOW까지 보간. */
  dwellMs: number;
}

export interface ActivityReportResponseDto {
  data: {
    range: {
      start: string;        // YYYY-MM-DD, KST 기준 시작일 (inclusive)
      end: string;          // YYYY-MM-DD, KST 기준 종료일 (exclusive)
      totalDays: number;    // end - start
    };
    members: ActivityReportMemberDto[];
    /** 채널별 전수 인기도 (dwellMs 내림차순, 최대 50). 멤버 topChannels(top3)와 별개. */
    channelPopularity: ActivityReportChannelPopularity[];
  };
}

// ── Activity report member detail (Phase 3.1) ────────────
// spec: 2026-05-12-activity-report-member-detail-design.md

export interface MemberDailyActivity {
  /** KST YYYY-MM-DD */
  date: string;
  activityMs: number;
  messageCount: number;
  videoMs: number;
  attended: boolean;
}

export interface MemberChannelActivity {
  channelId: string;
  channelName: string;
  /** 기간 내 channel dwell 누적 ms (닫힌 세션만). */
  dwellMs: number;
  /** 기간 내 해당 채널에 작성한 메시지 수. */
  messageCount: number;
}

export interface MemberVideoSession {
  /** VIDEO_JOIN created_at (ISO) */
  startedAt: string;
  /** join → leave 차이 (ms) */
  durationMs: number;
}

export interface MemberActivityDetailDto {
  range: { start: string; end: string; totalDays: number };
  daily: MemberDailyActivity[];
  channels: MemberChannelActivity[];
  videoSessions: MemberVideoSession[];
}

export interface MemberActivityDetailResponseDto {
  data: MemberActivityDetailDto;
}

// ── Activity dashboard (Phase 4b) ────────────────────────
// spec: 2026-05-17-activity-tracking-phase4-monitoring-design.md
// plan: 2026-05-18-activity-tracking-phase4b-visualization-plan-v2.md

export interface HeatmapBucketDto {
  /** 0=Sun ~ 6=Sat (KST) */
  dayOfWeek: number;
  /** 0-23 (KST) */
  hour: number;
  durationSec: number;
}

export interface TimeSeriesPointDto {
  /** YYYY-MM-DD (KST) */
  date: string;
  durationSec: number;
  uniqueUsers: number;
}

export interface TimelineSessionDto {
  userId: string;
  type: DwellType;
  targetId: string | null;
  startedAt: string;
  endedAt: string | null;
}

export interface TimelineMemberDto {
  userId: string;
  name: string;
}

export interface ActivityDashboardResponseDto {
  data: {
    heatmap: HeatmapBucketDto[];
    timeseries: TimeSeriesPointDto[];
    timeline: {
      members: TimelineMemberDto[];
      sessions: TimelineSessionDto[];
    };
    rangeStart: string;
    rangeEnd: string;
  };
}

export interface MonitoringSummaryDto {
  classes: {
    classId: string;
    className: string;
    activeUserCount: number;
    chatActiveCount: number;
    voiceActiveCount: number;
    loungeActiveCount: number;
    videoActiveCount: number;
  }[];
  totalActiveUsers: number;
  liveRooms: {
    name: string;
    kind: 'video' | 'lounge';
    classId: string;
    participantCount: number;
  }[];
  capturedAt: string;
}

export const DASHBOARD_RANGE_MAX_DAYS = 30;

/** 초대 링크 최대 유효기간(일). 공개 join 링크라 무기한 금지. */
export const MAX_INVITE_DAYS = 365;

export interface ClassInvitationDto {
  id: string;
  classId: string;
  role: 'INSTRUCTOR' | 'ASSISTANT' | 'MANAGER' | 'MENTOR' | 'STUDENT';
  url: string;
  expiresAt: string;
  createdAt: string;
  usedCount: number;
}

export interface PollOptionDto {
  id: string;
  text: string;
  voteCount: number;
  voters: { id: string; name: string }[];
  voted: boolean;
}
export interface PollDto {
  id: string;
  question: string;
  closedAt: string | null;
  createdById: string;
  totalVotes: number;
  options: PollOptionDto[];
}
