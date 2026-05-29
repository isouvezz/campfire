import { describe, it, expect } from 'vitest';
import { consumeJti, type JtiStore } from './jti-store';

/** SET NX 시맨틱을 흉내내는 인메모리 store */
function fakeStore(): JtiStore {
  const seen = new Set<string>();
  return {
    async setIfAbsent(key: string, _ttlSec: number) {
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
  };
}

describe('consumeJti', () => {
  it('처음 보는 jti는 소비에 성공한다', async () => {
    const store = fakeStore();
    expect(await consumeJti(store, 'jti-1', 60)).toBe(true);
  });

  it('이미 사용한 jti는 거부한다(재사용 방지)', async () => {
    const store = fakeStore();
    await consumeJti(store, 'jti-1', 60);
    expect(await consumeJti(store, 'jti-1', 60)).toBe(false);
  });

  it('서로 다른 jti는 각각 성공한다', async () => {
    const store = fakeStore();
    expect(await consumeJti(store, 'a', 60)).toBe(true);
    expect(await consumeJti(store, 'b', 60)).toBe(true);
  });
});
