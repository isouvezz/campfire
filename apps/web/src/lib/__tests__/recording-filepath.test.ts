import { describe, it, expect } from 'vitest';
import { buildRecordingFilepath } from '../recording-egress';

describe('buildRecordingFilepath', () => {
  it('AI 요약 ON이면 접미사 없음', () => {
    expect(buildRecordingFilepath('abc', true)).toBe('recordings/abc/{room_name}-{time}.mp4');
  });
  it('AI 요약 OFF면 -nonai 접미사', () => {
    expect(buildRecordingFilepath('abc', false)).toBe('recordings/abc/{room_name}-{time}-nonai.mp4');
  });
});
