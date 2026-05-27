// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { CaptureThumb } from '../CaptureThumb';

describe('CaptureThumb', () => {
  it('captured: 이름·시각 오버레이 + 이미지', () => {
    const { getByText, container } = render(
      <CaptureThumb index={1} entry={{ userId: 'u1', name: '김민수', status: 'captured', captureId: 'cap-1', capturedAt: '2026-05-26T01:00:33Z' }} />,
    );
    expect(getByText(/김민수/)).toBeTruthy();
    expect(container.querySelector('img')).toBeTruthy();
  });
  it('skipped: 사유 라벨 노출, 이미지 없음', () => {
    const { getByText, container } = render(
      <CaptureThumb index={2} entry={{ userId: 'u2', name: '이서연', status: 'skipped', reason: 'CAMERA_OFF' }} />,
    );
    expect(getByText(/카메라 꺼짐/)).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
  });
});
