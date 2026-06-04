import { env } from './src/lib/env';

export async function register() {
  // dev에서는 Sentry 비활성 — sentry/OpenTelemetry 의존성 트리가 turbopack resolve와 충돌.
  // 일반적으로도 dev에서는 에러가 콘솔에 즉시 노출되므로 Sentry는 production 전용.
  if (!env.isProduction) return;
  if (process.env['NEXT_RUNTIME'] === 'nodejs') {
    await import('./sentry.server.config');
    // STT 자동 증설: 부팅 시 daglo-2..4 상태를 'down'으로 시드해, 첫 리코실러 폴링 전
    // allocateSlot이 미가동 컨테이너로 라우팅하는 창을 닫는다(autoscale off면 no-op).
    // Redis 미준비 등으로 실패해도 부팅을 막지 않도록 catch.
    try {
      const { seedAutoscaleStatuses } = await import('./src/lib/stt-pool');
      await seedAutoscaleStatuses();
    } catch (err) {
      console.error('[instrumentation] seedAutoscaleStatuses failed:', err);
    }
  }
  if (process.env['NEXT_RUNTIME'] === 'edge') {
    await import('./sentry.edge.config');
  }
}

// onRequestError를 정적 re-export 대신 dynamic import로 — dev에서 sentry 모듈 load 자체를
// 회피해야 turbopack이 의존성 resolve 시도하지 않음.
export async function onRequestError(
  ...args: Parameters<typeof import('@sentry/nextjs')['onRequestError']>
): Promise<void> {
  if (!env.isProduction) return;
  const sentry = await import('@sentry/nextjs');
  sentry.onRequestError(...args);
}
