import { describe, it, expect } from 'vitest';
import { aggregateAuto, computeEffectiveStatus, toBroadcastStatus, isAutoStatus, type AutoStatus } from './presence-aggregate.js';

describe('aggregateAuto — online wins', () => {
  it('빈 배열이면 null (연결 기기 없음)', () => {
    expect(aggregateAuto([])).toBeNull();
  });
  it('한 기기라도 ONLINE이면 ONLINE', () => {
    expect(aggregateAuto(['IDLE', 'ONLINE', 'IDLE'])).toBe('ONLINE');
    expect(aggregateAuto(['ONLINE'])).toBe('ONLINE');
  });
  it('모두 IDLE이면 IDLE', () => {
    expect(aggregateAuto(['IDLE', 'IDLE'])).toBe('IDLE');
    expect(aggregateAuto(['IDLE'])).toBe('IDLE');
  });
});

describe('computeEffectiveStatus — 수동 override 우선', () => {
  it('override 없으면 자동 집계(online wins)', () => {
    expect(computeEffectiveStatus(null, ['ONLINE', 'IDLE'])).toBe('ONLINE');
    expect(computeEffectiveStatus(null, ['IDLE', 'IDLE'])).toBe('IDLE');
  });
  it('수동 DND/INVISIBLE은 자동 ONLINE을 덮지 못함(override 우선)', () => {
    // 핵심 버그 시나리오: 한 기기 활동중(ONLINE)이어도 DND/INVISIBLE 유지
    expect(computeEffectiveStatus('DND', ['ONLINE', 'ONLINE'])).toBe('DND');
    expect(computeEffectiveStatus('INVISIBLE', ['ONLINE'])).toBe('INVISIBLE');
  });
  it('수동 IDLE(자리비움)도 override로 자동 ONLINE을 덮음', () => {
    expect(computeEffectiveStatus('IDLE', ['ONLINE'])).toBe('IDLE');
  });
  it('연결 기기 없고 override도 없으면 ONLINE 폴백', () => {
    expect(computeEffectiveStatus(null, [])).toBe('ONLINE');
  });
  it('연결 기기 없어도 override 있으면 그 상태(DB 로드 후 등)', () => {
    expect(computeEffectiveStatus('DND', [])).toBe('DND');
  });
});

describe('toBroadcastStatus — INVISIBLE 가림', () => {
  it('INVISIBLE → offline', () => {
    expect(toBroadcastStatus('INVISIBLE')).toBe('offline');
  });
  it('나머지는 소문자', () => {
    expect(toBroadcastStatus('ONLINE')).toBe('online');
    expect(toBroadcastStatus('IDLE')).toBe('idle');
    expect(toBroadcastStatus('DND')).toBe('dnd');
  });
});

describe('isAutoStatus', () => {
  it('ONLINE/IDLE만 true', () => {
    expect(isAutoStatus('ONLINE')).toBe(true);
    expect(isAutoStatus('IDLE')).toBe(true);
    expect(isAutoStatus('DND')).toBe(false);
    expect(isAutoStatus('INVISIBLE')).toBe(false);
    expect(isAutoStatus('online')).toBe(false); // 대문자 기준
  });
});

describe('플립 회귀 — 멀티 디바이스 핑퐁 불가 확인', () => {
  it('A=ONLINE,B=IDLE 집계는 항상 ONLINE으로 안정(B의 IDLE이 집계를 못 바꿈)', () => {
    // A가 ONLINE인 한, B가 IDLE을 아무리 보내도 유효상태는 ONLINE 고정 → broadcast 변화 없음 → 재발신 루프 없음
    const a: AutoStatus = 'ONLINE';
    expect(computeEffectiveStatus(null, [a, 'IDLE'])).toBe('ONLINE');
    expect(computeEffectiveStatus(null, [a, 'IDLE', 'IDLE'])).toBe('ONLINE');
  });
});
