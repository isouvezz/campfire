'use client';

import { getAvatarColor, getAvatarInitial } from '@/lib/avatar-color';

interface AvatarProps {
  userId: string;
  name: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  onClick?: (e: React.MouseEvent) => void;
}

const sizeClasses = {
  sm: 'h-7 w-7 text-[10px]',
  md: 'h-10 w-10 text-sm',
  lg: 'h-16 w-16 text-xl',
};

export function Avatar({ userId, name, size = 'md', className = '', onClick }: AvatarProps) {
  const color = getAvatarColor(userId);
  const initial = getAvatarInitial(name);

  return (
    <div
      className={`flex items-center justify-center rounded-full font-bold text-white ${color} ${sizeClasses[size]} ${onClick ? 'cursor-pointer' : ''} ${className}`}
      onClick={onClick}
    >
      {initial}
    </div>
  );
}
