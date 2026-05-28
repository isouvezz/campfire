// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: { clientLog: { create: vi.fn() } } }));
vi.mock('@/lib/api-error', () => ({
  withErrorHandler: (fn: unknown) => fn,
}));

import { validate } from '../route';

describe('client-log validate', () => {
  it('신규 source(runtime)와 진단 필드를 수용', () => {
    const out = validate({
      level: 'error', source: 'runtime', message: 'boom',
      pathname: '/chat/x', stack: 'Error\n at f', fingerprint: 'abc',
      appVersion: 'v1', browser: 'Chrome 120', os: 'macOS 14',
      diagnostics: { breadcrumbs: [], device: { viewport: [800, 600], screen: [1440, 900] } },
    });
    expect(out).not.toBeNull();
    expect(out!.source).toBe('runtime');
    expect(out!.pathname).toBe('/chat/x');
  });

  it('알 수 없는 source는 거부', () => {
    expect(validate({ level: 'error', source: 'bogus', message: 'x' })).toBeNull();
  });

  it('과대 diagnostics는 거부', () => {
    const huge = { blob: 'x'.repeat(20_001) };
    expect(validate({ level: 'error', source: 'runtime', message: 'x', diagnostics: huge })).toBeNull();
  });

  it('배열 diagnostics는 거부', () => {
    expect(validate({ level: 'error', source: 'runtime', message: 'x', diagnostics: [] })).toBeNull();
  });

  it('기존 3필드 페이로드(하위호환)도 수용', () => {
    expect(validate({ level: 'warn', source: 'video', message: 'q' })).not.toBeNull();
  });
});
