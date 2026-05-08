'use client';

import { useEffect, useRef } from 'react';
import type { Editor } from '@tiptap/react';

const DRAFT_KEY_PREFIX = 'campfire:draft:';
const SAVE_DEBOUNCE_MS = 500;

/**
 * 채널별 입력 중 임시 저장 (drafts).
 *
 * 사용자가 메시지 작성 도중 다른 채널로 이동하거나 페이지를 새로고침해도
 * 입력하던 텍스트가 보존되도록 localStorage 기반 draft 시스템.
 *
 * 저장 형식: TipTap JSON (마크다운/멘션/리스트 등 모든 rich content 보존).
 * 저장 시점: 입력 변경 후 500ms debounce.
 * 복원 시점: editor 준비 + channelId 진입 시 1회.
 * 삭제 시점: 메시지 전송 성공 시 (clearDraft 호출) 또는 빈 문서가 되면.
 *
 * 멀티탭 고려 안함 — 같은 채널을 두 탭에서 열면 drafts가 서로 덮어쓸 수 있음.
 * 실용 사례에서 드물어 v1에서는 무시.
 */
export function useChannelDraft(channelId: string | null, editor: Editor | null) {
  // 채널별로 1회만 복원 — 사용자가 입력 중인 도중 다시 복원되는 것 방지.
  const restoredForChannelRef = useRef<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 채널 변경 시 draft 복원
  useEffect(() => {
    if (!channelId || !editor) return;
    if (restoredForChannelRef.current === channelId) return;

    const stored = localStorage.getItem(DRAFT_KEY_PREFIX + channelId);
    if (stored) {
      try {
        const json = JSON.parse(stored);
        editor.commands.setContent(json);
      } catch {
        // 손상된 draft — 조용히 제거.
        localStorage.removeItem(DRAFT_KEY_PREFIX + channelId);
      }
    } else {
      // 채널 전환 시 이전 채널 draft가 editor에 남아있을 수 있어 명시 clear.
      editor.commands.clearContent();
    }
    restoredForChannelRef.current = channelId;
  }, [channelId, editor]);

  // 입력 변경 시 debounced 저장. editor.on('update') 이벤트.
  useEffect(() => {
    if (!channelId || !editor) return;
    const targetChannelId = channelId;

    function handleUpdate() {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        if (!editor) return;
        if (editor.isEmpty) {
          localStorage.removeItem(DRAFT_KEY_PREFIX + targetChannelId);
        } else {
          try {
            localStorage.setItem(DRAFT_KEY_PREFIX + targetChannelId, JSON.stringify(editor.getJSON()));
          } catch {
            // localStorage quota 초과 등 — 저장 실패해도 silent (입력 자체는 영향 없음).
          }
        }
      }, SAVE_DEBOUNCE_MS);
    }

    editor.on('update', handleUpdate);
    return () => {
      editor.off('update', handleUpdate);
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
  }, [channelId, editor]);

  function clearDraft() {
    if (channelId) localStorage.removeItem(DRAFT_KEY_PREFIX + channelId);
    if (editor) editor.commands.clearContent();
  }

  return { clearDraft };
}
