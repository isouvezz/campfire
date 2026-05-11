'use client';

import { useState } from 'react';
import { getAvatarColor, getAvatarInitial } from '@/lib/avatar-color';

interface AvatarProps {
  /** DB User.id. falsy면 bg-zinc-600 회색으로 렌더된다. */
  userId?: string | null;
  name: string;
  avatarUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
  onClick?: (e: React.MouseEvent) => void;
}

const sizeClasses = {
  xs: 'h-4 w-4 text-[8px]',
  sm: 'h-7 w-7 text-[10px]',
  md: 'h-10 w-10 text-sm',
  lg: 'h-16 w-16 text-xl',
};

/**
 * 사용자 아바타. 앱 전체에서 사용자 아바타는 반드시 이 컴포넌트로 렌더한다.
 * 색상 정책: 같은 userId = 같은 색, userId 없음 = bg-zinc-600.
 */
export function Avatar({ userId, name, avatarUrl, size = 'md', className = '', onClick }: AvatarProps) {
  const [imgError, setImgError] = useState(false);
  const color = getAvatarColor(userId);
  const initial = getAvatarInitial(name);

  const showImage = avatarUrl && !imgError;

  if (showImage) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        className={`rounded-full object-cover ${sizeClasses[size]} ${onClick ? 'cursor-pointer' : ''} ${className}`}
        onClick={onClick}
        onError={() => setImgError(true)}
      />
    );
  }

  return (
    <div
      className={`flex items-center justify-center rounded-full font-bold text-white ${color} ${sizeClasses[size]} ${onClick ? 'cursor-pointer' : ''} ${className}`}
      onClick={onClick}
    >
      {initial}
    </div>
  );
}
