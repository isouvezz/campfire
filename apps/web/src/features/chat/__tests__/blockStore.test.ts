import { describe, it, expect, beforeEach } from 'vitest';
import { useBlockStore, isBlocked } from '../blockStore';

describe('useBlockStore', () => {
  beforeEach(() => {
    useBlockStore.setState({ blockedUserIds: [] });
  });

  it('초기 상태: 빈 배열', () => {
    expect(useBlockStore.getState().blockedUserIds).toEqual([]);
  });

  it('setBlockedUserIds: 전체 교체', () => {
    useBlockStore.getState().setBlockedUserIds(['a', 'b']);
    expect(useBlockStore.getState().blockedUserIds).toEqual(['a', 'b']);
    useBlockStore.getState().setBlockedUserIds(['c']);
    expect(useBlockStore.getState().blockedUserIds).toEqual(['c']);
  });

  it('addBlock: 추가하고 멱등(중복 미추가)', () => {
    useBlockStore.getState().addBlock('a');
    expect(useBlockStore.getState().blockedUserIds).toEqual(['a']);
    useBlockStore.getState().addBlock('a');
    expect(useBlockStore.getState().blockedUserIds).toEqual(['a']);
    useBlockStore.getState().addBlock('b');
    expect(useBlockStore.getState().blockedUserIds).toEqual(['a', 'b']);
  });

  it('removeBlock: 해당 id만 제거', () => {
    useBlockStore.getState().setBlockedUserIds(['a', 'b', 'c']);
    useBlockStore.getState().removeBlock('b');
    expect(useBlockStore.getState().blockedUserIds).toEqual(['a', 'c']);
    // 없는 id 제거는 무시
    useBlockStore.getState().removeBlock('z');
    expect(useBlockStore.getState().blockedUserIds).toEqual(['a', 'c']);
  });

  it('isBlocked 셀렉터: 차단 여부 반영', () => {
    expect(isBlocked('a')).toBe(false);
    useBlockStore.getState().addBlock('a');
    expect(isBlocked('a')).toBe(true);
    expect(isBlocked('b')).toBe(false);
  });
});
