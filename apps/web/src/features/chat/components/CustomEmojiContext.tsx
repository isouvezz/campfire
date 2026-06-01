'use client';
import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { useCustomEmoji, type CustomEmojiItem } from '../hooks/useCustomEmoji';
import type { CustomEmojiEntry } from '../lib/render-custom-emoji';

interface Ctx {
  classId: string | null;
  items: CustomEmojiItem[];
  map: Map<string, CustomEmojiEntry>;
  reload: () => Promise<void>;
}

const CustomEmojiCtx = createContext<Ctx>({ classId: null, items: [], map: new Map(), reload: async () => {} });

export function CustomEmojiProvider({ classId, children }: { classId: string | null; children: ReactNode }) {
  const { items, map, reload } = useCustomEmoji(classId);
  return <CustomEmojiCtx.Provider value={{ classId, items, map, reload }}>{children}</CustomEmojiCtx.Provider>;
}

export function useCustomEmojiCtx(): Ctx {
  return useContext(CustomEmojiCtx);
}
