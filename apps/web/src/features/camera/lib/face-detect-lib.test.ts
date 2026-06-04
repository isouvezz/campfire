import { describe, it, expect } from 'vitest';
import {
  toNormalizedBox,
  pickPrimaryDetection,
  confidenceToPercent,
  isFaceDetected,
  parseFaceBox,
  decideIntervalMs,
  reduceFaceOverlay,
  projectBoxToCover,
  INITIAL_FACE_OVERLAY,
  ABSENT_GRACE_TICKS,
  FACE_DETECTED_THRESHOLD,
  type FaceResult,
} from './face-detect-lib';

describe('projectBoxToCover', () => {
  const box = { x: 0.4, y: 0.4, w: 0.2, h: 0.2 }; // 중앙 박스

  it('프레임==컨테이너 종횡비면 좌표 불변(크롭 없음)', () => {
    expect(projectBoxToCover(box, 16 / 9, 16 / 9, false)).toEqual(box);
  });

  it('종횡비 정보 없으면(0) 크롭 보정 생략, 좌표 불변', () => {
    expect(projectBoxToCover(box, 0, 0, false)).toEqual(box);
  });

  it('프레임이 더 넓음(좌우 크롭): x·w를 확대, y·h 불변', () => {
    // frame 2.0, container 1.0 → 보이는 가로 비율 0.5, offset 0.25
    // 중앙(0.4)은 (0.4-0.25)/0.5=0.3, w 0.2/0.5=0.4
    const r = projectBoxToCover(box, 2, 1, false);
    expect(r.x).toBeCloseTo(0.3, 5);
    expect(r.w).toBeCloseTo(0.4, 5);
    expect(r.y).toBeCloseTo(0.4, 5);
    expect(r.h).toBeCloseTo(0.2, 5);
  });

  it('프레임이 더 좁음(상하 크롭): y·h를 확대, x·w 불변', () => {
    // frame 1.0, container 2.0 → 보이는 세로 비율 0.5, offset 0.25
    const r = projectBoxToCover(box, 1, 2, false);
    expect(r.y).toBeCloseTo(0.3, 5);
    expect(r.h).toBeCloseTo(0.4, 5);
    expect(r.x).toBeCloseTo(0.4, 5);
    expect(r.w).toBeCloseTo(0.2, 5);
  });

  it('mirrored: 크롭 보정 후 컨테이너 좌표계에서 x를 좌우 반전', () => {
    // 좌우 크롭 후 x=0.3 w=0.4 → 미러 x = 1-0.3-0.4 = 0.3
    const r = projectBoxToCover(box, 2, 1, true);
    expect(r.x).toBeCloseTo(0.3, 5);
    expect(r.w).toBeCloseTo(0.4, 5);
  });

  it('mirrored + 비대칭 박스: 1-x-w로 반전', () => {
    // 종횡비 동일(크롭 없음), box x0.1 w0.3 → 미러 x = 1-0.1-0.3 = 0.6
    const r = projectBoxToCover({ x: 0.1, y: 0.2, w: 0.3, h: 0.3 }, 1, 1, true);
    expect(r.x).toBeCloseTo(0.6, 5);
    expect(r.w).toBeCloseTo(0.3, 5);
  });
});

describe('toNormalizedBox', () => {
  it('픽셀 박스를 0~1로 정규화', () => {
    expect(toNormalizedBox({ originX: 64, originY: 48, width: 128, height: 96 }, 256, 192))
      .toEqual({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  });
  it('범위를 0~1로 clamp', () => {
    const b = toNormalizedBox({ originX: -10, originY: 0, width: 300, height: 200 }, 256, 192);
    expect(b.x).toBe(0);
    expect(b.w).toBeLessThanOrEqual(1);
  });
});

describe('pickPrimaryDetection', () => {
  const det = (score: number) => ({ categories: [{ score }], boundingBox: { originX: 0, originY: 0, width: 1, height: 1 } });
  it('최고 점수 1개 반환', () => {
    expect(pickPrimaryDetection([det(0.4), det(0.9), det(0.7)])?.categories[0]?.score).toBe(0.9);
  });
  it('빈 배열은 null', () => {
    expect(pickPrimaryDetection([])).toBeNull();
  });
});

describe('confidenceToPercent', () => {
  it('0~1 → 정수 %', () => {
    expect(confidenceToPercent(0.876)).toBe(88);
    expect(confidenceToPercent(0)).toBe(0);
    expect(confidenceToPercent(1)).toBe(100);
  });
});

describe('isFaceDetected', () => {
  it('임계값 이상이면 true', () => {
    expect(isFaceDetected(0.6)).toBe(true);
    expect(isFaceDetected(FACE_DETECTED_THRESHOLD)).toBe(true);
  });
  it('미만/null/undefined는 false', () => {
    expect(isFaceDetected(0.3)).toBe(false);
    expect(isFaceDetected(null)).toBe(false);
    expect(isFaceDetected(undefined)).toBe(false);
  });
  it('임계값은 0.6이라 0.5는 미감지', () => {
    expect(FACE_DETECTED_THRESHOLD).toBe(0.6);
    expect(isFaceDetected(0.5)).toBe(false);
    expect(isFaceDetected(0.59)).toBe(false);
  });
});

describe('parseFaceBox', () => {
  it('정상 객체 통과', () => {
    expect(parseFaceBox({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 })).toEqual({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 });
  });
  it('JSON 문자열도 파싱', () => {
    expect(parseFaceBox('{"x":0.1,"y":0.2,"w":0.3,"h":0.4}')).toEqual({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 });
  });
  it('범위 밖/형식 불량은 null', () => {
    expect(parseFaceBox({ x: 2, y: 0, w: 0.1, h: 0.1 })).toBeNull();
    expect(parseFaceBox({ x: 0.1 })).toBeNull();
    expect(parseFaceBox('not json')).toBeNull();
    expect(parseFaceBox(null)).toBeNull();
  });
});

describe('decideIntervalMs', () => {
  it('느린 추론(>80ms)이면 주기 2000ms', () => {
    expect(decideIntervalMs(120)).toBe(2000);
  });
  it('빠르면 1000ms', () => {
    expect(decideIntervalMs(20)).toBe(1000);
  });
});

describe('reduceFaceOverlay', () => {
  const face: FaceResult = { score: 0.9, box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } };

  it('검출되면 즉시 detected + 미스 카운트 리셋', () => {
    const next = reduceFaceOverlay({ status: 'absent', face: null, misses: 5 }, face);
    expect(next).toEqual({ status: 'detected', face, misses: 0 });
  });

  it('초기(loading)에서 미스가 임계 미만이면 loading 유지(숨김)', () => {
    let s = INITIAL_FACE_OVERLAY;
    s = reduceFaceOverlay(s, null); // miss 1
    expect(s.status).toBe('loading');
    s = reduceFaceOverlay(s, null); // miss 2
    expect(s.status).toBe('loading');
  });

  it('연속 미스가 임계(ABSENT_GRACE_TICKS) 도달 시 absent', () => {
    let s = INITIAL_FACE_OVERLAY;
    for (let i = 0; i < ABSENT_GRACE_TICKS; i++) s = reduceFaceOverlay(s, null);
    expect(s.status).toBe('absent');
    expect(s.face).toBeNull();
  });

  it('detected 후 1~2회 미스는 detected 유지(디바운스), 임계 도달 시 absent', () => {
    let s = reduceFaceOverlay(INITIAL_FACE_OVERLAY, face); // detected
    s = reduceFaceOverlay(s, null); // miss 1 → 유지
    expect(s.status).toBe('detected');
    s = reduceFaceOverlay(s, null); // miss 2 → 유지
    expect(s.status).toBe('detected');
    s = reduceFaceOverlay(s, null); // miss 3 → absent
    expect(s.status).toBe('absent');
  });
});
