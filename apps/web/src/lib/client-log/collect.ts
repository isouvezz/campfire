import { getBreadcrumbs } from './breadcrumbs';
import { getConsoleEntries } from './console-buffer';
import { parseUserAgent } from './user-agent';
import { stripQuery } from './redact';
import { env } from '../env';
import { getDesktopAppVersion } from '../desktop-bridge';
import type { Diagnostics } from './types';

export function getAppVersion(): string | undefined {
  // web 빌드 버전(NEXT_PUBLIC_APP_VERSION). 데스크톱 셸이면 셸 버전도 합류해 진단을 돕는다.
  const web = env.appVersion;
  const desktop = getDesktopAppVersion();
  if (desktop) return web ? `${web} desktop/${desktop}` : `desktop/${desktop}`;
  return web;
}

export function getPathname(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return stripQuery(window.location.pathname);
}

interface NavigatorWithConnection extends Navigator {
  connection?: { effectiveType?: string };
}

export interface ClientMeta {
  pathname?: string;
  appVersion?: string;
  browser?: string;
  os?: string;
  diagnostics: Diagnostics;
}

// 현재 브라우저 상태 스냅샷. SSR에서는 빈 진단으로 안전.
export function collectClientMeta(): ClientMeta {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const { browser, os } = parseUserAgent(ua);
  const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorWithConnection) : undefined;

  const diagnostics: Diagnostics = {
    breadcrumbs: getBreadcrumbs(),
    console: getConsoleEntries(),
    rawUA: ua || undefined,
    device: typeof window !== 'undefined'
      ? { viewport: [window.innerWidth, window.innerHeight], screen: [window.screen.width, window.screen.height] }
      : undefined,
    network: nav ? { online: nav.onLine, effectiveType: nav.connection?.effectiveType } : undefined,
  };

  return { pathname: getPathname(), appVersion: getAppVersion(), browser, os, diagnostics };
}
