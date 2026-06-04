import { create } from 'zustand';

/**
 * 사용자 차단 목록 store. /api/v1/init 응답의 blockedUserIds로 초기화되고,
 * 차단/해제 액션이 낙관적으로 갱신한다. 메시지 라이브 필터·멘션 토스트 억제의 단일 소스.
 */
interface BlockStore {
  /** 현재 사용자가 차단한 상대 ID 배열. */
  blockedUserIds: string[];
  /** init/재조회로 전체 교체. */
  setBlockedUserIds: (ids: string[]) => void;
  /** 차단 추가(멱등). */
  addBlock: (id: string) => void;
  /** 차단 해제. */
  removeBlock: (id: string) => void;
}

export const useBlockStore = create<BlockStore>((set) => ({
  blockedUserIds: [],
  setBlockedUserIds: (blockedUserIds) => set({ blockedUserIds }),
  addBlock: (id) =>
    set((s) => (s.blockedUserIds.includes(id) ? s : { blockedUserIds: [...s.blockedUserIds, id] })),
  removeBlock: (id) => set((s) => ({ blockedUserIds: s.blockedUserIds.filter((x) => x !== id) })),
}));

/** 셀렉터: 해당 사용자가 차단 상태인지. store 밖(컴포넌트 외)에서도 호출 가능. */
export function isBlocked(id: string): boolean {
  return useBlockStore.getState().blockedUserIds.includes(id);
}
