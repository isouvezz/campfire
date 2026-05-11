'use client';

import { Lock } from 'lucide-react';

interface ChannelLockedPlateProps {
  canManage: boolean;
  onOpenSettings: () => void;
  onDelete: () => void;
}

export function ChannelLockedPlate({ canManage, onOpenSettings, onDelete }: ChannelLockedPlateProps) {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="max-w-md rounded-lg border border-zinc-700 bg-[#2c2e35] p-6 text-center">
        <Lock size={32} className="mx-auto text-zinc-400" />
        <h2 className="mt-3 text-base font-semibold text-white">메시지를 볼 수 없습니다</h2>
        <p className="mt-2 text-sm text-zinc-400">
          이 채널은 관리자 자동 접근이 꺼져 있어 메시지 내용에 접근할 수 없습니다.
        </p>
        {canManage && (
          <>
            <div className="mt-4 space-y-2">
              <button
                onClick={onOpenSettings}
                className="w-full rounded-md bg-orange-600 px-3 py-2 text-sm font-medium text-white hover:bg-orange-700"
              >
                채널 설정에서 자동 접근 켜기
              </button>
              <button
                onClick={onDelete}
                className="w-full rounded-md border border-zinc-700 bg-transparent px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-800 hover:text-white"
              >
                채널 삭제
              </button>
            </div>
            <p className="mt-3 text-[11px] text-zinc-500">
              관리자 자동 접근을 켜면 강사·조교·매니저 전원이 이 채널 내용을 볼 수 있게 됩니다.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
