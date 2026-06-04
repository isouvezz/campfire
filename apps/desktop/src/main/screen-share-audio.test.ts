import { describe, it, expect } from 'vitest';
import { screenShareAudio } from './screen-share-audio';

describe('screenShareAudio', () => {
  it('Windows + 체크 → loopback', () => {
    expect(screenShareAudio(true, 'win32')).toBe('loopback');
  });
  it('Windows + 미체크 → undefined', () => {
    expect(screenShareAudio(false, 'win32')).toBeUndefined();
  });
  it('macOS는 체크해도 undefined(네이티브 경로 사용·loopback 미지원)', () => {
    expect(screenShareAudio(true, 'darwin')).toBeUndefined();
  });
  it('Linux는 체크해도 undefined(loopback 미지원)', () => {
    expect(screenShareAudio(true, 'linux')).toBeUndefined();
  });
});
