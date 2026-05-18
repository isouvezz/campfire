// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { getCameraPipPosition, saveCameraPipPosition } from '../lib/pip-position';

describe('camera pip-position', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('빈 localStorage → null 반환', () => {
    expect(getCameraPipPosition()).toBeNull();
  });

  it('save → get 라운드트립 — 같은 좌표 반환', () => {
    saveCameraPipPosition({ x: 100, y: 200 });
    expect(getCameraPipPosition()).toEqual({ x: 100, y: 200 });
  });

  it('corrupt JSON → null + 손상된 entry 정리되지 않아도 throw 없음', () => {
    localStorage.setItem('campfire:camera-pip-position:v1', 'not-json{');
    expect(getCameraPipPosition()).toBeNull();
  });

  it('잘못된 shape (number 아님) → null', () => {
    localStorage.setItem('campfire:camera-pip-position:v1', JSON.stringify({ x: 'a', y: 'b' }));
    expect(getCameraPipPosition()).toBeNull();
  });

  it('Video PiP와 별도 키 사용 — 서로 영향 없음', () => {
    // 가정: video PiP key는 다른 키 (camera key와 충돌 안 함)
    localStorage.setItem('campfire:media-settings:v1', JSON.stringify({ pipPosition: { x: 999, y: 999 } }));
    saveCameraPipPosition({ x: 10, y: 20 });
    expect(getCameraPipPosition()).toEqual({ x: 10, y: 20 });
  });
});
