// Phase 4a Task 5 — setInterval 기반 cron lock helper.
//
// 같은 tick의 이전 실행이 끝나기 전 다음 tick이 도래하면 skip한다.
// (sweep 작업이 우연히 길어졌을 때 worker가 겹쳐 DB를 동시에 두드리는 사고 방지)
// 단일 api 인스턴스 가정 — 멀티 인스턴스 환경은 Redis lock 별도 도입 필요.

/**
 * @param name 로그 prefix에 사용되는 cron 이름 (e.g. 'heartbeat-sweep')
 * @param intervalMs tick 간격 (ms)
 * @param fn 매 tick에서 호출할 async 작업. throw해도 다음 tick은 계속 진행.
 * @returns stop 함수. graceful shutdown 시 호출하면 setInterval 해제.
 */
export function guardedInterval(
  name: string,
  intervalMs: number,
  fn: () => Promise<void>,
): () => void {
  let running = false;
  const tick = async (): Promise<void> => {
    if (running) {
      console.warn(`[cron:${name}] previous run still in progress, skipping`);
      return;
    }
    running = true;
    try {
      await fn();
    } catch (e) {
      console.error(`[cron:${name}] error`, e);
    } finally {
      running = false;
    }
  };
  const timer: NodeJS.Timeout = setInterval(() => {
    void tick();
  }, intervalMs);
  return () => {
    clearInterval(timer);
  };
}
