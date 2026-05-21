'use client';
import { useState } from 'react';
import { useCreateChannelCategory } from '../hooks/useCreateChannelCategory';

interface Props {
  classId: string;
  onClose?: () => void;
}

export function ChannelCategoryCreateButton({ classId, onClose }: Props) {
  const [active, setActive] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const create = useCreateChannelCategory(classId);

  const reset = () => {
    setActive(false);
    setName('');
    setError(null);
    onClose?.();
  };

  if (!active) {
    return (
      <button
        type="button"
        onClick={() => setActive(true)}
        className="w-full px-2 py-1 text-left text-xs text-zinc-400 hover:bg-zinc-900/50"
      >
        + 카테고리 추가
      </button>
    );
  }
  return (
    <div className="px-2 py-1">
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => {
          if (!error) reset();
        }}
        onKeyDown={async (e) => {
          if (e.key === 'Enter' && name.trim()) {
            try {
              await create.mutateAsync(name.trim());
              reset();
            } catch (err) {
              setError(err instanceof Error ? err.message : '실패');
            }
          }
          if (e.key === 'Escape') reset();
        }}
        autoFocus
        maxLength={50}
        placeholder="카테고리 이름"
        className="w-full bg-zinc-800 text-xs text-zinc-200 px-2 py-1 outline-none"
      />
      {error && <p className="mt-1 text-xs text-red-400">{error}</p>}
    </div>
  );
}
