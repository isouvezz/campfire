// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { getVoicePipPosition, saveVoicePipPosition } from './pip-position';

const KEY = 'campfire:voice-pip-position:v1';

describe('voice pip-position', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('getVoicePipPosition', () => {
    it('키가 없으면 null', () => {
      expect(getVoicePipPosition()).toBeNull();
    });

    it('JSON 파싱 실패 시 null', () => {
      localStorage.setItem(KEY, '{not json');
      expect(getVoicePipPosition()).toBeNull();
    });

    it('shape 불일치(x/y 누락) 시 null', () => {
      localStorage.setItem(KEY, JSON.stringify({ x: 10 }));
      expect(getVoicePipPosition()).toBeNull();
    });

    it('shape 불일치(non-number) 시 null', () => {
      localStorage.setItem(KEY, JSON.stringify({ x: '10', y: 20 }));
      expect(getVoicePipPosition()).toBeNull();
    });

    it('유효한 {x,y}면 그대로 반환', () => {
      localStorage.setItem(KEY, JSON.stringify({ x: 12, y: 34 }));
      expect(getVoicePipPosition()).toEqual({ x: 12, y: 34 });
    });
  });

  it('saveVoicePipPosition 라운드트립', () => {
    saveVoicePipPosition({ x: 7, y: 99 });
    expect(getVoicePipPosition()).toEqual({ x: 7, y: 99 });
  });
});
