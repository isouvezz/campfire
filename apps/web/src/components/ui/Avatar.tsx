'use client';

import { useState } from 'react';
import { getAvatarColor, getAvatarInitial } from '@/lib/avatar-color';

interface AvatarProps {
  userId: string;
  name: string;
  avatarUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  onClick?: (e: React.MouseEvent) => void;
}

const sizeClasses = {
  sm: 'h-7 w-7 text-[10px]',
  md: 'h-10 w-10 text-sm',
  lg: 'h-16 w-16 text-xl',
};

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
