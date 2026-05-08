'use client';

import { Hash, Users, Plus } from 'lucide-react';

interface Props {
  className?: string;
  classDescription?: string | null;
  channelCount: number;
  memberCount?: number;
  canManage: boolean;
  onCreateChannel?: () => void;
}

export function ClassEmptyPlaceholder({ className, classDescription, channelCount, memberCount, canManage, onCreateChannel }: Props) {
  return (
    <div className="flex h-full flex-col items-center justify-center bg-[#313338] p-8 text-center">
      <div className="mb-4 rounded-full bg-zinc-800 p-4">
        <Hash size={32} className="text-zinc-500" />
      </div>
      <h2 className="text-xl font-semibold text-white">{className ?? '클래스'}</h2>
      {classDescription && <p className="mt-2 text-sm text-zinc-400">{classDescription}</p>}
      <div className="mt-6 flex gap-6 text-xs text-zinc-500">
        <span><Hash size={12} className="mr-1 inline" />{channelCount} 채널</span>
        {memberCount !== undefined && <span><Users size={12} className="mr-1 inline" />{memberCount} 멤버</span>}
      </div>
      <p className="mt-6 text-sm text-zinc-400">
        {channelCount === 0 ? '아직 채널이 없습니다.' : '왼쪽에서 채널을 선택하세요.'}
      </p>
      {canManage && channelCount === 0 && (
        <button
          type="button"
          onClick={onCreateChannel}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          <Plus size={16} /> 채널 만들기
        </button>
      )}
    </div>
  );
}
