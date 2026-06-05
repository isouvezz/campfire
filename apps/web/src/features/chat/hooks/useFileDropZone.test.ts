// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { DragEvent } from 'react';
import { useFileDropZone } from './useFileDropZone';

// 최소 DragEvent 스텁 — types/files + preventDefault만 사용.
function dragEvent(types: string[], files: File[] = []): DragEvent {
  return {
    preventDefault: vi.fn(),
    dataTransfer: { types, files },
  } as unknown as DragEvent;
}

describe('useFileDropZone', () => {
  it('파일 dragenter 시 isDragOver=true, depth 카운터로 중첩 enter/leave에도 안 깜빡임', () => {
    const onFiles = vi.fn();
    const { result } = renderHook(() => useFileDropZone({ enabled: true, onFiles }));
    const h = () => result.current.dropHandlers;

    act(() => h().onDragEnter(dragEvent(['Files']))); // 컨테이너 진입 (depth 1)
    expect(result.current.isDragOver).toBe(true);

    act(() => h().onDragEnter(dragEvent(['Files']))); // 자식 진입 (depth 2)
    act(() => h().onDragLeave(dragEvent(['Files']))); // 자식 이탈 (depth 1)
    expect(result.current.isDragOver).toBe(true); // 아직 영역 안 — 유지(깜빡임 없음)

    act(() => h().onDragLeave(dragEvent(['Files']))); // 영역 이탈 (depth 0)
    expect(result.current.isDragOver).toBe(false);
  });

  it('파일이 아닌 드래그(텍스트·요소)는 무시', () => {
    const onFiles = vi.fn();
    const { result } = renderHook(() => useFileDropZone({ enabled: true, onFiles }));
    act(() => result.current.dropHandlers.onDragEnter(dragEvent(['text/plain'])));
    expect(result.current.isDragOver).toBe(false);
  });

  it('drop 시 onFiles로 파일 전달 + isDragOver 해제', () => {
    const onFiles = vi.fn();
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    const { result } = renderHook(() => useFileDropZone({ enabled: true, onFiles }));

    act(() => result.current.dropHandlers.onDragEnter(dragEvent(['Files'], [file])));
    act(() => result.current.dropHandlers.onDrop(dragEvent(['Files'], [file])));

    expect(onFiles).toHaveBeenCalledTimes(1);
    expect(onFiles).toHaveBeenCalledWith([file]);
    expect(result.current.isDragOver).toBe(false);
  });

  it('빈 파일 드롭은 onFiles 미호출', () => {
    const onFiles = vi.fn();
    const { result } = renderHook(() => useFileDropZone({ enabled: true, onFiles }));
    act(() => result.current.dropHandlers.onDrop(dragEvent(['Files'], [])));
    expect(onFiles).not.toHaveBeenCalled();
  });

  it('enabled=false면 enter/drop 모두 무반응', () => {
    const onFiles = vi.fn();
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    const { result } = renderHook(() => useFileDropZone({ enabled: false, onFiles }));
    act(() => result.current.dropHandlers.onDragEnter(dragEvent(['Files'], [file])));
    expect(result.current.isDragOver).toBe(false);
    act(() => result.current.dropHandlers.onDrop(dragEvent(['Files'], [file])));
    expect(onFiles).not.toHaveBeenCalled();
  });

  it('드래그 중 enabled가 false로 바뀌면 stale 오버레이 리셋', () => {
    const onFiles = vi.fn();
    const { result, rerender } = renderHook(
      ({ enabled }) => useFileDropZone({ enabled, onFiles }),
      { initialProps: { enabled: true } },
    );
    act(() => result.current.dropHandlers.onDragEnter(dragEvent(['Files'])));
    expect(result.current.isDragOver).toBe(true);
    rerender({ enabled: false });
    expect(result.current.isDragOver).toBe(false);
  });
});
