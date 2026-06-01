// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { CaptureThumb } from '../CaptureThumb';

afterEach(() => cleanup());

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
  it('얼굴 인식: 우상단 배지에 퍼센트 표시', () => {
    const { getByText, queryByText } = render(
      <CaptureThumb index={1} entry={{ userId: 'u1', name: '김민수', status: 'captured', captureId: 'cap-1', capturedAt: '2026-05-26T01:00:33Z', faceConfidence: 0.87 }} />,
    );
    expect(getByText('87%')).toBeTruthy();
    expect(queryByText('미인식')).toBeNull();
  });
  it('얼굴 미인식(신뢰도 낮음/없음): "미인식" 표시', () => {
    const { getByText } = render(
      <CaptureThumb index={1} entry={{ userId: 'u1', name: '김민수', status: 'captured', captureId: 'cap-1', capturedAt: '2026-05-26T01:00:33Z', faceConfidence: null }} />,
    );
    expect(getByText('미인식')).toBeTruthy();
  });
});
