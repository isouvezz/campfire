// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { shouldAutoStart, filterPresentSteps, pollUntil } from '../useTutorial';

describe('shouldAutoStart', () => {
  it('미시청 + 데스크톱 + 세션 첫 실행 → true', () => {
    expect(shouldAutoStart({ seen: false, isDesktop: true, alreadyStarted: false })).toBe(true);
  });
  it('이미 봤으면 false', () => {
    expect(shouldAutoStart({ seen: true, isDesktop: true, alreadyStarted: false })).toBe(false);
  });
  it('모바일이면 false', () => {
    expect(shouldAutoStart({ seen: false, isDesktop: false, alreadyStarted: false })).toBe(false);
  });
  it('세션 내 이미 시작했으면 false', () => {
    expect(shouldAutoStart({ seen: false, isDesktop: true, alreadyStarted: true })).toBe(false);
  });
});

describe('filterPresentSteps', () => {
  beforeEach(() => { document.body.innerHTML = ''; });
  it('DOM에 있는 selector만 남김', () => {
    document.body.innerHTML = '<div data-tour="channel-sidebar"></div><form id="chat-input-form"></form>';
    const steps = [
      { element: '[data-tour="channel-sidebar"]', popover: { title: 'a', description: 'a' } },
      { element: '[data-tour="lecture-entry"]', popover: { title: 'b', description: 'b' } },
      { element: '#chat-input-form', popover: { title: 'c', description: 'c' } },
    ];
    const out = filterPresentSteps(steps);
    expect(out.map((s) => s.element)).toEqual(['[data-tour="channel-sidebar"]', '#chat-input-form']);
  });
});

describe('pollUntil', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('predicate가 즉시 true이면 곧장 resolve(true)', async () => {
    const { promise } = pollUntil(() => true, 1000);
    // 즉시 resolve → 타이머 진행 없이도 완료
    const result = await promise;
    expect(result).toBe(true);
  });

  it('predicate가 지연 후 true가 되면 resolve(true)', async () => {
    let flag = false;
    const { promise } = pollUntil(() => flag, 2000, 100);
    // 300ms 후 flag를 세우고 interval(100ms)이 탐지하도록 진행
    vi.advanceTimersByTime(300);
    flag = true;
    vi.advanceTimersByTime(150); // interval 한 틱 이상 진행
    const result = await promise;
    expect(result).toBe(true);
  });

  it('timeout 내 predicate가 참이 되지 않으면 resolve(false)', async () => {
    const { promise } = pollUntil(() => false, 500, 100);
    vi.advanceTimersByTime(600);
    const result = await promise;
    expect(result).toBe(false);
  });

  it('cancel() 호출 시 resolve(false)하고 폴링 중단', async () => {
    let callCount = 0;
    const { promise, cancel } = pollUntil(() => { callCount++; return false; }, 5000, 100);
    vi.advanceTimersByTime(250); // 2~3회 폴링
    cancel();
    vi.advanceTimersByTime(500); // cancel 후 추가 진행
    const result = await promise;
    expect(result).toBe(false);
    const countAfterCancel = callCount;
    vi.advanceTimersByTime(1000);
    // cancel 이후 폴링이 멈췄어야 함
    expect(callCount).toBe(countAfterCancel);
  });
});
