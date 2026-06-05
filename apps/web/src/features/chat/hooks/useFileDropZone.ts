'use client';

import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { isFileDrag } from '../components/_lib';

export interface FileDropHandlers {
  onDragEnter: (e: DragEvent) => void;
  onDragOver: (e: DragEvent) => void;
  onDragLeave: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
}

export interface FileDropZone {
  /** 파일 드래그가 영역 위에 있는지 — 오버레이 표시용 */
  isDragOver: boolean;
  /** 드롭존 컨테이너 엘리먼트에 그대로 spread */
  dropHandlers: FileDropHandlers;
}

/**
 * 영역 전체를 파일 드롭존으로 만드는 훅. 채팅 본문/스레드 패널 등 컴포저가 있는 영역에서 재사용.
 *
 * - 깜빡임 방지: dragenter/leave가 자식 위를 지날 때마다 토글되는 것을 depth 카운터로 집계
 *   (enter는 enabled 게이트, leave는 비게이트 — 비대칭이지만 Math.max(0,…) 클램프로 음수/고착 없음).
 * - 파일 드래그(`isFileDrag`)일 때만 반응 → 텍스트 선택·요소(채널 정렬 등) 드래그엔 무반응.
 * - enabled가 false로 바뀌면(채널 전환·권한 변경·언마운트 직전) stale 오버레이를 리셋.
 *
 * 브라우저 기본 파일 열기 전역 차단(window dragover/drop preventDefault)은 이 훅이 아니라
 * 호출처(ChatPanel)가 한 번만 등록한다 — 인스턴스마다 중복 등록 방지.
 */
export function useFileDropZone(opts: { enabled: boolean; onFiles: (files: File[]) => void }): FileDropZone {
  const { enabled } = opts;
  const onFilesRef = useRef(opts.onFiles);
  onFilesRef.current = opts.onFiles;

  const [isDragOver, setIsDragOver] = useState(false);
  const depthRef = useRef(0);

  const reset = useCallback(() => {
    depthRef.current = 0;
    setIsDragOver(false);
  }, []);

  const onDragEnter = useCallback((e: DragEvent) => {
    if (!enabled || !isFileDrag(e.dataTransfer?.types)) return;
    e.preventDefault();
    depthRef.current += 1;
    if (depthRef.current === 1) setIsDragOver(true);
  }, [enabled]);

  const onDragOver = useCallback((e: DragEvent) => {
    if (!enabled || !isFileDrag(e.dataTransfer?.types)) return;
    e.preventDefault(); // drop 허용 + 브라우저 기본 파일 열기 차단
  }, [enabled]);

  const onDragLeave = useCallback((e: DragEvent) => {
    if (!isFileDrag(e.dataTransfer?.types)) return;
    depthRef.current = Math.max(0, depthRef.current - 1);
    if (depthRef.current === 0) setIsDragOver(false);
  }, []);

  const onDrop = useCallback((e: DragEvent) => {
    if (!enabled || !isFileDrag(e.dataTransfer?.types)) return;
    e.preventDefault();
    depthRef.current = 0;
    setIsDragOver(false);
    const dropped = Array.from(e.dataTransfer.files);
    if (dropped.length > 0) onFilesRef.current(dropped);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) reset();
  }, [enabled, reset]);

  return { isDragOver, dropHandlers: { onDragEnter, onDragOver, onDragLeave, onDrop } };
}
