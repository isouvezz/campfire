// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useLectureStatus } from './useLectureStatus';

// 폴링 fetch는 항상 open:false 반환 — 푸시 없이는 false 유지(폴링 지연 재현).
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => ({ data: { open: false, aiSummaryEnabled: true } }),
  })));
});
afterEach(() => { vi.unstubAllGlobals(); });

function pushLectureStatus(detail: { classId: string; open: boolean; aiSummaryEnabled?: boolean }) {
  act(() => {
    window.dispatchEvent(new CustomEvent('campfire:lecture-status', { detail }));
  });
}

describe('useLectureStatus 실시간 푸시', () => {
  it('초기엔 open=false(폴링 fetch 결과)', async () => {
    const { result } = renderHook(() => useLectureStatus('c1'));
    await waitFor(() => expect(result.current.open).toBe(false));
  });

  it('소켓 푸시(campfire:lecture-status) 도착 시 즉시 open=true (폴링 안 기다림)', async () => {
    const { result } = renderHook(() => useLectureStatus('c1'));
    await waitFor(() => expect(result.current.open).toBe(false));
    pushLectureStatus({ classId: 'c1', open: true, aiSummaryEnabled: false });
    expect(result.current.open).toBe(true);
    expect(result.current.aiSummaryEnabled).toBe(false);
  });

  it('다른 클래스의 푸시는 무시', async () => {
    const { result } = renderHook(() => useLectureStatus('c1'));
    await waitFor(() => expect(result.current.open).toBe(false));
    pushLectureStatus({ classId: 'OTHER', open: true });
    expect(result.current.open).toBe(false);
  });

  it('닫힘 푸시도 즉시 반영(open=false)', async () => {
    const { result } = renderHook(() => useLectureStatus('c1'));
    pushLectureStatus({ classId: 'c1', open: true });
    expect(result.current.open).toBe(true);
    pushLectureStatus({ classId: 'c1', open: false });
    expect(result.current.open).toBe(false);
  });

  it('언마운트 후 푸시는 무시(리스너 해제)', async () => {
    const { result, unmount } = renderHook(() => useLectureStatus('c1'));
    await waitFor(() => expect(result.current.open).toBe(false));
    unmount();
    pushLectureStatus({ classId: 'c1', open: true });
    expect(result.current.open).toBe(false);
  });
});
