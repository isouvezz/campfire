import { describe, it, expect } from 'vitest';
import { shouldRetryCameraError, isPermissionError } from './camera-enable';

function domErr(name: string): DOMException {
  return new DOMException('x', name);
}

describe('isPermissionError', () => {
  it('NotAllowedError/SecurityError는 권한 에러', () => {
    expect(isPermissionError(domErr('NotAllowedError'))).toBe(true);
    expect(isPermissionError(domErr('SecurityError'))).toBe(true);
  });
  it('그 외/비-에러는 false', () => {
    expect(isPermissionError(domErr('NotReadableError'))).toBe(false);
    expect(isPermissionError(new Error('x'))).toBe(false);
    expect(isPermissionError(null)).toBe(false);
  });
});

describe('shouldRetryCameraError', () => {
  it('NotReadableError/AbortError는 재시도 대상(장치 일시 점유)', () => {
    expect(shouldRetryCameraError(domErr('NotReadableError'))).toBe(true);
    expect(shouldRetryCameraError(domErr('AbortError'))).toBe(true);
  });
  it('권한 에러/일반 에러는 재시도 안 함', () => {
    expect(shouldRetryCameraError(domErr('NotAllowedError'))).toBe(false);
    expect(shouldRetryCameraError(new Error('x'))).toBe(false);
    expect(shouldRetryCameraError(undefined)).toBe(false);
  });
});
