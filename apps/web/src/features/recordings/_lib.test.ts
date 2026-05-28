import { describe, it, expect } from 'vitest';
import {
  getStatusMeta,
  formatFileSize,
  formatDurationMs,
  isPlayable,
} from './_lib';

describe('getStatusMeta', () => {
  it('COMPLETED는 완료 라벨', () => {
    expect(getStatusMeta('COMPLETED').text).toBe('완료');
  });
  it('ACTIVE는 녹화 중 라벨', () => {
    expect(getStatusMeta('ACTIVE').text).toBe('녹화 중');
  });
});

describe('formatFileSize', () => {
  it('null이면 em-dash', () => {
    expect(formatFileSize(null)).toBe('—');
  });
  it('1.5MB', () => {
    expect(formatFileSize(String(1024 * 1024 * 1.5))).toBe('1.5 MB');
  });
  it('비정상 값은 em-dash', () => {
    expect(formatFileSize('abc')).toBe('—');
  });
});

describe('formatDurationMs', () => {
  it('null/0은 em-dash', () => {
    expect(formatDurationMs(null)).toBe('—');
    expect(formatDurationMs(0)).toBe('—');
  });
  it('1시간 초과는 h:mm:ss', () => {
    expect(formatDurationMs((3661) * 1000)).toBe('1:01:01');
  });
  it('1시간 미만은 m:ss', () => {
    expect(formatDurationMs(65 * 1000)).toBe('1:05');
  });
});

describe('isPlayable', () => {
  it('COMPLETED + fileKey면 재생 가능', () => {
    expect(isPlayable('COMPLETED', true)).toBe(true);
  });
  it('COMPLETED라도 파일 없으면 불가', () => {
    expect(isPlayable('COMPLETED', false)).toBe(false);
  });
  it('진행 중은 불가', () => {
    expect(isPlayable('ACTIVE', true)).toBe(false);
  });
});
