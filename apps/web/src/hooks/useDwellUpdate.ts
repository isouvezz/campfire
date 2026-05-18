'use client';

import { useEffect, useReducer } from 'react';
import type { CurrentLocationDto, DwellType, DwellUpdateEventDto } from '@campfire/shared';

interface InitialMember {
  userId: string;
  currentLocation: CurrentLocationDto;
}

interface OpenAction {
  kind: 'open';
  userId: string;
  type: DwellType;
  targetId: string | null;
  startedAt: string;
}

interface CloseAction {
  kind: 'close';
  userId: string;
  type: DwellType;
  targetId: string | null;
}

type DwellAction = OpenAction | CloseAction;

const EMPTY_LOCATION: CurrentLocationDto = {
  type: null,
  targetId: null,
  targetLabel: null,
  startedAt: null,
};

/** type+targetId 조합으로 fallback 라벨 생성. polling이 정확한 이름으로 보정. */
function fallbackLabel(type: DwellType, targetId: string | null): string {
  switch (type) {
    case 'CHAT_CHANNEL':
      return `#${targetId ?? ''}`;
    case 'VOICE_CHANNEL':
      return `🔊 ${targetId ?? ''}`;
    case 'LOUNGE':
      return '라운지';
    case 'VIDEO_LECTURE':
      return '강의실';
    case 'DM':
      // Phase 4b: DM은 reducer 진입 전에 skip되지만 안전망.
      return '';
  }
}

function reducer(
  state: Map<string, CurrentLocationDto>,
  action: DwellAction,
): Map<string, CurrentLocationDto> {
  if (action.kind === 'open') {
    const next = new Map(state);
    next.set(action.userId, {
      type: action.type,
      targetId: action.targetId,
      targetLabel: fallbackLabel(action.type, action.targetId),
      startedAt: action.startedAt,
    });
    return next;
  }
  // close
  const current = state.get(action.userId);
  if (!current) return state;
  if (current.type !== action.type || current.targetId !== action.targetId) {
    // 이미 다른 위치로 이동했음 — close 무시.
    return state;
  }
  const next = new Map(state);
  next.set(action.userId, EMPTY_LOCATION);
  return next;
}

function init(members: InitialMember[]): Map<string, CurrentLocationDto> {
  const map = new Map<string, CurrentLocationDto>();
  for (const m of members) map.set(m.userId, m.currentLocation);
  return map;
}

/**
 * Phase 4b: dwell:update broadcast → Map<userId, CurrentLocationDto> reducer.
 *
 * - DM 이벤트는 정책상 skip (UI 미표시).
 * - open: type 기반 fallback label 적용 (polling이 보정).
 * - close: 현재 entry가 매칭될 때만 비움.
 */
export function useDwellUpdate(
  initialMembers: InitialMember[],
): Map<string, CurrentLocationDto> {
  const [state, dispatch] = useReducer(reducer, initialMembers, init);

  useEffect(() => {
    function handler(event: Event): void {
      const detail = (event as CustomEvent<DwellUpdateEventDto>).detail;
      if (!detail) return;
      // Phase 4b 정책: DM 활동은 dashboard/membership panel에 미표시.
      if (detail.type === 'DM') return;
      if (detail.action === 'open') {
        dispatch({
          kind: 'open',
          userId: detail.userId,
          type: detail.type,
          targetId: detail.targetId,
          startedAt: detail.startedAt,
        });
      } else {
        dispatch({
          kind: 'close',
          userId: detail.userId,
          type: detail.type,
          targetId: detail.targetId,
        });
      }
    }
    window.addEventListener('campfire:dwell:update', handler);
    return () => window.removeEventListener('campfire:dwell:update', handler);
  }, []);

  return state;
}
