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
