'use client';

import { formatDateKR } from '@/lib/constants';
import type { ClientLogSource } from './_lib';

export interface ClientLogDetail {
  id: string;
  level: string;
  source: ClientLogSource;
  message: string;
  pathname: string | null;
  fingerprint: string | null;
  appVersion: string | null;
  browser: string | null;
  os: string | null;
  stack: string | null;
  diagnostics: Record<string, unknown> | null;
  context: Record<string, unknown> | null;
  createdAt: string;
  user: { name: string; email: string } | null;
}

interface Breadcrumb { t: number; type: string; label: string; data?: Record<string, unknown> }
interface ConsoleEntry { t: number; level: string; message: string }

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <h4 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">{title}</h4>
      {children}
    </div>
  );
}

export function LogDetailPanel({ log, onClose }: { log: ClientLogDetail; onClose: () => void }) {
  const d = (log.diagnostics ?? {}) as {
    breadcrumbs?: Breadcrumb[]; console?: ConsoleEntry[];
    device?: { viewport: [number, number]; screen: [number, number] };
    network?: { online: boolean; effectiveType?: string };
    componentStack?: string; digest?: string; rawUA?: string;
  };

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-[480px] overflow-y-auto border-l border-zinc-800 bg-zinc-950 p-5 shadow-2xl">
      <div className="mb-4 flex items-start justify-between">
        <div>
          <p className="text-xs text-zinc-500">{formatDateKR(log.createdAt)}</p>
          <p className="text-sm font-semibold text-white break-all">{log.message}</p>
        </div>
        <button onClick={onClose} className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-white" aria-label="닫기">✕</button>
      </div>

      <div className="space-y-4 text-xs text-zinc-300">
        <Section title="기본">
          <dl className="grid grid-cols-[80px_1fr] gap-y-1">
            <dt className="text-zinc-500">레벨</dt><dd>{log.level} · {log.source}</dd>
            <dt className="text-zinc-500">경로</dt><dd className="break-all">{log.pathname ?? '-'}</dd>
            <dt className="text-zinc-500">브라우저</dt><dd>{log.browser ?? '-'} / {log.os ?? '-'}</dd>
            <dt className="text-zinc-500">앱버전</dt><dd>{log.appVersion ?? '-'}</dd>
            <dt className="text-zinc-500">fingerprint</dt><dd className="font-mono">{log.fingerprint ?? '-'}</dd>
            <dt className="text-zinc-500">사용자</dt><dd>{log.user ? `${log.user.name} (${log.user.email})` : '-'}</dd>
          </dl>
        </Section>

        {log.stack && (
          <Section title="스택">
            <pre className="overflow-x-auto rounded bg-zinc-900 p-2 text-[11px] leading-relaxed text-zinc-400 whitespace-pre-wrap break-all">{log.stack}</pre>
          </Section>
        )}

        {d.componentStack && (
          <Section title="컴포넌트 스택">
            <pre className="overflow-x-auto rounded bg-zinc-900 p-2 text-[11px] text-zinc-400 whitespace-pre-wrap break-all">{d.componentStack}</pre>
          </Section>
        )}

        {d.breadcrumbs && d.breadcrumbs.length > 0 && (
          <Section title="브레드크럼 (직전 행동)">
            <ol className="space-y-1 border-l border-zinc-800 pl-3">
              {d.breadcrumbs.map((b, i) => (
                <li key={i} className="relative">
                  <span className="text-zinc-600">{new Date(b.t).toLocaleTimeString('ko-KR')}</span>{' '}
                  <span className="text-zinc-500">[{b.type}]</span> {b.label}
                  {b.data?.['message'] ? <span className="text-zinc-600"> — {String(b.data['message'])}</span> : null}
                </li>
              ))}
            </ol>
          </Section>
        )}

        {(d.device || d.network) && (
          <Section title="디바이스 / 네트워크">
            <dl className="grid grid-cols-[80px_1fr] gap-y-1">
              {d.device && <><dt className="text-zinc-500">뷰포트</dt><dd>{d.device.viewport.join('×')} (화면 {d.device.screen.join('×')})</dd></>}
              {d.network && <><dt className="text-zinc-500">네트워크</dt><dd>{d.network.online ? 'online' : 'offline'}{d.network.effectiveType ? ` · ${d.network.effectiveType}` : ''}</dd></>}
            </dl>
          </Section>
        )}

        {d.console && d.console.length > 0 && (
          <Section title="콘솔 히스토리">
            <ul className="space-y-1">
              {d.console.map((c, i) => (
                <li key={i} className="break-all"><span className="text-zinc-600">[{c.level}]</span> {c.message}</li>
              ))}
            </ul>
          </Section>
        )}

        <Section title="raw (context / diagnostics)">
          <pre className="overflow-x-auto rounded bg-zinc-900 p-2 text-[10px] text-zinc-500 whitespace-pre-wrap break-all">{JSON.stringify({ context: log.context, diagnostics: log.diagnostics }, null, 2)}</pre>
        </Section>
      </div>
    </div>
  );
}
