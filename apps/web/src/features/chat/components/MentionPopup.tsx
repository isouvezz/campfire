'use client';

import { useCallback, useEffect, useState } from 'react';

interface MentionUser {
  id: string;
  name: string;
  role: string;
}

interface MentionPopupProps {
  query: string;
  classId: string;
  onSelect: (user: MentionUser) => void;
  onClose: () => void;
}

export function MentionPopup({ query, classId, onSelect, onClose }: MentionPopupProps) {
  const [users, setUsers] = useState<MentionUser[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const fetchUsers = useCallback(async () => {
    const res = await fetch(`/api/v1/users/search?q=${encodeURIComponent(query)}&classId=${classId}`);
    if (res.ok) {
      const json = await res.json() as { data: MentionUser[] };
      setUsers(json.data);
      setSelectedIndex(0);
    }
  }, [query, classId]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => Math.min(i + 1, users.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) => Math.max(i - 1, 0));
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        e.stopImmediatePropagation(); // ChatInput의 Enter submit 방지
        if (users[selectedIndex]) onSelect(users[selectedIndex]);
      } else if (e.key === 'Escape') {
        onClose();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [users, selectedIndex, onSelect, onClose]);

  if (users.length === 0) return null;

  return (
    <div className="absolute bottom-full left-0 mb-1 w-64 rounded-lg border border-zinc-700 bg-zinc-800 py-1 shadow-xl">
      {users.map((user, i) => (
        <button
          key={user.id}
          onClick={() => onSelect(user)}
          className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm ${
            i === selectedIndex ? 'bg-zinc-700 text-white' : 'text-zinc-300 hover:bg-zinc-700/50'
          }`}
        >
          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-orange-700 text-[10px] font-bold text-white">
            {user.name.charAt(0)}
          </div>
          <div>
            <div className="text-sm">{user.name}</div>
            <div className="text-[10px] text-zinc-500">{user.role}</div>
          </div>
        </button>
      ))}
    </div>
  );
}
