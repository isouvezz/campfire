'use client';

const statusColors = {
  online: 'bg-green-500',
  idle: 'bg-yellow-500',
  dnd: 'bg-red-500',
  offline: 'bg-zinc-500',
} as const;

const statusLabels = {
  online: '온라인',
  idle: '자리비움',
  dnd: '방해금지',
  offline: '오프라인',
} as const;

type StatusKey = keyof typeof statusColors;

interface StatusIndicatorProps {
  status: string;
  size?: 'sm' | 'md';
  showBorder?: boolean;
}

export function StatusIndicator({ status, size = 'sm', showBorder = true }: StatusIndicatorProps) {
  const s = status.toLowerCase() as StatusKey;
  const color = statusColors[s] ?? statusColors['offline'];
  const dim = size === 'sm' ? 'h-2.5 w-2.5' : 'h-3 w-3';
  const border = showBorder ? 'border-2 border-zinc-900' : '';

  return (
    <div className={`rounded-full ${dim} ${color} ${border}`} title={statusLabels[s] ?? '오프라인'} />
  );
}

export function getStatusColor(status: string): string {
  const s = status.toLowerCase() as StatusKey;
  return statusColors[s] ?? statusColors['offline'];
}

export function getStatusLabel(status: string): string {
  const s = status.toLowerCase() as StatusKey;
  return statusLabels[s] ?? '오프라인';
}
