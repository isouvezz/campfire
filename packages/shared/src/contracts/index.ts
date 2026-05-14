import type { ClassRole } from '../role-presentation';

export type { ClassRole, ManagementRole } from '../role-presentation';
export { ROLE_LABELS, ROLE_ORDER, MANAGEMENT_ROLES, RoleSchema, isManagementRole, getRoleLabel } from '../role-presentation';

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
  type: 'TEXT' | 'ANNOUNCEMENT' | 'DM' | 'VOICE';
  isPrivate?: boolean;
  position?: number;
  createdAt: string;
  isFavorited?: boolean;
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
}

export interface ClassDto {
  id: string;
  name: string;
  description: string | null;
  isArchived: boolean;
  brandingMode: 'inherit' | 'text' | 'image';
  brandingText: string | null;
  brandingImage: string | null;
  colorPreset: string | null;
  loungeMapPreset: string;
  loungeMapCustom?: string | null;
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

export const COLOR_PRESETS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'] as const;
export type ColorPreset = typeof COLOR_PRESETS[number];

export interface EnrollmentDto {
  classId: string;
  role: ClassRole;
  className: string;
  description: string | null;
  colorPreset?: string | null;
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
}

export interface ActivityReportResponseDto {
  data: {
    range: {
      start: string;        // YYYY-MM-DD, KST 기준 시작일 (inclusive)
      end: string;          // YYYY-MM-DD, KST 기준 종료일 (exclusive)
      totalDays: number;    // end - start
    };
    members: ActivityReportMemberDto[];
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
