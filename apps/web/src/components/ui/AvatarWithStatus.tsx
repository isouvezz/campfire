'use client';

import { Avatar } from './Avatar';

const STATUS_COLORS: Record<string, string> = {
  online: 'bg-green-500',
  idle: 'bg-yellow-500',
  dnd: 'bg-red-500',
  invisible: 'bg-zinc-500',
  offline: 'bg-zinc-500',
};

interface AvatarWithStatusProps {
  /** DB User.id. falsy면 bg-zinc-600 회색으로 렌더된다. */
  userId?: string | null;
  name: string;
  avatarUrl?: string | null;
  status?: string; // online, idle, dnd, invisible, offline
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showStatus?: boolean;
}

/**
 * 아바타 + 상태 점 통합 컴포넌트.
 * 앱 전체에서 사용자 아바타를 표시할 때 이 컴포넌트를 사용합니다.
 */
export function AvatarWithStatus({ userId, name, avatarUrl, status, size = 'sm', showStatus = true }: AvatarWithStatusProps) {
  const s = status?.toLowerCase() ?? 'offline';
  const dotColor = STATUS_COLORS[s] ?? STATUS_COLORS['offline'];
  const dotSize = size === 'lg'
    ? 'h-4 w-4 border-[3px]'
    : size === 'md'
      ? 'h-3 w-3 border-2'
      : size === 'xs'
        ? 'h-1.5 w-1.5 border'
        : 'h-2.5 w-2.5 border-2';

  return (
    <div className="relative flex-shrink-0">
      <Avatar userId={userId} name={name} avatarUrl={avatarUrl} size={size} />
      {showStatus && (
        <div className={`absolute -bottom-0.5 -right-0.5 rounded-full border-zinc-900 ${dotSize} ${dotColor}`} />
      )}
    </div>
  );
}

export function getStatusColor(status?: string): string {
  const s = status?.toLowerCase() ?? 'offline';
  return STATUS_COLORS[s] ?? 'bg-zinc-500';
}

export function getStatusLabel(status?: string): string {
  const s = status?.toLowerCase() ?? 'offline';
  switch (s) {
    case 'online': return '온라인';
    case 'idle': return '자리비움';
    case 'dnd': return '방해금지';
    case 'invisible': return '오프라인으로 표시';
    default: return '오프라인';
  }
}
