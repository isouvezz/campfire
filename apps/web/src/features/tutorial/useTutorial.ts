'use client';

import { useCallback, useEffect, useRef } from 'react';
import { driver, type DriveStep, type Driver } from 'driver.js';
import 'driver.js/dist/driver.css';
import './tutorial.css';
import { useIsDesktop } from '@/lib/use-media-query';
import { buildTutorialSteps } from './steps';

export function shouldAutoStart(a: { seen: boolean; isDesktop: boolean; alreadyStarted: boolean }): boolean {
  return !a.seen && a.isDesktop && !a.alreadyStarted;
}

/** selector가 현재 DOM에 존재하는 스텝만 남긴다(빈 스포트라이트 방지). */
export function filterPresentSteps(steps: DriveStep[]): DriveStep[] {
  return steps.filter((s) => typeof s.element === 'string' && document.querySelector(s.element));
}

/**
 * predicate가 참이 될 때까지 폴링. 즉시 참이면 곧장 resolve(true), timeout이면 resolve(false).
 * cancel() 호출 시 타이머를 정리하고 resolve(false) — 언마운트 시 누수 방지.
 */
export function pollUntil(
  predicate: () => boolean,
  timeoutMs: number,
  intervalMs = 150,
): { promise: Promise<boolean>; cancel: () => void } {
  let interval: ReturnType<typeof setInterval> | null = null;
  let deadline: ReturnType<typeof setTimeout> | null = null;
  let settle: ((v: boolean) => void) | null = null;
  const promise = new Promise<boolean>((resolve) => { settle = resolve; });
  const finish = (v: boolean) => {
    if (interval) clearInterval(interval);
    if (deadline) clearTimeout(deadline);
    interval = null;
    deadline = null;
    settle?.(v);
    settle = null;
  };
  if (predicate()) {
    finish(true);
  } else {
    interval = setInterval(() => { if (predicate()) finish(true); }, intervalMs);
    deadline = setTimeout(() => finish(false), timeoutMs);
  }
  return { promise, cancel: () => finish(false) };
}

function runTour(steps: DriveStep[], driverRef: { current: Driver | null }, onDone: () => void): void {
  const present = filterPresentSteps(steps);
  if (present.length === 0) return;
  driverRef.current?.destroy(); // 활성 인스턴스가 있으면 정리(중첩 방지)
  const d = driver({
    showProgress: true,
    progressText: '{{current}} / {{total}}',
    popoverClass: 'campfire-tour',
    nextBtnText: '다음',
    prevBtnText: '이전',
    doneBtnText: '완료',
    overlayColor: 'rgba(0,0,0,0.65)',
    steps: present,
    onDestroyed: () => { driverRef.current = null; onDone(); },
  });
  driverRef.current = d;
  d.drive();
}

/**
 * 튜토리얼 오케스트레이션. AppShell에서 1회 마운트.
 * - 자동시작: 미시청 + 데스크톱(md+) + 메인 채팅 뷰(#chat-input-form) 진입 후. 세션당 1회.
 * - 완료/스킵 시 PATCH /me/tutorial(멱등, fire-and-forget). 딥링크 등으로 채팅뷰 미진입이면 시작/저장 안 함(다음 로그인 재시도).
 * - 반환 startTutorial(): 설정 "다시 보기"용(즉시 실행, 활성 인스턴스 정리 후 시작).
 * isDesktop/isModerator는 ref로 읽어 effect 재실행/자기취소를 막는다(인스턴스 중첩 방지).
 */
export function useTutorial(opts: { isModerator: boolean }): { startTutorial: () => void } {
  const isDesktop = useIsDesktop();
  const isDesktopRef = useRef(isDesktop);
  isDesktopRef.current = isDesktop;
  const isModeratorRef = useRef(opts.isModerator);
  isModeratorRef.current = opts.isModerator;
  const startedRef = useRef(false);
  const driverRef = useRef<Driver | null>(null);

  const markSeen = useCallback(() => {
    void fetch('/api/v1/me/tutorial', { method: 'PATCH' }).catch((e) => console.error('[tutorial] mark seen failed', e));
  }, []);

  const startTutorial = useCallback(() => {
    runTour(buildTutorialSteps({ isModerator: isModeratorRef.current }), driverRef, markSeen);
  }, [markSeen]);

  useEffect(() => {
    let cancelled = false;
    let poll: { promise: Promise<boolean>; cancel: () => void } | null = null;
    async function maybeAuto() {
      if (startedRef.current) return;
      let seen = true;
      try {
        const r = await fetch('/api/v1/me/tutorial').then((res) => res.json());
        seen = !!r?.data?.seen;
      } catch {
        seen = true; // 조회 실패 시 자동시작 보류
      }
      if (cancelled || startedRef.current || seen) return;
      // 메인 채팅 뷰 렌더 완료(채팅 입력창 존재) + 데스크톱일 때만 — 딥링크 착지 시 조기 markSeen 방지.
      poll = pollUntil(() => isDesktopRef.current && !!document.querySelector('#chat-input-form'), 8000);
      const ready = await poll.promise;
      if (cancelled || startedRef.current || !ready) return;
      if (!shouldAutoStart({ seen, isDesktop: isDesktopRef.current, alreadyStarted: startedRef.current })) return;
      startedRef.current = true; // 동기 set — 이후 동기 runTour 사이 await 없음 → 중첩 불가
      runTour(buildTutorialSteps({ isModerator: isModeratorRef.current }), driverRef, markSeen);
    }
    void maybeAuto();
    return () => {
      cancelled = true;
      poll?.cancel();
      driverRef.current?.destroy();
    };
  }, [markSeen]);

  return { startTutorial };
}
