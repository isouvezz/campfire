// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useChannelDraft } from './useChannelDraft';

/**
 * 회귀 방지: 프로그램적 에디터 변경(draft 복원/클리어)은 onUpdate(=타이핑 신호)를
 * 발생시키면 안 된다. TipTap v3는 setContent/clearContent의 emitUpdate 기본값이 true라,
 * 끄지 않으면 "채널 입장만 해도 입력 중"·"전송 후에도 입력 중" 버그가 난다.
 */
function makeEditor() {
  return {
    commands: { setContent: vi.fn(), clearContent: vi.fn() },
    on: vi.fn(),
    off: vi.fn(),
    isEmpty: true,
    getJSON: vi.fn(() => ({ type: 'doc', content: [] })),
  } as unknown as NonNullable<Parameters<typeof useChannelDraft>[1]>;
}

describe('useChannelDraft — 프로그램적 변경은 emitUpdate:false', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it('draft 복원 시 setContent를 emitUpdate:false로 호출', () => {
    const draft = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }] };
    window.localStorage.setItem('campfire:draft:ch-1', JSON.stringify(draft));
    const editor = makeEditor();

    renderHook(() => useChannelDraft('ch-1', editor));

    expect(editor.commands.setContent).toHaveBeenCalledWith(draft, { emitUpdate: false });
  });

  it('draft 없으면 clearContent를 emitUpdate:false(=false)로 호출', () => {
    const editor = makeEditor();
    renderHook(() => useChannelDraft('ch-2', editor));
    expect(editor.commands.clearContent).toHaveBeenCalledWith(false);
  });

  it('clearDraft()는 clearContent를 emitUpdate:false로 호출', () => {
    const editor = makeEditor();
    const { result } = renderHook(() => useChannelDraft('ch-3', editor));
    (editor.commands.clearContent as ReturnType<typeof vi.fn>).mockClear();

    act(() => { result.current.clearDraft(); });

    expect(editor.commands.clearContent).toHaveBeenCalledWith(false);
  });
});
